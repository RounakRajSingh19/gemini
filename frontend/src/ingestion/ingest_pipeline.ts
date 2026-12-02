// Universal ingestion orchestrator: routes sources through detection -> parsing ->
// normalization -> chunking -> embedding -> indexing, with partial-failure support.
import type { KnowledgeBase } from '../types';
import { detectFile, formatBytes } from './file_detector';
import { extractArchive, DEFAULT_ARCHIVE_LIMITS } from './archive_extractor';
import { chunkDocs, tagDocKind } from './chunker';
import { supabase } from '../lib/supabase';
import {
  parseText, parsePdf, parseDocx, parseCsv, parseJson, parseXml, parseHtml,
  parseCode, parseYaml, parsePptx, parseExcel, parseMediaFile,
} from './parsers';
import type { ExtractedDoc, ExtractResult } from './parser_types';

export interface IngestProgress {
  stage: 'detecting' | 'extracting' | 'parsing' | 'chunking' | 'embedding' | 'indexing' | 'done' | 'error';
  pct: number;
  label: string;
  currentFile?: string;
}

export interface IngestFileResult {
  sourceId: string | null;
  name: string;
  path: string | null;
  status: 'indexed' | 'failed' | 'unsupported';
  chunks: number;
  error?: string;
  structured?: { table_name: string; columns: string[]; rows: number } | null;
  links?: string[] | null;
}

export interface IngestSummary {
  results: IngestFileResult[];
  chunksCreated: number;
  embeddingsGenerated: number;
  failed: number;
  succeeded: number;
  unsupported: number;
}

const MAX_EMBED_CHARS = 6000;

function truncateForEmbedding(text: string): string {
  return text.length > MAX_EMBED_CHARS ? text.slice(0, MAX_EMBED_CHARS) : text;
}

async function parseByCategory(
  file: File,
  parser: string,
  category: string,
  onProgress?: (pct: number) => void
): Promise<ExtractResult> {
  switch (parser) {
    case 'pdf': return parsePdf(file, onProgress);
    case 'docx': return parseDocx(file);
    case 'csv': return parseCsv(file);
    case 'json': return parseJson(file);
    case 'xml': return parseXml(file);
    case 'html': return parseHtml(file);
    case 'code': return parseCode(file);
    case 'excel': return parseExcel(file);
    case 'pptx': return parsePptx(file);
    case 'text': return file.name.match(/\.(ya?ml)$/i) ? parseYaml(file) : parseText(file);
    case 'image': return parseMediaFile(file, 'image');
    case 'audio': return parseMediaFile(file, 'audio');
    case 'video': return parseMediaFile(file, 'video');
    default:
      throw new Error(`Unsupported category: ${category}`);
  }
}

/** Extract URLs from any text content for the link discovery engine. */
export function extractUrls(text: string): string[] {
  const re = /https?:\/\/[^\s<>"'()\[\]{}]+/g;
  const matches = text.match(re) ?? [];
  return [...new Set(matches.map((u) => u.replace(/[.,;:!]+$/, '')))];
}

/** Send parsed chunks and structured rows to the backend (/api/ingest) for automatic vector embedding & indexing. */
async function indexSource(
  kb: KnowledgeBase,
  params: {
    sourceType: string;
    name: string;
    originalPath: string | null;
    sourceUrl: string | null;
    mimeType: string;
    sizeBytes: number | null;
    docMetadata: Record<string, unknown>;
    structuredRows?: Record<string, string>[];
    structuredColumns?: string[];
  },
  docs: ExtractedDoc[],
  onProgress?: (p: IngestProgress) => void
): Promise<{ sourceId: string; chunks: number; embeddingsGenerated: number; structured: IngestFileResult['structured']; links: string[] }> {
  onProgress?.({ stage: 'chunking', pct: 60, label: `Chunking ${params.name}` });

  const tagged = docs.map((d) => tagDocKind(d, (params.docMetadata.parser as string) ?? 'prose'));
  const chunks = chunkDocs(tagged, params.sourceType, params.originalPath, params.sourceUrl, {
    chunkSize: kb.chunk_size * 4,
    chunkOverlap: kb.chunk_overlap * 4,
  });

  const links: string[] = [];
  for (const c of chunks) {
    for (const u of extractUrls(c.content)) links.push(u);
  }

  onProgress?.({ stage: 'embedding', pct: 75, label: `Indexing & embedding ${chunks.length} chunks on backend...` });

  const resp = await fetch('/api/ingest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      kb_id: kb.id,
      source_type: params.sourceType,
      name: params.name,
      original_path: params.originalPath,
      source_url: params.sourceUrl,
      mime_type: params.mimeType,
      size_bytes: params.sizeBytes,
      doc_metadata: params.docMetadata,
      structured_rows: params.structuredRows ?? [],
      structured_columns: params.structuredColumns ?? [],
      chunks,
    }),
  });

  if (!resp.ok) {
    const errBody = await resp.json().catch(() => ({}));
    throw new Error(errBody.error || `Backend ingest failed (${resp.status})`);
  }

  const data = await resp.json();
  return {
    sourceId: data.source_id,
    chunks: data.chunks ?? chunks.length,
    embeddingsGenerated: data.embeddings_generated ?? 0,
    structured: data.structured ?? null,
    links: [...new Set(links)].slice(0, 100),
  };
}

/** Ingest a batch of uploaded files (handles ZIPs recursively). */
export async function ingestFiles(
  kb: KnowledgeBase,
  files: File[],
  onProgress?: (p: IngestProgress) => void,
  jobId?: string
): Promise<IngestSummary> {
  const results: IngestFileResult[] = [];
  let chunksCreated = 0;
  let embeddingsGenerated = 0;

  const updateJob = async (patch: Record<string, unknown>) => {
    if (!jobId) return;
    await supabase.from('ingestion_jobs').update(patch).eq('id', jobId);
  };

  await updateJob({ status: 'processing', started_at: new Date().toISOString() });

  // Expand archives first
  const flat: { file: File; path: string | null; parent: string | null }[] = [];
  for (const f of files) {
    const det = await detectFile(f);
    if (det.category === 'archive') {
      onProgress?.({ stage: 'extracting', pct: 5, label: `Extracting ${f.name}` });
      const { entries, errors } = await extractArchive(f, DEFAULT_ARCHIVE_LIMITS);
      for (const e of entries) flat.push({ file: e.file, path: e.path, parent: e.parentPath });
      for (const err of errors) results.push({ sourceId: null, name: err.path, path: null, status: 'failed', chunks: 0, error: err.error });
    } else {
      const rel =
        (f as File & { customRelativePath?: string; webkitRelativePath?: string }).customRelativePath ||
        (f as File & { webkitRelativePath?: string }).webkitRelativePath ||
        null;
      flat.push({
        file: f,
        path: rel,
        parent: rel ? rel.split('/').slice(0, -1).join('/') || null : null,
      });
    }
  }

  const total = flat.length;
  await updateJob({ total_files: total });

  for (let idx = 0; idx < flat.length; idx++) {
    const { file, path } = flat[idx];
    const label = path ?? file.name;
    const pct = 5 + Math.round((idx / Math.max(total, 1)) * 90);

    onProgress?.({ stage: 'parsing', pct, label: `Parsing ${label}`, currentFile: label });
    await updateJob({ processed_files: idx });

    try {
      const det = await detectFile(file);
      if (det.category === 'unsupported') {
        results.push({ sourceId: null, name: label, path, status: 'unsupported', chunks: 0, error: 'Unsupported file format' });
        continue;
      }

      const parsed = await parseByCategory(file, det.parser, det.category);
      const docMetadata = { ...parsed.doc_metadata, parser: det.parser, category: det.category, mismatch: det.mismatch };

      const r = await indexSource(
        kb,
        {
          sourceType: path ? 'archive_member' : 'file',
          name: label.split('/').pop() ?? label,
          originalPath: path ?? file.name,
          sourceUrl: null,
          mimeType: det.mime_type,
          sizeBytes: file.size,
          docMetadata,
          structuredRows: parsed.structured_rows,
          structuredColumns: parsed.structured_columns,
        },
        parsed.docs,
        onProgress
      );

      chunksCreated += r.chunks;
      embeddingsGenerated += r.embeddingsGenerated;
      results.push({
        sourceId: r.sourceId, name: label, path, status: 'indexed', chunks: r.chunks,
        structured: r.structured, links: r.links,
      });

      // Record discovered links
      if (r.links?.length) {
        await supabase.from('discovered_links').insert(
          r.links.map((u) => ({
            kb_id: kb.id, job_id: jobId ?? null, source_id: r.sourceId,
            source_location: label, url: u,
            link_type: 'external',
          }))
        );
      }
    } catch (e) {
      const msg = (e as Error).message ?? String(e);
      results.push({ sourceId: null, name: label, path, status: 'failed', chunks: 0, error: msg });
      await supabase.from('ingestion_errors').insert({
        job_id: jobId, source_name: label, error: msg.slice(0, 500),
      });
    }
  }

  const succeeded = results.filter((r) => r.status === 'indexed').length;
  const failed = results.filter((r) => r.status === 'failed').length;
  const unsupported = results.filter((r) => r.status === 'unsupported').length;

  const finalStatus = failed === 0 ? 'completed' : succeeded > 0 ? 'partially_completed' : 'failed';
  await updateJob({
    status: finalStatus,
    processed_files: succeeded,
    failed_files: failed + unsupported,
    chunks_created: chunksCreated,
    embeddings_generated: embeddingsGenerated,
    completed_at: new Date().toISOString(),
  });

  onProgress?.({ stage: 'done', pct: 100, label: `Ingested ${succeeded} files, ${chunksCreated} chunks` });

  return { results, chunksCreated, embeddingsGenerated, failed, succeeded, unsupported };
}

/** Ingest pasted text. */
export async function ingestText(
  kb: KnowledgeBase,
  title: string,
  text: string,
  onProgress?: (p: IngestProgress) => void
): Promise<IngestFileResult> {
  const fake = new File([text], title.endsWith('.txt') ? title : `${title}.txt`, { type: 'text/plain' });
  const parsed = await parseText(fake);
  const r = await indexSource(
    kb,
    {
      sourceType: 'text',
      name: title,
      originalPath: null,
      sourceUrl: null,
      mimeType: 'text/plain',
      sizeBytes: text.length,
      docMetadata: { parser: 'text', category: 'text' },
    },
    parsed.docs,
    onProgress
  );
  return { sourceId: r.sourceId, name: title, path: null, status: 'indexed', chunks: r.chunks, links: r.links };
}

export { formatBytes };
