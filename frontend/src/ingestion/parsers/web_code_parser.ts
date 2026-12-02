import type { ExtractedDoc, ExtractResult } from '../parser_types';
import { normalizeText, normalizePreserving } from '../normalizer';

// ---------- HTML ----------
export async function parseHtml(file: File, sourceUrl?: string): Promise<ExtractResult> {
  const text = await file.text();
  const dom = new DOMParser().parseFromString(text, 'text/html');

  const title = dom.title || file.name;
  const links: { href: string; text: string }[] = [];
  dom.querySelectorAll('a[href]').forEach((a) => {
    const href = a.getAttribute('href');
    if (href && !href.startsWith('#') && !href.startsWith('javascript:')) {
      links.push({ href, text: (a.textContent ?? '').trim().slice(0, 100) });
    }
  });

  // Remove noise
  dom.querySelectorAll('script,style,noscript,svg,iframe').forEach((el) => el.remove());

  const docs: ExtractedDoc[] = [];
  let currentSection = title;

  const sections = dom.querySelectorAll('h1, h2, h3, p, li, td, th, pre, code, blockquote');
  let buf: string[] = [];

  const flush = () => {
    if (buf.length) {
      docs.push({ content: buf.join('\n'), section: currentSection });
      buf = [];
    }
  };

  sections.forEach((el) => {
    const tag = el.tagName.toLowerCase();
    const text2 = (el.textContent ?? '').trim().replace(/\s+/g, ' ');
    if (!text2) return;
    if (tag.startsWith('h')) {
      flush();
      currentSection = text2;
      docs.push({ content: `# ${text2}`, section: text2, metadata: { heading: true } });
    } else {
      buf.push(text2);
      if (buf.join(' ').length > 1000) flush();
    }
  });
  flush();

  return {
    docs: docs.length ? docs : [{ content: `[HTML with no extractable text: ${file.name}]`, section: title }],
    doc_metadata: {
      title,
      link_count: links.length,
      links: links.slice(0, 200),
    },
  };
}

// ---------- Source code ----------
const CODE_COMMENT_SYNTAX: Record<string, { line: string; blockStart?: string; blockEnd?: string }> = {
  py: { line: '#' },
  sh: { line: '#' },
  yml: { line: '#' },
  yaml: { line: '#' },
  rb: { line: '#' },
  sql: { line: '--' },
  js: { line: '//', blockStart: '/*', blockEnd: '*/' },
  ts: { line: '//', blockStart: '/*', blockEnd: '*/' },
  java: { line: '//', blockStart: '/*', blockEnd: '*/' },
  c: { line: '//', blockStart: '/*', blockEnd: '*/' },
  cpp: { line: '//', blockStart: '/*', blockEnd: '*/' },
  go: { line: '//', blockStart: '/*', blockEnd: '*/' },
  cs: { line: '//', blockStart: '/*', blockEnd: '*/' },
  php: { line: '//', blockStart: '/*', blockEnd: '*/' },
  css: { line: '', blockStart: '/*', blockEnd: '*/' },
};

// Regexes for function/class definitions per language family
const DEF_PATTERNS: { re: RegExp; kind: 'function' | 'class' }[] = [
  { re: /^\s*(?:async\s+)?def\s+(\w+)/, kind: 'function' }, // python
  { re: /^\s*class\s+(\w+)/, kind: 'class' }, // python, js, ts, java, cs, php
  { re: /^\s*(?:export\s+)?(?:async\s+)?function\s+(\w+)/, kind: 'function' },
  { re: /^\s*(?:export\s+)?(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s+)?\(/, kind: 'function' },
  { re: /^\s*func\s+(\w+)/, kind: 'function' }, // go
  { re: /^\s*fn\s+(\w+)/, kind: 'function' }, // rust
  { re: /^\s*(?:public|private|protected|static|\w+)\s+\w+\s*\([^)]*\)\s*\{/, kind: 'function' }, // java-ish
  { re: /^\s*(?:CREATE OR REPLACE )?FUNCTION\s+(\w+)/i, kind: 'function' }, // sql
];

export async function parseCode(file: File): Promise<ExtractResult> {
  const raw = await file.text();
  const content = normalizePreserving(raw);
  const lines = content.split('\n');
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';

  // Language detection by extension
  const langMap: Record<string, string> = {
    py: 'python', js: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript',
    java: 'java', c: 'c', cpp: 'c++', h: 'c', cs: 'c#', go: 'go', rs: 'rust',
    rb: 'ruby', php: 'php', sql: 'sql', sh: 'shell', ps1: 'powershell', css: 'css',
  };
  const language = langMap[ext] ?? 'unknown';

  // Extract function/class definitions with line ranges
  const defs: { name: string; kind: string; start: number; end: number }[] = [];
  lines.forEach((line, i) => {
    for (const p of DEF_PATTERNS) {
      const m = line.match(p.re);
      if (m) {
        defs.push({ name: m[1], kind: p.kind, start: i + 1, end: Math.min(i + 40, lines.length) });
        break;
      }
    }
  });

  // Extract imports
  const imports = lines.filter((l) => /^\s*(import|from|require|#include|using|use)\b/.test(l)).slice(0, 50);

  // Extract comments
  const commentSyntax = CODE_COMMENT_SYNTAX[ext];
  const comments: string[] = [];
  if (commentSyntax) {
    lines.forEach((l) => {
      if (commentSyntax.line && l.trim().startsWith(commentSyntax.line)) comments.push(l.trim().slice(0, 300));
      else if (commentSyntax.blockStart && l.includes(commentSyntax.blockStart)) comments.push(l.trim().slice(0, 300));
    });
    if (comments.length > 100) comments.length = 100;
  }

  const docs: ExtractedDoc[] = [];

  // Chunk by logical units: defs and their bodies, fall back to line ranges
  if (defs.length) {
    defs.forEach((d, i) => {
      const nextDef = defs[i + 1];
      const end = nextDef ? nextDef.start - 1 : lines.length;
      const body = lines.slice(d.start - 1, end).join('\n');
      docs.push({
        content: `${file.name} (${language}) - ${d.kind} ${d.name} (lines ${d.start}-${end}):\n${body}`.slice(0, 8000),
        section: `${d.kind}: ${d.name}`,
        metadata: { language, def_name: d.name, def_kind: d.kind, line_start: d.start, line_end: end },
      });
    });
  } else {
    // No recognizable defs: chunk by ~100 lines
    const CHUNK_LINES = 100;
    for (let i = 0; i < lines.length; i += CHUNK_LINES) {
      const slice = lines.slice(i, i + CHUNK_LINES);
      docs.push({
        content: `${file.name} (${language}) lines ${i + 1}-${Math.min(i + CHUNK_LINES, lines.length)}:\n${slice.join('\n')}`.slice(0, 8000),
        section: `Lines ${i + 1}-${Math.min(i + CHUNK_LINES, lines.length)}`,
        metadata: { language, line_start: i + 1 },
      });
    }
  }

  if (imports.length) {
    docs.push({
      content: `${file.name} (${language}) imports:\n${imports.join('\n')}`,
      section: 'Imports',
      metadata: { language, is_imports: true },
    });
  }

  if (comments.length) {
    docs.push({
      content: `${file.name} (${language}) comments:\n${comments.join('\n')}`,
      section: 'Comments',
      metadata: { language, is_comments: true },
    });
  }

  return { docs, doc_metadata: { language, def_count: defs.length, line_count: lines.length } };
}

