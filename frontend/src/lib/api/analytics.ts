import { supabase } from '../supabase';
import type { AnalyticsOverview } from '../../types';

export async function getAnalyticsOverview(): Promise<AnalyticsOverview> {
  const [kbs, srcs, urls, chunks, embs, structs, failed] = await Promise.all([
    supabase.from('knowledge_bases').select('id', { count: 'exact', head: true }),
    supabase.from('sources').select('id', { count: 'exact', head: true }),
    supabase.from('sources').select('id', { count: 'exact', head: true }).eq('source_type', 'url'),
    supabase.from('chunks').select('id', { count: 'exact', head: true }),
    supabase.from('chunks').select('id', { count: 'exact', head: true }).not('embedding', 'is', null),
    supabase.from('structured_records').select('id', { count: 'exact', head: true }),
    supabase.from('ingestion_jobs').select('id', { count: 'exact', head: true }).eq('status', 'failed'),
  ]);

  return {
    knowledge_bases: kbs.count ?? 0,
    sources: srcs.count ?? 0,
    webpages: urls.count ?? 0,
    chunks: chunks.count ?? 0,
    embeddings: embs.count ?? 0,
    structured_records: structs.count ?? 0,
    failed_jobs: failed.count ?? 0,
  };
}
