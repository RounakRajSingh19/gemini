import { supabase } from '../supabase';
import type { DiscoveredLink, IngestionError, IngestionJob } from '../../types';

export async function createIngestionJob(kbId: string, jobType: string, totalFiles = 0): Promise<IngestionJob> {
  const { data, error } = await supabase
    .from('ingestion_jobs')
    .insert({
      kb_id: kbId,
      job_type: jobType,
      status: 'queued',
      total_files: totalFiles,
    })
    .select()
    .single();
  if (error) throw error;
  return data as IngestionJob;
}

export async function listIngestionJobs(kbId?: string | null): Promise<IngestionJob[]> {
  let query = supabase.from('ingestion_jobs').select('*').order('created_at', { ascending: false }).limit(100);
  if (kbId) query = query.eq('kb_id', kbId);
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as IngestionJob[];
}

export async function listIngestionErrors(jobId: string): Promise<IngestionError[]> {
  const { data, error } = await supabase
    .from('ingestion_errors')
    .select('*')
    .eq('job_id', jobId)
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data ?? []) as IngestionError[];
}

export async function cancelIngestionJob(jobId: string): Promise<void> {
  const { error } = await supabase
    .from('ingestion_jobs')
    .update({ status: 'cancelled', completed_at: new Date().toISOString() })
    .eq('id', jobId);
  if (error) throw error;
}

export async function listDiscoveredLinks(kbId?: string | null): Promise<DiscoveredLink[]> {
  let query = supabase.from('discovered_links').select('*').order('created_at', { ascending: false }).limit(200);
  if (kbId) query = query.eq('kb_id', kbId);
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as DiscoveredLink[];
}

export async function ingestLink(
  kbId: string,
  url: string
): Promise<{ source_id: string; title: string; url: string; chunks: number }> {
  const resp = await fetch('/api/ingest-url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kb_id: kbId, url }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || data.error) {
    throw new Error(data.error || `Failed to process link (${resp.status})`);
  }
  return data;
}
