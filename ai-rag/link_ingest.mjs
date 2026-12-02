import { ingestSourceChunks } from './ingest.mjs';

function isBlockedUrl(rawUrl) {
  let u;
  try {
    u = new URL(rawUrl.trim());
  } catch {
    return 'Invalid URL';
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return 'Only http and https links are supported';
  const host = u.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    host.endsWith('.local') ||
    host === 'metadata.google.internal'
  ) {
    return 'Private or local network URLs are not allowed';
  }
  return null;
}

function extractReadableHtml(html) {
  const titleMatch = html.match(/<title[^>]*>([^<]*)<\/title>/i);
  const title = titleMatch?.[1]?.trim() || '';
  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
  const text = cleaned
    .replace(/<(br|p|div|li|tr|h[1-6]|section|article)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n\s*\n+/g, '\n\n')
    .trim();
  return { title, text };
}

/** Fetch a single web link, extract readable text, embed, and store in Supabase. */
export async function ingestUrlOnBackend({ kb_id, url }) {
  if (!kb_id || !url?.trim()) throw new Error('kb_id and url are required');
  const blocked = isBlockedUrl(url);
  if (blocked) throw new Error(blocked);

  const normalized = new URL(url.trim()).toString();
  const resp = await fetch(normalized, {
    signal: AbortSignal.timeout(15000),
    headers: { 'User-Agent': 'UniversalRAG/1.0', Accept: 'text/html,text/plain,application/xhtml+xml' },
  });
  if (!resp.ok) throw new Error(`Could not load link (HTTP ${resp.status})`);

  const raw = await resp.text();
  const ct = resp.headers.get('content-type') || '';
  const { title, text } = ct.includes('text/plain')
    ? { title: normalized, text: raw.trim() }
    : extractReadableHtml(raw);

  if (!text || text.length < 30) {
    throw new Error('No readable text found at that link');
  }

  const pieces = [];
  let cur = '';
  for (const para of text.split(/\n\n+/)) {
    if ((cur + '\n\n' + para).length > 1800) {
      if (cur.trim()) pieces.push(cur.trim());
      cur = para;
    } else {
      cur = cur ? `${cur}\n\n${para}` : para;
    }
  }
  if (cur.trim()) pieces.push(cur.trim());

  const chunks = pieces.map((content, idx) => ({
    content,
    chunk_index: idx,
    source_type: 'url',
    source_path: normalized,
    source_url: normalized,
    section: title || normalized,
  }));

  const result = await ingestSourceChunks({
    kb_id,
    source_type: 'url',
    name: title || normalized,
    original_path: normalized,
    source_url: normalized,
    mime_type: 'text/html',
    size_bytes: text.length,
    doc_metadata: { url: normalized, title },
    chunks,
  });

  return { ...result, title: title || normalized, url: normalized };
}
