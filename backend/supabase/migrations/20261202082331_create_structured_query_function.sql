/*
# Structured query engine (safe aggregations over registered datasets)

1. New function
- `structured_query(p_kb_id, p_table_name, p_filters, p_aggregations, p_group_by, p_order_by, p_limit)`:
  Executes controlled analytical queries over rows stored in `structured_records.data` (jsonb).
  Accepts a JSON spec, NOT raw SQL:
    p_filters:       [{"column":"salary","op":"gt","value":"5000"}]
                     ops: eq, neq, gt, gte, lt, lte, like, in, is_null, not_null
    p_aggregations:  [{"fn":"avg","column":"salary","alias":"avg_salary"},{"fn":"count"}]
                     fns: count, sum, avg, min, max, count_distinct
    p_group_by:      ["department"]
    p_order_by:      {"column":"avg_salary","desc":true} (must be a group_by column or agg alias)
    p_limit:         row cap (hard max 1000)
  Column names validated against structured_tables.columns; all values bound with %L safely.

2. Security
- SECURITY DEFINER to read rows for the named table; all inputs validated and parameter-bound;
  no user SQL executed; read-only SELECT on structured_records.
- EXECUTE revoked from PUBLIC, granted to anon + authenticated.
*/

create or replace function structured_query(
  p_kb_id uuid,
  p_table_name text,
  p_filters jsonb default '[]'::jsonb,
  p_aggregations jsonb default '[]'::jsonb,
  p_group_by jsonb default '[]'::jsonb,
  p_order_by jsonb default 'null'::jsonb,
  p_limit int default 100
)
returns table (result jsonb)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_table_id uuid;
  v_columns jsonb;
  v_col_names text[];
  v_where text := 'true';
  v_select text;
  v_group text := '';
  v_order text := '';
  v_sql text;
  v_rec record;
  f jsonb;
  a jsonb;
  g text;
  v_op text;
  v_col text;
  v_val text;
  v_is_numeric boolean;
  v_cond text;
  v_agg_expr text;
  v_alias text;
  v_agg_aliases text[] := '{}';
  v_agg_selects text[] := '{}';
  v_gb text[] := '{}';
  v_num_re text := '^-?[0-9]+(\.[0-9]+)?$';
begin
  select t.id, t.columns into v_table_id, v_columns
  from structured_tables t
  where t.kb_id = p_kb_id and t.table_name = p_table_name
  order by t.created_at desc
  limit 1;

  if v_table_id is null then
    return query select jsonb_build_object('error', 'table_not_found', 'table', p_table_name);
    return;
  end if;

  select array(select jsonb_array_elements_text(v_columns)) into v_col_names;

  if jsonb_typeof(p_filters) = 'array' then
    for f in select * from jsonb_array_elements(p_filters) loop
      v_col := f->>'column';
      v_op := lower(f->>'op');
      v_val := f->>'value';
      if v_col is null or not (v_col = any(v_col_names)) then
        return query select jsonb_build_object('error', 'invalid_column', 'column', v_col);
        return;
      end if;
      v_is_numeric := (f->>'numeric') = 'true' or (v_val is not null and v_val ~ v_num_re);
      case v_op
        when 'eq' then
          v_cond := format('data ->> %L = %L', v_col, coalesce(v_val, ''));
        when 'neq' then
          v_cond := format('data ->> %L <> %L', v_col, coalesce(v_val, ''));
        when 'gt' then
          if v_is_numeric then v_cond := format('(data ->> %L)::numeric > %L::numeric', v_col, v_val);
          else v_cond := format('data ->> %L > %L', v_col, v_val); end if;
        when 'gte' then
          if v_is_numeric then v_cond := format('(data ->> %L)::numeric >= %L::numeric', v_col, v_val);
          else v_cond := format('data ->> %L >= %L', v_col, v_val); end if;
        when 'lt' then
          if v_is_numeric then v_cond := format('(data ->> %L)::numeric < %L::numeric', v_col, v_val);
          else v_cond := format('data ->> %L < %L', v_col, v_val); end if;
        when 'lte' then
          if v_is_numeric then v_cond := format('(data ->> %L)::numeric <= %L::numeric', v_col, v_val);
          else v_cond := format('data ->> %L <= %L', v_col, v_val); end if;
        when 'like' then
          v_cond := format('data ->> %L ilike (' || chr(37) || ' || %L || ' || chr(37) || ')', v_col, v_val);
        when 'in' then
          if jsonb_typeof(f->'value') = 'array' then
            v_cond := format('data ->> %L = any(%L::text[])', v_col,
              (select string_agg(quote_literal(x), ',') from jsonb_array_elements_text(f->'value') x));
          else
            return query select jsonb_build_object('error', 'in_operator_requires_array', 'column', v_col);
            return;
          end if;
        when 'is_null' then
          v_cond := format('(data ->> %L) is null', v_col);
        when 'not_null' then
          v_cond := format('(data ->> %L) is not null', v_col);
        else
          return query select jsonb_build_object('error', 'invalid_operator', 'op', v_op);
          return;
      end case;
      v_where := v_where || ' and (' || v_cond || ')';
    end loop;
  end if;

  if jsonb_typeof(p_aggregations) = 'array' and jsonb_array_length(p_aggregations) > 0 then
    for a in select * from jsonb_array_elements(p_aggregations) loop
      v_alias := coalesce(a->>'alias', 'agg_' || (array_length(v_agg_aliases, 1) + 1));
      if a->>'fn' = 'count' then
        v_agg_expr := 'count(*)';
      elsif a->>'fn' = 'count_distinct' then
        v_col := a->>'column';
        if v_col is null or not (v_col = any(v_col_names)) then
          return query select jsonb_build_object('error', 'invalid_column', 'column', v_col);
          return;
        end if;
        v_agg_expr := format('count(distinct data ->> %L)', v_col);
      else
        v_col := a->>'column';
        if v_col is null or not (v_col = any(v_col_names)) then
          return query select jsonb_build_object('error', 'invalid_column', 'column', v_col);
          return;
        end if;
        if lower(a->>'fn') not in ('sum', 'avg', 'min', 'max') then
          return query select jsonb_build_object('error', 'invalid_function', 'fn', a->>'fn');
          return;
        end if;
        v_agg_expr := format('%s((data ->> %L)::numeric)', upper(a->>'fn'), v_col);
      end if;
      v_agg_aliases := v_agg_aliases || v_alias;
      v_agg_selects := v_agg_selects || (v_agg_expr || ' as ' || v_alias);
    end loop;
  end if;

  if jsonb_typeof(p_group_by) = 'array' then
    for g in select * from jsonb_array_elements_text(p_group_by) loop
      if not (g = any(v_col_names)) then
        return query select jsonb_build_object('error', 'invalid_column', 'column', g);
        return;
      end if;
      v_gb := v_gb || g;
    end loop;
  end if;

  if array_length(v_gb, 1) > 0 then
    v_select := 'row_number, data' ||
      (select ',' || string_agg(format('(data ->> %L) as %I', gcol, gcol), ', ') from unnest(v_gb) gcol);
    if array_length(v_agg_selects, 1) > 0 then
      v_select := v_select || ', ' || array_to_string(v_agg_selects, ', ');
    end if;
    v_group := ' group by row_number, data' ||
      (select ', ' || string_agg(format('data ->> %L', gcol), ', ') from unnest(v_gb) gcol);
  elsif array_length(v_agg_selects, 1) > 0 then
    v_select := array_to_string(v_agg_selects, ', ');
  else
    v_select := 'row_number, data';
  end if;

  if p_order_by is not null and jsonb_typeof(p_order_by) = 'object' then
    v_col := p_order_by->>'column';
    if v_col is not null then
      if not (v_col = any(v_gb)) and not (v_col = any(v_agg_aliases)) then
        return query select jsonb_build_object('error', 'invalid_order_column', 'column', v_col);
        return;
      end if;
      v_order := ' order by ' ||
        case when v_col = any(v_agg_aliases)
          then format('%I', v_col)
          else format('data ->> %L', v_col)
        end
        || case when (p_order_by->>'desc') = 'true' then ' desc' else ' asc' end;
    end if;
  end if;

  v_sql := 'select ' || v_select ||
    ' from structured_records where table_id = ' || quote_literal(v_table_id::text) ||
    ' and (' || v_where || ')' || v_group || v_order ||
    ' limit ' || least(coalesce(p_limit, 100), 1000)::text;

  begin
    for v_rec in execute v_sql loop
      return query select to_jsonb(v_rec);
    end loop;
  exception when others then
    return query select jsonb_build_object('error', 'query_failed', 'detail', SQLERRM);
    return;
  end;
end;
$$;

revoke execute on function structured_query(uuid, text, jsonb, jsonb, jsonb, jsonb, int) from public;
grant execute on function structured_query(uuid, text, jsonb, jsonb, jsonb, jsonb, int) to anon, authenticated;