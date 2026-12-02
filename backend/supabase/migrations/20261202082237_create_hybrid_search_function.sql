/*
# Hybrid retrieval function (semantic + keyword + RRF fusion)

1. New function
- `hybrid_search(...)`: runs semantic search (pgvector cosine distance) and keyword
  search (websearch_to_tsquery) independently, fuses the two ranked lists with
  Reciprocal Rank Fusion (k=60), and returns the top-N fused chunks with both
  branch ranks for transparency. Accepts NULL embedding (keyword-only) or
  NULL/empty text (semantic-only).

2. Security
- SECURITY INVOKER (default), so RLS on chunks still applies.
- EXECUTE granted to anon + authenticated; revoked from PUBLIC.
*/

create or replace function hybrid_search(
  p_kb_id uuid,
  p_query_text text,
  p_query_embedding extensions.vector(768),
  p_match_count int default 8,
  p_semantic_weight float default 1.0,
  p_keyword_weight float default 1.0,
  p_source_types text[] default null
)
returns table (
  id uuid,
  source_id uuid,
  content text,
  chunk_index int,
  source_type text,
  source_path text,
  source_url text,
  page_number int,
  row_number int,
  sheet_name text,
  section text,
  json_path text,
  metadata jsonb,
  score float,
  semantic_rank int,
  keyword_rank int
)
language plpgsql
stable
as $$
declare
  v_has_text boolean := p_query_text is not null and btrim(p_query_text) <> '';
  v_has_vec boolean := p_query_embedding is not null;
  k constant float := 60.0;
begin
  return query
  with semantic as (
    select
      c.id,
      row_number() over (order by c.embedding <=> p_query_embedding) as rnk
    from chunks c
    where c.kb_id = p_kb_id
      and c.embedding is not null
      and v_has_vec
      and (p_source_types is null or c.source_type = any(p_source_types))
    order by c.embedding <=> p_query_embedding
    limit greatest(p_match_count * 3, 24)
  ),
  keyword as (
    select
      c.id,
      row_number() over (order by ts_rank_cd(c.tsv, query) desc) as rnk
    from chunks c, websearch_to_tsquery('english', p_query_text) query
    where c.kb_id = p_kb_id
      and v_has_text
      and c.tsv @@ query
      and (p_source_types is null or c.source_type = any(p_source_types))
    order by ts_rank_cd(c.tsv, query) desc
    limit greatest(p_match_count * 3, 24)
  ),
  fused as (
    select
      coalesce(s.id, kw.id) as cid,
      s.rnk as sem_rank,
      kw.rnk as kw_rank,
      case
        when s.rnk is not null and kw.rnk is not null
          then p_semantic_weight / (k + s.rnk) + p_keyword_weight / (k + kw.rnk)
        when s.rnk is not null then p_semantic_weight / (k + s.rnk)
        else p_keyword_weight / (k + kw.rnk)
      end as rrf
    from semantic s
    full outer join keyword kw on s.id = kw.id
  )
  select
    c.id,
    c.source_id,
    c.content,
    c.chunk_index,
    c.source_type,
    c.source_path,
    c.source_url,
    c.page_number,
    c.row_number,
    c.sheet_name,
    c.section,
    c.json_path,
    c.metadata,
    f.rrf::float as score,
    f.sem_rank::int as semantic_rank,
    f.kw_rank::int as keyword_rank
  from fused f
  join chunks c on c.id = f.cid
  order by f.rrf desc
  limit p_match_count;
end;
$$;

revoke execute on function hybrid_search(uuid, text, extensions.vector(768), int, float, float, text[]) from public, anon;
grant execute on function hybrid_search(uuid, text, extensions.vector(768), int, float, float, text[]) to anon, authenticated;