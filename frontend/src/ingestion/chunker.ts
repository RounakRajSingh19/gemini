// Intelligent chunking engine. Strategy depends on content type so that
// tables, code units, JSON paths and page boundaries are not broken arbitrarily.
import type { ExtractedDoc } from './parser_types';

export interface PreparedChunk {
  content: string;
  chunk_index: number;
  source_type: string;
  source_path: string | null;
  source_url: string | null;
  page_number: number | null;
  row_number: number | null;
  sheet_name: string | null;
  section: string | null;
  json_path: string | null;
  metadata: Record<string, unknown>;
}

export interface ChunkOptions {
  chunkSize: number; // target characters per chunk
  chunkOverlap: number; // overlap characters for prose splitting
}

const DEFAULTS: ChunkOptions = { chunkSize: 2400, chunkOverlap: 300 };

/** Split prose on paragraph boundaries with overlap. */
function splitProse(text: string, opts: ChunkOptions): string[] {
  const { chunkSize, chunkOverlap } = opts;
  if (text.length <= chunkSize) return [text];

  const paragraphs = text.split(/\n\n+/);
  const out: string[] = [];
  let cur = '';

  const push = () => {
    if (cur.trim()) out.push(cur.trim());
    cur = '';
  };

  for (const p of paragraphs) {
    // Paragraph larger than the limit: hard-split on sentences, then characters.
    if (p.length > chunkSize) {
      push();
      const sentences = p.match(/[^.!?\n]+[.!?]*\s*/g) ?? [p];
      let s = '';
      for (const sentence of sentences) {
        if ((s + sentence).length > chunkSize) {
          if (s) out.push(s.trim());
          // Single sentence longer than limit: character-split with overlap
          if (sentence.length > chunkSize) {
            let pos = 0;
            while (pos < sentence.length) {
              out.push(sentence.slice(pos, pos + chunkSize).trim());
              pos += chunkSize - chunkOverlap;
            }
            s = '';
          } else {
            s = sentence;
          }
        } else {
          s += sentence;
        }
      }
      if (s.trim()) out.push(s.trim());
    } else if ((cur + '\n\n' + p).length > chunkSize) {
      push();
      cur = p;
    } else {
      cur = cur ? cur + '\n\n' + p : p;
    }
  }
  push();
  return out.filter(Boolean);
}

/**
 * Chunk extracted docs according to their content kind.
 * - docs carrying page_number: PDF/PPTX page-aware (split long pages by prose)
 * - docs carrying row_number + metadata.columns: CSV/Excel batches (kept whole)
 * - docs carrying json_path: JSON/XML paths (kept whole, small)
 * - docs with metadata.is_table: kept whole
 * - code (metadata.language): kept whole per def unit (already bounded by parser)
 * - plain text: paragraph-aware splitting with overlap
 */
export function chunkDocs(
  docs: ExtractedDoc[],
  sourceType: string,
  sourcePath: string | null,
  sourceUrl: string | null,
  opts: Partial<ChunkOptions> = {}
): PreparedChunk[] {
  const o = { ...DEFAULTS, ...opts };
  const chunks: PreparedChunk[] = [];

  for (const doc of docs) {
    const meta = doc.metadata ?? {};
    const kind = String(meta.kind ?? 'prose');
    const base = {
      source_type: sourceType,
      source_path: sourcePath,
      source_url: sourceUrl,
      page_number: doc.page_number ?? null,
      row_number: doc.row_number ?? null,
      sheet_name: doc.sheet_name ?? null,
      section: doc.section ?? null,
      json_path: doc.json_path ?? null,
      metadata: meta,
    };

    // Atomic units are kept whole regardless of size (bounded by parser)
    if (kind === 'atomic' || meta.is_table || meta.is_imports || meta.is_comments) {
      chunks.push({ content: doc.content, chunk_index: chunks.length, ...base });
      continue;
    }

    const pieces = splitProse(doc.content, o);
    for (const piece of pieces) {
      chunks.push({ content: piece, chunk_index: chunks.length, ...base });
    }
  }

  return chunks;
}

/** Assign a chunking kind to a doc given the parser that produced it. */
export function tagDocKind(doc: ExtractedDoc, parser: string): ExtractedDoc {
  const meta = { ...(doc.metadata ?? {}) };
  switch (parser) {
    case 'csv':
    case 'excel':
      meta.kind = 'atomic'; // row batches stay whole
      break;
    case 'json':
    case 'xml':
    case 'yaml':
      meta.kind = 'atomic';
      break;
    case 'code':
      meta.kind = doc.metadata?.is_imports || doc.metadata?.is_comments ? 'atomic' : 'code';
      break;
    case 'pdf':
    case 'pptx':
    case 'text':
    case 'html':
    case 'docx':
    default:
      if (!meta.kind) meta.kind = 'prose';
      break;
  }
  return { ...doc, metadata: meta };
}
