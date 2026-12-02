import { supabase } from '../supabase';
import { embedQuery, embedTexts } from '../embeddings';
import type { Chunk, Source, StructuredTable } from '../../types';

export async function listSources(kbId?: string | null): Promise<Source[]> {
  let query = supabase.from('sources').select('*').order('created_at', { ascending: false });
  if (kbId) query = query.eq('kb_id', kbId);
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as Source[];
}

export async function listSourceChunks(sourceId: string): Promise<Chunk[]> {
  const { data, error } = await supabase
    .from('chunks')
    .select('*')
    .eq('source_id', sourceId)
    .order('chunk_index', { ascending: true });
  if (error) throw error;
  return (data ?? []) as Chunk[];
}

export async function deleteSource(sourceId: string): Promise<void> {
  const { error } = await supabase.from('sources').delete().eq('id', sourceId);
  if (error) throw error;
}

export async function reindexSource(sourceId: string): Promise<number> {
  const chunks = await listSourceChunks(sourceId);
  if (!chunks.length) return 0;
  await supabase.from('sources').update({ status: 'processing', error: null }).eq('id', sourceId);
  try {
    const texts = chunks.map((c) => c.content.slice(0, 6000));
    const { embeddings, model } = await embedTexts(texts);
    for (let i = 0; i < chunks.length; i++) {
      const emb = embeddings[i];
      if (!emb) continue;
      await supabase
        .from('chunks')
        .update({ embedding: `[${emb.join(',')}]`, embedding_model: model || null })
        .eq('id', chunks[i].id);
    }
    await supabase.from('sources').update({ status: 'indexed', error: null }).eq('id', sourceId);
    return chunks.length;
  } catch (err) {
    await supabase
      .from('sources')
      .update({ status: 'failed', error: (err as Error).message })
      .eq('id', sourceId);
    throw err;
  }
}

export async function listStructuredTables(kbId?: string | null): Promise<StructuredTable[]> {
  let query = supabase.from('structured_tables').select('*').order('created_at', { ascending: false });
  if (kbId) query = query.eq('kb_id', kbId);
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as StructuredTable[];
}

export async function searchKnowledgeBase(
  kbId: string,
  queryText: string,
  mode: 'semantic' | 'keyword' | 'hybrid' = 'hybrid',
  matchCount = 12
) {
  let queryEmbedding: number[] | null = null;
  if (mode !== 'keyword') {
    queryEmbedding = await embedQuery(queryText);
  }
  const { data, error } = await supabase.rpc('hybrid_search', {
    p_kb_id: kbId,
    p_query_text: queryText,
    p_query_embedding: queryEmbedding,
    p_match_count: matchCount,
    p_semantic_weight: mode === 'keyword' ? 0 : 1,
    p_keyword_weight: mode === 'semantic' ? 0.2 : 1,
    p_source_types: null,
  });
  if (error) throw error;
  return data ?? [];
}
