import { supabase } from '../supabase';
import type { ChatMessage, ChatRequest, CitationSource, Conversation } from '../../types';

export async function listConversations(kbId?: string | null): Promise<Conversation[]> {
  let query = supabase.from('conversations').select('*').order('created_at', { ascending: false });
  if (kbId) query = query.eq('kb_id', kbId);
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as Conversation[];
}

export async function createConversation(kbId: string | null, title = 'New conversation'): Promise<Conversation> {
  const { data, error } = await supabase
    .from('conversations')
    .insert({ kb_id: kbId, title })
    .select()
    .single();
  if (error) throw error;
  return data as Conversation;
}

export async function updateConversationTitle(id: string, title: string): Promise<void> {
  const { error } = await supabase.from('conversations').update({ title: title.slice(0, 100) }).eq('id', id);
  if (error) throw error;
}

export async function deleteConversation(id: string): Promise<void> {
  const { error } = await supabase.from('conversations').delete().eq('id', id);
  if (error) throw error;
}

export async function listMessages(conversationId: string): Promise<ChatMessage[]> {
  const { data, error } = await supabase
    .from('messages')
    .select('*')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data ?? []) as ChatMessage[];
}

export async function saveMessage(msg: {
  conversation_id: string;
  role: 'user' | 'assistant';
  content: string;
  sources?: CitationSource[];
  retrieval_mode?: string | null;
}): Promise<ChatMessage> {
  const { data, error } = await supabase
    .from('messages')
    .insert({
      conversation_id: msg.conversation_id,
      role: msg.role,
      content: msg.content,
      sources: msg.sources ?? [],
      retrieval_mode: msg.retrieval_mode ?? null,
    })
    .select()
    .single();
  if (error) throw error;
  return data as ChatMessage;
}

export interface ChatResponse {
  answer: string;
  citations: CitationSource[];
  structured_rows?: Record<string, unknown>[];
  mode_used: string;
  evidence_found: boolean;
}

export async function askRagChat(req: ChatRequest): Promise<ChatResponse> {
  const resp = await fetch('/api/rag/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || data.error) {
    throw new Error(data.error || `Backend RAG error (${resp.status})`);
  }
  return data as ChatResponse;
}
