// crawl: SSRF-protected website crawler with internal link discovery,
// robots.txt compliance, depth/page limits, and content extraction.
import { corsHeaders } from '../_shared/cors.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';

interface CrawlBody {
  kb_id: string;
  urls: string[]; // seed URLs
  max_depth?: number;
  max_pages?: number;
  same_domain?: boolean;
  include_subdomains?: boolean;
  request_delay_ms?: number;
  respect_robots?: boolean;
  job_id?: string;
}

// ---------- SSRF protection ----------
const BLOCKED_HOSTNAMES = new Set([
  'localhost', 'localhost.localdomain', 'ip6-localhost', 'ip6-loopback',
  'metadata.google.internal', 'metadata.goog', 'instance-data',
]);

function isPrivateIp(ip: string): boolean {
  // IPv4 private / loopback / link-local / carrier NAT
  const v4 = ip.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local incl. cloud metadata 169.254.169.254
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  // IPv6: loopback, link-local, ULA, IPv4-mapped
  const lower = ip.toLowerCase();
  if (lower === '::1' || lower === '::') return true;
  if (lower.startsWith('fe80') || lower.startsWith('fc') || lower.startsWith('fd')) return true;
  if (lower.startsWith('::ffff:')) return isPrivateIp(lower.replace('::ffff:', ''));
  return false;
}

interface UrlCheck {
  ok: boolean;
  reason?: string;
  normalized?: string;
  hostname?: string;
}

function validateUrl(raw: string, allowInsecureRedirectTarget = false): UrlCheck {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return { ok: false, reason: 'Invalid URL' };
  }
  if (!['http:', 'https:'].includes(u.protocol)) {
    return { ok: false, reason: `Blocked scheme: ${u.protocol}` };
  }
  const host = u.hostname.toLowerCase();
  if (BLOCKED_HOSTNAMES.has(host)) return { ok: false, reason: 'Blocked host' };
  // Dot-segment normalization
  const segments: string[] = [];
  for (const seg of u.pathname.split('/')) {
    if (seg === '.') continue;
    if (seg === '..') { segments.pop(); continue; }
    segments.push(seg);
  }
  u.pathname = '/' + segments.filter(Boolean).join('/');
  if (u.username || u.password) return { ok: false, reason: 'URLs with credentials are not allowed' };
  return { ok: true, normalized: u.toString(), hostname: host };
}

async function resolveAndCheck(hostname: string): Promise<{ ok: boolean; reason?: string }> {
  try {
    const dns = await import('node:dns');
    const dnsPromises = (dns as { promises: { lookup: (h: string) => Promise<{ address: string }[]> } }).promises;
    const addrs = await dnsPromises.lookup(hostname, { all: true } as never);
    for (const a of addrs as { address: string }[]) {
      if (isPrivateIp(a.address)) {
        return { ok: false, reason: `Blocked private/internal address (${a.address})` };
      }
    }
    return { ok: true };
  } catch {
    // DNS failure will surface on fetch itself; do not fail closed here on transient errors
    return { ok: true };
  }
}

// ---------- robots.txt ----------
const robotsCache = new Map<string, string | null>();

async function getRobots(origin: string): Promise<string | null> {
  if (robotsCache.has(origin)) return robotsCache.get(origin) ?? null;
  try {
    const resp = await fetch(`${origin}/robots.txt`, {
      signal: AbortSignal.timeout(8000),
      headers: { 'User-Agent': 'UniversalRAGBot/1.0' },
    });
    const text = resp.ok ? await resp.text() : null;
    robotsCache.set(origin, text);
    return text;
  } catch {
    robotsCache.set(origin, null);
    return null;
  }
}

function robotsAllows(robots: string | null, path: string): boolean {
  if (!robots) return true;
  const uaBlocks: string[] = [];
  let applies = false;
  for (const line of robots.split('\n')) {
    const l = line.trim().toLowerCase();
    if (l.startsWith('user-agent:')) {
      applies = l.includes('*') || l.includes('universalragbot');
    } else if (applies && (l.startsWith('disallow:') || l.startsWith('allow:'))) {
      const rule = l.split(':')[1]?.trim() ?? '';
      if (rule) uaBlocks.push(`${l.startsWith('disallow') ? 'D' : 'A'}${rule}`);
    }
  }
  // Longest-match wins (Google extension, good enough approximation)
  let best = '';
  for (const rule of uaBlocks) {
    const p = rule.slice(1);
    if (path.startsWith(p) && p.length > best.length) best = rule;
  }
  return best === '' || best.startsWith('A');
}

// ---------- HTML processing ----------
function extractLinks(html: string, baseUrl: string): string[] {
  const out = new Set<string>();
  const re = /href\s*=\s*["']([^"'#]+)["']/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    try {
      const abs = new URL(m[1], baseUrl);
      if (abs.protocol === 'http:' || abs.protocol === 'https:') out.add(abs.toString());
    } catch { /* skip malformed */ }
  }
  return [...out];
}

function htmlToText(html: string): { title: string; text: string; headings: string[] } {
  const titleMatch = html.match(/<title[^>]*>([^<]*)<\/title>/i);
  const title = titleMatch?.[1]?.trim() ?? '';

  // Strip scripts, styles, comments
  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');

  const headings: string[] = [];
  const hre = /<h([1-3])[^>]*>([\s\S]*?)<\/h\1>/gi;
  let hm: RegExpExecArray | null;
  while ((hm = hre.exec(cleaned)) && headings.length < 50) {
    const t = hm[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (t) headings.push(t);
  }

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

  return { title, text, headings };
}

const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;

async function fetchPage(url: string): Promise<{ ok: boolean; html?: string; status?: number; error?: string }> {
  try {
    const resp = await fetch(url, {
      signal: AbortSignal.timeout(15000),
      headers: {
        'User-Agent': 'UniversalRAGBot/1.0 (+knowledge-indexing)',
        Accept: 'text/html,application/xhtml+xml',
      },
      redirect: 'follow',
    });
    if (!resp.ok) return { ok: false, status: resp.status, error: `HTTP ${resp.status}` };
    const ct = resp.headers.get('content-type') ?? '';
    if (!ct.includes('text/html') && !ct.includes('xhtml') && !ct.includes('xml') && !ct.includes('text/plain')) {
      return { ok: false, status: resp.status, error: `Unsupported content type: ${ct}` };
    }
    const reader = resp.body?.getReader();
    if (!reader) return { ok: false, error: 'No response body' };
    const chunks: Uint8Array[] = [];
    let received = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > MAX_RESPONSE_BYTES) {
        reader.cancel();
        return { ok: false, error: 'Response too large' };
      }
      chunks.push(value);
    }
    const html = new TextDecoder().decode(concat(chunks));
    return { ok: true, html, status: resp.status };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Fetch failed' };
  }
}

function concat(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((n, c) => n + c.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) { out.set(c, offset); offset += c.byteLength; }
  return out;
}

// ---------- Main crawler ----------
Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization') ?? '';
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: authHeader } } }
    );

    const body = await req.json() as CrawlBody;
    const { kb_id, urls } = body;
    if (!kb_id || !urls?.length) {
      return new Response(JSON.stringify({ error: 'kb_id and urls are required' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const maxDepth = Math.min(Math.max(body.max_depth ?? 2, 0), 5);
    const maxPages = Math.min(Math.max(body.max_pages ?? 20, 1), 200);
    const sameDomain = body.same_domain ?? true;
    const includeSubdomains = body.include_subdomains ?? false;
    const delayMs = Math.min(Math.max(body.request_delay_ms ?? 500, 0), 5000);
    const respectRobots = body.respect_robots ?? true;

    // Validate seeds
    const seeds: { url: string; hostname: string }[] = [];
    const rejected: { url: string; reason: string }[] = [];
    for (const raw of urls.slice(0, 20)) {
      const check = validateUrl(raw);
      if (!check.ok || !check.hostname) {
        rejected.push({ url: raw, reason: check.reason ?? 'Invalid' });
        continue;
      }
      const dns = await resolveAndCheck(check.hostname);
      if (!dns.ok) {
        rejected.push({ url: raw, reason: dns.reason ?? 'Blocked' });
        continue;
      }
      seeds.push({ url: check.normalized!, hostname: check.hostname });
    }

    if (!seeds.length) {
      return new Response(JSON.stringify({ error: 'No valid URLs to crawl', rejected }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const seedHosts = new Set(seeds.map((s) => s.hostname));
    const rootDomain = (host: string) => host.split('.').slice(-2).join('.');

    // BFS crawl
    const visited = new Set<string>();
    const queue: { url: string; depth: number }[] = seeds.map((s) => ({ url: s.url, depth: 0 }));
    const pages: {
      url: string; title: string; depth: number; status: string; error?: string;
      links_found: number; chunks: number;
    }[] = [];

    const chunkUpstream = async (url: string, title: string, text: string, depth: number) => {
      // Chunk text into ~1200-char pieces and index them
      const pieces: string[] = [];
      const paragraphs = text.split(/\n\s*\n/);
      let cur = '';
      for (const p of paragraphs) {
        if ((cur + '\n\n' + p).length > 1200) {
          if (cur) pieces.push(cur.trim());
          cur = p;
        } else {
          cur = cur ? cur + '\n\n' + p : p;
        }
      }
      if (cur.trim()) pieces.push(cur.trim());

      const { data: src, error: srcErr } = await supabase
        .from('sources')
        .insert({
          kb_id,
          source_type: 'url',
          name: title || url,
          original_path: null,
          source_url: url,
          mime_type: 'text/html',
          size_bytes: text.length,
          status: 'processing',
          metadata: { depth, crawled_at: new Date().toISOString() },
        })
        .select()
        .single();
      if (srcErr || !src) return 0;

      // Embed pieces via Gemini directly (we already have the key here)
      const apiKey = Deno.env.get('GEMINI_API_KEY');
      let embeddings: number[][] = [];
      if (apiKey && pieces.length) {
        try {
          const embedResp = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/text-embedding-004:batchEmbedContents?key=${apiKey}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                requests: pieces.slice(0, 60).map((t) => ({
                  model: 'models/text-embedding-004',
                  content: { parts: [{ text: t.slice(0, 8000) }] },
                  taskType: 'RETRIEVAL_DOCUMENT',
                })),
              }),
            }
          );
          if (embedResp.ok) {
            const ed = await embedResp.json();
            embeddings = (ed.embeddings ?? []).map((e: { embedding?: { values?: number[] } }) => e.embedding?.values ?? []);
          }
        } catch { /* fall back to keyword-only */ }
      }

      const rows = pieces.map((content, i) => ({
        kb_id,
        source_id: src.id,
        content,
        chunk_index: i,
        source_type: 'url',
        source_path: null,
        source_url: url,
        page_number: null,
        row_number: null,
        sheet_name: null,
        section: title,
        json_path: null,
        metadata: { depth },
        embedding: embeddings[i] ? `[${embeddings[i].join(',')}]` : null,
        embedding_model: embeddings[i] ? 'text-embedding-004' : null,
      }));

      const { error: cErr } = await supabase.from('chunks').insert(rows);
      if (cErr) {
        await supabase.from('sources').update({ status: 'failed', error: cErr.message }).eq('id', src.id);
        return 0;
      }
      await supabase.from('sources').update({ status: 'indexed' }).eq('id', src.id);
      return rows.length;
    };

    let crawledCount = 0;
    while (queue.length && crawledCount < maxPages) {
      const { url, depth } = queue.shift()!;
      if (visited.has(url)) continue;
      visited.add(url);

      const u = new URL(url);
      if (respectRobots) {
        const robots = await getRobots(u.origin);
        if (!robotsAllows(robots, u.pathname)) {
          pages.push({ url, title: '', depth, status: 'skipped', error: 'Blocked by robots.txt', links_found: 0, chunks: 0 });
          continue;
        }
      }

      const resp = await fetchPage(url);
      if (!resp.ok || !resp.html) {
        pages.push({ url, title: '', depth, status: 'failed', error: resp.error, links_found: 0, chunks: 0 });
        continue;
      }

      const { title, text, headings } = htmlToText(resp.html);
      if (!text || text.length < 50) {
        pages.push({ url, title, depth, status: 'failed', error: 'No extractable content', links_found: 0, chunks: 0 });
        continue;
      }

      const chunksIndexed = await chunkUpstream(url, title, text, depth);
      crawledCount++;
      pages.push({
        url, title, depth, status: 'crawled', links_found: 0, chunks: chunksIndexed,
      });

      // Discover links for the next level
      if (depth < maxDepth) {
        const links = extractLinks(resp.html, url);
        for (const link of links) {
          const check = validateUrl(link);
          if (!check.ok || !check.hostname) continue;
          if (sameDomain) {
            if (!seedHosts.has(check.hostname)) {
              const subdomainOk =
                includeSubdomains && rootDomain(check.hostname) === rootDomain([...seedHosts][0]);
              if (!subdomainOk) continue;
            }
          }
          if (visited.has(check.normalized!)) continue;
          // Skip obvious binaries
          if (/\.(pdf|zip|png|jpe?g|gif|svg|mp4|mp3|avi|mov|css|js|json|xml|woff2?|ico|dmg|exe)(\?|$)/i.test(check.normalized!)) continue;
          queue.push({ url: check.normalized!, depth: depth + 1 });
        }
      }

      if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
    }

    return new Response(
      JSON.stringify({
        crawled: crawledCount,
        pages,
        rejected,
        queued_remaining: queue.length,
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Internal error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
