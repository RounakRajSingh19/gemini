import type { ExtractedDoc, ExtractResult } from '../parser_types';

// ---------- CSV ----------
export async function parseCsv(file: File, maxRows = 500): Promise<ExtractResult> {
  const text = await file.text();
  const lines = text.split('\n').filter((l) => l.trim());
  if (!lines.length) return { docs: [{ content: '[Empty CSV]' }], doc_metadata: { row_count: 0 } };

  // Detect delimiter: comma vs semicolon vs tab based on first-line frequency
  const first = lines[0];
  const counts = { ',': 0, ';': 0, '\t': 0 };
  for (const ch of first) if (ch in counts) counts[ch as keyof typeof counts]++;
  const delimiter = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0] || ',';

  const splitLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
        else inQ = !inQ;
      } else if (ch === delimiter && !inQ) {
        out.push(cur); cur = '';
      } else cur += ch;
    }
    out.push(cur);
    return out.map((s) => s.trim());
  };

  const headers = splitLine(lines[0]);
  const docs: ExtractedDoc[] = [];
  const totalRows = lines.length - 1;

  // Batch rows into groups for context-preserving chunks; keep row numbers
  const BATCH = 25;
  for (let batch = 0; batch * BATCH < Math.min(totalRows, maxRows); batch++) {
    const start = batch * BATCH + 1;
    const end = Math.min((batch + 1) * BATCH, totalRows);
    const rows: string[] = [];
    for (let r = start; r <= end; r++) {
      const vals = splitLine(lines[r]);
      const obj: Record<string, string> = {};
      headers.forEach((h, i) => { obj[h] = vals[i] ?? ''; });
      rows.push(JSON.stringify(obj));
    }
    docs.push({
      content: `CSV file: ${file.name}\nColumns: ${headers.join(', ')}\nRows ${start}-${end}:\n${rows.join('\n')}`,
      row_number: start,
      section: `Rows ${start}-${end}`,
      metadata: { columns: headers, row_start: start, row_end: end, delimiter },
    });
  }

  // Structured payloads for the analytical store
  const structuredRows: Record<string, string>[] = [];
  for (let r = 1; r <= Math.min(totalRows, maxRows); r++) {
    const vals = splitLine(lines[r]);
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => { obj[h] = vals[i] ?? ''; });
    structuredRows.push(obj);
  }

  return {
    docs,
    doc_metadata: { row_count: totalRows, columns: headers, delimiter },
    structured_rows: structuredRows,
    structured_columns: headers,
  };
}

// ---------- JSON / JSONL ----------
export function flattenJson(obj: unknown, prefix = '', out: Record<string, unknown> = {}): Record<string, unknown> {
  if (obj === null || obj === undefined) {
    out[prefix || 'root'] = null;
  } else if (Array.isArray(obj)) {
    if (obj.every((x) => typeof x !== 'object')) out[prefix] = obj;
    else obj.forEach((v, i) => flattenJson(v, prefix ? `${prefix}[${i}]` : `[${i}]`, out));
  } else if (typeof obj === 'object') {
    const entries = Object.entries(obj as Record<string, unknown>);
    if (!entries.length && prefix) out[prefix] = '{}';
    for (const [k, v] of entries) flattenJson(v, prefix ? `${prefix}.${k}` : k, out);
  } else {
    out[prefix] = obj;
  }
  return out;
}

export async function parseJson(file: File): Promise<ExtractResult> {
  const text = await file.text();

  const parseAsJsonl = (): ExtractResult => {
    const docs: ExtractedDoc[] = [];
    const lines = text.split('\n').filter((l) => l.trim());
    lines.forEach((line, i) => {
      try {
        const obj = JSON.parse(line);
        docs.push({
          content: `JSONL ${file.name} line ${i + 1}:\n${JSON.stringify(obj, null, 2)}`,
          row_number: i + 1,
          section: `Line ${i + 1}`,
          json_path: `$[${i}]`,
        });
      } catch {
        docs.push({ content: `[JSONL parse error on line ${i + 1}]`, row_number: i + 1 });
      }
    });
    return { docs, doc_metadata: { line_count: lines.length, format: 'jsonl' } };
  };

  if (file.name.endsWith('.jsonl')) {
    return parseAsJsonl();
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return parseAsJsonl();
  }
  const flat = flattenJson(parsed);
  const docs: ExtractedDoc[] = [];
  const keys = Object.keys(flat);

  // Group leaf paths into readable chunks
  const BATCH = 50;
  for (let i = 0; i < keys.length; i += BATCH) {
    const slice = keys.slice(i, i + BATCH);
    const lines = slice.map((k) => `${k} = ${JSON.stringify(flat[k])}`);
    docs.push({
      content: `JSON file: ${file.name}\nPaths:\n${lines.join('\n')}`,
      json_path: slice[0],
      section: `Paths ${slice[0]} ...`,
      metadata: { path_count: slice.length },
    });
  }

  return {
    docs,
    doc_metadata: { leaf_count: keys.length, top_level_keys: Array.isArray(parsed) ? '[array]' : (parsed && typeof parsed === 'object' ? Object.keys(parsed as Record<string, unknown>) : []) },
  };
}

// ---------- XML ----------
// Uses DOMParser; browsers refuse external entities by default (XXE-safe).
export async function parseXml(file: File): Promise<ExtractResult> {
  const text = await file.text();
  const dom = new DOMParser().parseFromString(text, 'application/xml');

  const err = dom.querySelector('parsererror');
  if (err) throw new Error('Invalid XML: ' + err.textContent?.slice(0, 200));

  const docs: ExtractedDoc[] = [];

  const walk = (el: Element, path: string) => {
    const children = Array.from(el.children);
    const ownText = Array.from(el.childNodes)
      .filter((n) => n.nodeType === Node.TEXT_NODE)
      .map((n) => n.textContent?.trim())
      .filter(Boolean)
      .join(' ');

    const attrs = Array.from(el.attributes).map((a) => `@${a.name}=${a.value}`).join(' ');

    if (!children.length) {
      if (ownText) {
        docs.push({
          content: `XML ${file.name}\n${path}: ${ownText}${attrs ? ` (${attrs})` : ''}`,
          json_path: path,
          section: path.split('/').slice(-1)[0] ?? path,
        });
      }
      return;
    }

    if (ownText || attrs) {
      docs.push({
        content: `XML ${file.name}\n${path} ${attrs}\nText: ${ownText}`,
        json_path: path,
        section: path.split('/').slice(-1)[0] ?? path,
      });
    }

    // Count children by tag name for context
    const tagCounts = new Map<string, number>();
    children.forEach((c) => tagCounts.set(c.tagName, (tagCounts.get(c.tagName) ?? 0) + 1));

    children.forEach((c, i) => {
      const count = tagCounts.get(c.tagName) ?? 1;
      const childPath = count > 1 ? `${path}/${c.tagName}[${i}]` : `${path}/${c.tagName}`;
      walk(c, childPath);
    });
  };

  walk(dom.documentElement, `/${dom.documentElement.tagName}`);

  return {
    docs: docs.length ? docs : [{ content: `[Empty XML document: ${file.name}]` }],
    doc_metadata: { element_count: docs.length, root: dom.documentElement.tagName },
  };
}

