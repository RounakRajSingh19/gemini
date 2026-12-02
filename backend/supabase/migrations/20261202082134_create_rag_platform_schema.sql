/*
# Universal RAG Intelligence Platform - core schema

1. Extensions
- `vector` (pgvector): stores chunk embeddings and powers semantic search.
- `pg_trgm`: supports fuzzy text matching used by keyword retrieval.

2. New Tables
- `workspaces`: top-level containers. Columns: id, name, description, created_at.
- `knowledge_bases`: a curated collection of indexed content inside a workspace. Columns: id, workspace_id, name, description, embedding_provider, embedding_model, chunk_size, chunk_overlap, retrieval_top_k, crawler_config (jsonb: max_depth, max_pages, same_domain, include_subdomains, request_delay, respect_robots), status, created_at.
- `sources`: one ingested item (a file, extracted archive member, webpage, or pasted text). Columns: id, kb_id, source_type (file|archive_member|url|text), name, original_path, source_url, mime_type, size_bytes, status (pending|processing|indexed|failed), error, metadata (jsonb: page_count, link-locations, etc), created_at.
- `chunks`: searchable text units with optional vector embedding. Columns: id, kb_id, source_id, content, chunk_index, source_type, source_path, source_url, page_number, row_number, sheet_name, section, json_path, metadata, embedding (vector(768)), embedding_model, tsv (generated full-text vector), created_at.
- `ingestion_jobs`: background ingestion job tracking. Columns: id, kb_id, job_type, status (queued|processing|completed|partially_completed|failed|cancelled), total_files, processed_files, failed_files, chunks_created, embeddings_generated, error, started_at, completed_at, created_at.
- `ingestion_errors`: per-file failures attached to a job. Columns: id, job_id, source_name, error, created_at.
- `discovered_links`: URLs found inside documents/pages for the link discovery engine. Columns: id, kb_id, job_id, source_id, source_location, url, link_type (internal|external), crawl_status (pending|queued|crawled|failed|skipped), created_at.
- `conversations`: chat threads. Columns: id, kb_id, title, created_at.
- `messages`: chat messages with citation payloads. Columns: id, conversation_id, role (user|assistant), content, sources (jsonb array of citation cards), retrieval_mode, created_at.
- `structured_tables`: registry of parsed tabular datasets (CSV/Excel sheets). Columns: id, kb_id, source_id, table_name, columns (jsonb array of {name,type}), row_count, created_at.
- `structured_records`: one row of a structured table as jsonb. Columns: id, table_id, row_number, data (jsonb), tsv (generated full-text vector over the serialized row).
- `app_settings`: singleton row holding server-only configuration (LLM API key). Never exposed to anon/authenticated roles.

3. Security
- RLS enabled on every table.
- This build is single-tenant (no sign-in): policies allow anon + authenticated CRUD with USING/WITH CHECK (true) on user-data tables. app_settings has NO grants to anon/authenticated - only service_role (edge functions) can read/write it.
- Indexes: HNSW on chunk embedding, GIN on chunk tsv, btree on all foreign keys and status columns.
*/

create extension if not exists vector with schema extensions;
create extension if not exists pg_trgm with schema extensions;

create table if not exists workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  created_at timestamptz not null default now()
);

create table if not exists knowledge_bases (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  name text not null,
  description text,
  embedding_provider text not null default 'gemini',
  embedding_model text not null default 'text-embedding-004',
  chunk_size int not null default 600,
  chunk_overlap int not null default 100,
  retrieval_top_k int not null default 8,
  crawler_config jsonb not null default '{"max_depth":3,"max_pages":25,"same_domain":true,"include_subdomains":false,"request_delay":500,"respect_robots":true}'::jsonb,
  status text not null default 'ready',
  created_at timestamptz not null default now()
);

create table if not exists sources (
  id uuid primary key default gen_random_uuid(),
  kb_id uuid not null references knowledge_bases(id) on delete cascade,
  source_type text not null,
  name text not null,
  original_path text,
  source_url text,
  mime_type text,
  size_bytes bigint,
  status text not null default 'pending',
  error text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists chunks (
  id uuid primary key default gen_random_uuid(),
  kb_id uuid not null references knowledge_bases(id) on delete cascade,
  source_id uuid not null references sources(id) on delete cascade,
  content text not null,
  chunk_index int not null default 0,
  source_type text not null,
  source_path text,
  source_url text,
  page_number int,
  row_number int,
  sheet_name text,
  section text,
  json_path text,
  metadata jsonb not null default '{}'::jsonb,
  embedding extensions.vector(768),
  embedding_model text,
  tsv tsvector generated always as (to_tsvector('english', coalesce(content, ''))) stored,
  created_at timestamptz not null default now()
);

create table if not exists ingestion_jobs (
  id uuid primary key default gen_random_uuid(),
  kb_id uuid not null references knowledge_bases(id) on delete cascade,
  job_type text not null,
  status text not null default 'queued',
  total_files int not null default 0,
  processed_files int not null default 0,
  failed_files int not null default 0,
  chunks_created int not null default 0,
  embeddings_generated int not null default 0,
  error text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists ingestion_errors (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references ingestion_jobs(id) on delete cascade,
  source_name text not null,
  error text not null,
  created_at timestamptz not null default now()
);

create table if not exists discovered_links (
  id uuid primary key default gen_random_uuid(),
  kb_id uuid not null references knowledge_bases(id) on delete cascade,
  job_id uuid references ingestion_jobs(id) on delete cascade,
  source_id uuid references sources(id) on delete cascade,
  source_location text,
  url text not null,
  link_type text not null default 'internal',
  crawl_status text not null default 'pending',
  created_at timestamptz not null default now()
);

create table if not exists conversations (
  id uuid primary key default gen_random_uuid(),
  kb_id uuid references knowledge_bases(id) on delete set null,
  title text not null default 'New conversation',
  created_at timestamptz not null default now()
);

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  role text not null,
  content text not null,
  sources jsonb not null default '[]'::jsonb,
  retrieval_mode text,
  created_at timestamptz not null default now()
);

create table if not exists structured_tables (
  id uuid primary key default gen_random_uuid(),
  kb_id uuid not null references knowledge_bases(id) on delete cascade,
  source_id uuid not null references sources(id) on delete cascade,
  table_name text not null,
  columns jsonb not null default '[]'::jsonb,
  row_count int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists structured_records (
  id uuid primary key default gen_random_uuid(),
  table_id uuid not null references structured_tables(id) on delete cascade,
  row_number int not null,
  data jsonb not null,
  tsv tsvector generated always as (to_tsvector('english', coalesce(data::text, ''))) stored
);

create table if not exists app_settings (
  id int primary key default 1 check (id = 1),
  gemini_api_key text,
  llm_model text not null default 'gemini-2.0-flash',
  updated_at timestamptz not null default now()
);

-- Indexes
create index if not exists idx_kb_workspace on knowledge_bases(workspace_id);
create index if not exists idx_sources_kb on sources(kb_id);
create index if not exists idx_sources_status on sources(status);
create index if not exists idx_chunks_kb on chunks(kb_id);
create index if not exists idx_chunks_source on chunks(source_id);
create index if not exists idx_chunks_tsv on chunks using gin(tsv);
create index if not exists idx_chunks_embedding on chunks using hnsw (embedding extensions.vector_cosine_ops);
create index if not exists idx_jobs_kb on ingestion_jobs(kb_id);
create index if not exists idx_jobs_status on ingestion_jobs(status);
create index if not exists idx_errors_job on ingestion_errors(job_id);
create index if not exists idx_links_kb on discovered_links(kb_id);
create index if not exists idx_links_url on discovered_links(url);
create index if not exists idx_conversations_kb on conversations(kb_id);
create index if not exists idx_messages_conversation on messages(conversation_id);
create index if not exists idx_structured_tables_kb on structured_tables(kb_id);
create index if not exists idx_structured_tables_source on structured_tables(source_id);
create index if not exists idx_structured_records_table on structured_records(table_id);
create index if not exists idx_structured_records_tsv on structured_records using gin(tsv);

-- Row Level Security
alter table workspaces enable row level security;
alter table knowledge_bases enable row level security;
alter table sources enable row level security;
alter table chunks enable row level security;
alter table ingestion_jobs enable row level security;
alter table ingestion_errors enable row level security;
alter table discovered_links enable row level security;
alter table conversations enable row level security;
alter table messages enable row level security;
alter table structured_tables enable row level security;
alter table structured_records enable row level security;
alter table app_settings enable row level security;

-- Single-tenant policies: no sign-in in this build, app operates as anon/authenticated.
drop policy if exists "public_crud_workspaces" on workspaces;
create policy "public_crud_workspaces" on workspaces for all to anon, authenticated using (true) with check (true);

drop policy if exists "public_crud_knowledge_bases" on knowledge_bases;
create policy "public_crud_knowledge_bases" on knowledge_bases for all to anon, authenticated using (true) with check (true);

drop policy if exists "public_crud_sources" on sources;
create policy "public_crud_sources" on sources for all to anon, authenticated using (true) with check (true);

drop policy if exists "public_crud_chunks" on chunks;
create policy "public_crud_chunks" on chunks for all to anon, authenticated using (true) with check (true);

drop policy if exists "public_crud_ingestion_jobs" on ingestion_jobs;
create policy "public_crud_ingestion_jobs" on ingestion_jobs for all to anon, authenticated using (true) with check (true);

drop policy if exists "public_crud_ingestion_errors" on ingestion_errors;
create policy "public_crud_ingestion_errors" on ingestion_errors for all to anon, authenticated using (true) with check (true);

drop policy if exists "public_crud_discovered_links" on discovered_links;
create policy "public_crud_discovered_links" on discovered_links for all to anon, authenticated using (true) with check (true);

drop policy if exists "public_crud_conversations" on conversations;
create policy "public_crud_conversations" on conversations for all to anon, authenticated using (true) with check (true);

drop policy if exists "public_crud_messages" on messages;
create policy "public_crud_messages" on messages for all to anon, authenticated using (true) with check (true);

drop policy if exists "public_crud_structured_tables" on structured_tables;
create policy "public_crud_structured_tables" on structured_tables for all to anon, authenticated using (true) with check (true);

drop policy if exists "public_crud_structured_records" on structured_records;
create policy "public_crud_structured_records" on structured_records for all to anon, authenticated using (true) with check (true);

-- app_settings: no anon/authenticated policies at all; service_role (edge functions) bypasses RLS.

-- Grants
grant select, insert, update, delete on workspaces to anon, authenticated;
grant select, insert, update, delete on knowledge_bases to anon, authenticated;
grant select, insert, update, delete on sources to anon, authenticated;
grant select, insert, update, delete on chunks to anon, authenticated;
grant select, insert, update, delete on ingestion_jobs to anon, authenticated;
grant select, insert, update, delete on ingestion_errors to anon, authenticated;
grant select, insert, update, delete on discovered_links to anon, authenticated;
grant select, insert, update, delete on conversations to anon, authenticated;
grant select, insert, update, delete on messages to anon, authenticated;
grant select, insert, update, delete on structured_tables to anon, authenticated;
grant select, insert, update, delete on structured_records to anon, authenticated;
grant select, insert, update, delete on app_settings to service_role;

-- Structured row inserts need the sequence-free uuid default, no sequence grants required.