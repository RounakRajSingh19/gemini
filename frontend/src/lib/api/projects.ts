import { supabase } from '../supabase';
import type { CrawlerConfig, KnowledgeBase, Workspace } from '../../types';

// ---------- Projects (Workspaces) ----------
export async function listWorkspaces(): Promise<Workspace[]> {
  const { data, error } = await supabase
    .from('workspaces')
    .select('*')
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data ?? []) as Workspace[];
}

export async function createWorkspace(name: string, description?: string): Promise<Workspace> {
  const { data, error } = await supabase
    .from('workspaces')
    .insert({ name: name.trim(), description: description?.trim() || null })
    .select()
    .single();
  if (error) throw error;
  return data as Workspace;
}

export async function ensureDefaultWorkspace(): Promise<Workspace> {
  const existing = await listWorkspaces();
  if (existing.length > 0) return existing[0];
  return createWorkspace('Default Project', 'Primary document collection project');
}

// ---------- Collections (Knowledge Bases) ----------
export async function listKnowledgeBases(workspaceId?: string | null): Promise<KnowledgeBase[]> {
  let query = supabase.from('knowledge_bases').select('*').order('created_at', { ascending: false });
  if (workspaceId) query = query.eq('workspace_id', workspaceId);
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as KnowledgeBase[];
}

export interface CreateKbInput {
  workspace_id: string;
  name: string;
  description?: string;
  embedding_provider?: string;
  embedding_model?: string;
  chunk_size?: number;
  chunk_overlap?: number;
  retrieval_top_k?: number;
  crawler_config?: CrawlerConfig;
}

export async function createKnowledgeBase(input: CreateKbInput): Promise<KnowledgeBase> {
  const { data, error } = await supabase
    .from('knowledge_bases')
    .insert({
      workspace_id: input.workspace_id,
      name: input.name.trim(),
      description: input.description?.trim() || null,
      embedding_provider: input.embedding_provider ?? 'gemini',
      embedding_model: input.embedding_model ?? 'gemini-embedding-001',
      chunk_size: input.chunk_size ?? 600,
      chunk_overlap: input.chunk_overlap ?? 100,
      retrieval_top_k: input.retrieval_top_k ?? 8,
      crawler_config: input.crawler_config ?? {
        max_depth: 3,
        max_pages: 25,
        same_domain: true,
        include_subdomains: false,
        request_delay: 500,
        respect_robots: true,
      },
      status: 'ready',
    })
    .select()
    .single();
  if (error) throw error;
  return data as KnowledgeBase;
}

export async function updateKnowledgeBase(
  id: string,
  patch: Partial<Omit<KnowledgeBase, 'id' | 'workspace_id' | 'created_at'>>
): Promise<KnowledgeBase> {
  const { data, error } = await supabase
    .from('knowledge_bases')
    .update(patch)
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return data as KnowledgeBase;
}

export async function deleteKnowledgeBase(id: string): Promise<void> {
  const { error } = await supabase.from('knowledge_bases').delete().eq('id', id);
  if (error) throw error;
}
