import type { ExtractedDoc, ExtractResult } from '../parser_types';
import { normalizeText } from '../normalizer';

// ---------- Text / Markdown ----------
export async function parseText(file: File): Promise<ExtractResult> {
  const raw = await file.text();
  return {
    docs: [{ content: normalizeText(raw), section: file.name }],
    doc_metadata: { encoding: 'utf-8' },
  };
}


// ---------- YAML (treated as text with structure hints) ----------
export async function parseYaml(file: File): Promise<ExtractResult> {
  // Basic YAML parse without external lib: flatten key paths from indentation
  const text = await file.text();
  const lines = text.split('\n');
  const docs: ExtractedDoc[] = [];
  const stack: { indent: number; key: string }[] = [];
  const flat: string[] = [];

  lines.forEach((line) => {
    if (!line.trim() || line.trim().startsWith('#')) return;
    const indent = line.length - line.trimStart().length;
    const kv = line.trim().match(/^([^:]+):\s*(.*)$/);
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
    if (kv) {
      const key = kv[1].trim().replace(/^["']|["']$/g, '');
      stack.push({ indent, key });
      const path = stack.map((s) => s.key).join('.');
      if (kv[2]) flat.push(`${path} = ${kv[2]}`);
    } else {
      flat.push(`${stack.map((s) => s.key).join('.')}: ${line.trim()}`);
    }
  });

  const BATCH = 40;
  for (let i = 0; i < flat.length; i += BATCH) {
    docs.push({
      content: `YAML ${file.name}:\n${flat.slice(i, i + BATCH).join('\n')}`,
      section: `Keys ${i + 1}-${Math.min(i + BATCH, flat.length)}`,
    });
  }

  return { docs: docs.length ? docs : [{ content: text, section: file.name }], doc_metadata: { key_count: flat.length } };
}


// ---------- Image / audio / video (metadata + note) ----------
export async function parseMediaFile(file: File, category: 'image' | 'audio' | 'video'): Promise<ExtractResult> {
  const docs: ExtractedDoc[] = [
    {
      content: `${category === 'image' ? 'Image' : category === 'audio' ? 'Audio' : 'Video'} file: ${file.name}. ` +
        `Type: ${file.type || 'unknown'}, size: ${file.size} bytes. ` +
        `Binary media content cannot be fully transcribed in this environment; metadata indexed.`,
      section: file.name,
      metadata: { media_category: category, size: file.size, mime: file.type },
    },
  ];
  return { docs, doc_metadata: { media_category: category } };
}
