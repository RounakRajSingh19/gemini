import { createClient } from '@supabase/supabase-js';
import { ENV } from '../backend/env.mjs';
import { EMBED_MODEL, embedAll } from './gemini.mjs';

const supabase = createClient(ENV.SUPABASE_URL, ENV.SUPABASE_ANON_KEY);

/**
 * Stores a parsed source, its structured records (if CSV/Excel),
 * generates 768d vector embeddings, and saves all chunks into Supabase.
 */
export async function ingestSourceChunks(payload) {
  const {
    kb_id,
    source_type,
    name,
    original_path = null,
    source_url = null,
    mime_type = 'text/plain',
    size_bytes = null,
    doc_metadata = {},
    structured_rows = [],
    structured_columns = [],
    chunks = [],
  } = payload;

  if (!kb_id || !name || !Array.isArray(chunks)) {
    throw new Error('kb_id, name, and chunks are required');
  }

  const { data: src, error: srcErr } = await supabase
    .from('sources')
    .insert({
      kb_id,
      source_type,
      name,
      original_path,
      source_url,
      mime_type,
      size_bytes,
      status: 'processing',
      metadata: doc_metadata,
    })
    .select()
    .single();
  if (srcErr) throw srcErr;

  let structured = null;
  if (structured_rows.length && structured_columns.length) {
    const tableName = name.replace(/\.[^.]+$/, '').replace(/[^\w]/g, '_').toLowerCase() || 'dataset';
    const columns = structured_columns.map((c) => ({ name: c, type: 'text' }));
    const { data: tbl, error: tblErr } = await supabase
      .from('structured_tables')
      .insert({
        kb_id,
        source_id: src.id,
        table_name: tableName,
        columns,
        row_count: structured_rows.length,
      })
      .select()
      .single();
    if (!tblErr && tbl) {
      const recs = structured_rows.map((row, i) => ({
        table_id: tbl.id,
        row_number: i + 1,
        data: row,
      }));
      const { error: recErr } = await supabase.from('structured_records').insert(recs);
      if (recErr) throw recErr;
      structured = { table_name: tableName, columns: structured_columns, rows: recs.length };
    }
  }

  let embeddings = [];
  let embedModelUsed = null;
  if (chunks.length && ENV.GEMINI_API_KEY) {
    try {
      embeddings = await embedAll(chunks.map((c) => String(c.content || '').slice(0, 6000)));
      embedModelUsed = EMBED_MODEL;
    } catch (err) {
      console.warn('[ingest] Embedding fallback (keyword-only):', err.message);
      embeddings = [];
    }
  }

  const INSERT_BATCH = 64;
  for (let i = 0; i < chunks.length; i += INSERT_BATCH) {
    const slice = chunks.slice(i, i + INSERT_BATCH);
    const rows = slice.map((c, j) => {
      const vec = embeddings[i + j];
      return {
        kb_id,
        source_id: src.id,
        content: c.content,
        chunk_index: c.chunk_index ?? i + j,
        source_type: c.source_type ?? source_type,
        source_path: c.source_path ?? original_path,
        source_url: c.source_url ?? source_url,
        page_number: c.page_number ?? null,
        row_number: c.row_number ?? null,
        sheet_name: c.sheet_name ?? null,
        section: c.section ?? null,
        json_path: c.json_path ?? null,
        metadata: c.metadata ?? {},
        embedding: vec?.length ? `[${vec.join(',')}]` : null,
        embedding_model: vec?.length ? embedModelUsed : null,
      };
    });
    const { error: chunkErr } = await supabase.from('chunks').insert(rows);
    if (chunkErr) throw chunkErr;
  }

  await supabase.from('sources').update({ status: 'indexed', error: null }).eq('id', src.id);

  return {
    source_id: src.id,
    chunks: chunks.length,
    embeddings_generated: embeddings.filter((e) => e?.length).length,
    structured,
  };
}
