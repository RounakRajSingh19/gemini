export type SourceType = 'file' | 'archive_member' | 'url' | 'text';

export type SourceStatus = 'pending' | 'processing' | 'indexed' | 'failed';

export type JobStatus =
  | 'queued'
  | 'processing'
  | 'completed'
  | 'partially_completed'
  | 'failed'
  | 'cancelled';

export interface Workspace {
  id: string;
  name: string;
  description: string | null;
  created_at: string;
}

export interface KnowledgeBase {
  id: string;
  workspace_id: string;
  name: string;
  description: string | null;
  embedding_provider: string;
  embedding_model: string;
  chunk_size: number;
  chunk_overlap: number;
  retrieval_top_k: number;
  crawler_config: CrawlerConfig;
  status: string;
  created_at: string;
}

export interface CrawlerConfig {
  max_depth: number;
  max_pages: number;
  same_domain: boolean;
  include_subdomains: boolean;
  request_delay: number;
  respect_robots: boolean;
}

export interface Source {
  id: string;
  kb_id: string;
  source_type: SourceType;
  name: string;
  original_path: string | null;
  source_url: string | null;
  mime_type: string | null;
  size_bytes: number | null;
  status: SourceStatus;
  error: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface Chunk {
  id: string;
  kb_id: string;
  source_id: string;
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
  created_at: string;
}

export interface IngestionJob {
  id: string;
  kb_id: string;
  job_type: string;
  status: JobStatus;
  total_files: number;
  processed_files: number;
  failed_files: number;
  chunks_created: number;
  embeddings_generated: number;
  error: string | null;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
}

export interface IngestionError {
  id: string;
  job_id: string;
  source_name: string;
  error: string;
  created_at: string;
}

export interface DiscoveredLink {
  id: string;
  kb_id: string;
  job_id: string | null;
  source_id: string | null;
  source_location: string | null;
  url: string;
  link_type: 'internal' | 'external';
  crawl_status: 'pending' | 'queued' | 'crawled' | 'failed' | 'skipped';
  created_at: string;
}

export interface Conversation {
  id: string;
  kb_id: string | null;
  title: string;
  created_at: string;
}

export interface CitationSource {
  source_id: string;
  source_name: string;
  source_path?: string | null;
  source_type: string;
  page_number: number | null;
  row_number: number | null;
  sheet_name: string | null;
  section: string | null;
  json_path: string | null;
  source_url: string | null;
  snippet: string;
  score: number;
}

export interface ChatMessage {
  id: string;
  conversation_id: string;
  role: 'user' | 'assistant';
  content: string;
  sources: CitationSource[];
  retrieval_mode: string | null;
  created_at: string;
}

export interface StructuredTable {
  id: string;
  kb_id: string;
  source_id: string;
  table_name: string;
  columns: { name: string; type: string }[];
  row_count: number;
  created_at: string;
}

export interface AnalyticsOverview {
  knowledge_bases: number;
  sources: number;
  webpages: number;
  chunks: number;
  embeddings: number;
  structured_records: number;
  failed_jobs: number;
}

export interface ChatRequest {
  kb_id?: string;
  kb_ids?: string[];
  question: string;
  conversation_id?: string;
  retrieval_mode: 'semantic' | 'keyword' | 'hybrid' | 'structured' | 'auto';
  history: { role: 'user' | 'assistant'; content: string }[];
}
