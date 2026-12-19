-- Content-free product telemetry on assistant runs and learning aggregates for the admin dashboard.

alter table public.assistant_usage_events
  add column if not exists tool_names text[],
  add column if not exists tool_outcomes jsonb,
  add column if not exists first_activity_ms integer,
  add column if not exists first_text_ms integer,
  add column if not exists had_text boolean;

create or replace function public.assistant_usage_learning_stats(target_days integer default 14)
returns table(
  first_text_p50_ms integer,
  first_text_p95_ms integer,
  first_activity_p50_ms integer,
  first_activity_p95_ms integer,
  completed_no_text bigint,
  replay_runs bigint,
  continuation_runs bigint,
  tool_run_counts jsonb,
  outcome_totals jsonb
)
language sql
security invoker
set search_path = public
as $$
  with params as (
    select least(greatest(coalesce(target_days, 14), 1), 90)::integer as days
  ),
  bounds as (
    select (clock_timestamp() at time zone 'Asia/Macau')::date as end_day
  ),
  window_start as (
    select (
      ((select end_day from bounds) - ((select days from params) - 1))::timestamp
      at time zone 'Asia/Macau'
    ) as ts
  ),
  filtered as (
    select e.*
    from public.assistant_usage_events e
    where e.occurred_at >= (select ts from window_start)
  ),
  completed as (
    select * from filtered where outcome = 'completed'
  ),
  first_text as (
    select first_text_ms from completed where first_text_ms is not null
  ),
  first_activity as (
    select first_activity_ms from completed where first_activity_ms is not null
  ),
  tool_names as (
    select unnest(tool_names) as tool_name
    from filtered
    where tool_names is not null and array_length(tool_names, 1) > 0
  ),
  tool_counts as (
    select coalesce(
      jsonb_object_agg(tool_name, runs) filter (where tool_name is not null),
      '{}'::jsonb
    ) as payload
    from (
      select tool_name, count(*)::bigint as runs
      from tool_names
      group by 1
    ) t
  ),
  outcome_rows as (
    select key as outcome_class, sum(value::bigint) as total
    from filtered f,
      lateral jsonb_each(f.tool_outcomes) AS tool(tool_name, outcomes),
      lateral jsonb_each_text(outcomes) AS entry(key, value)
    where f.tool_outcomes is not null
    group by 1
  ),
  outcome_totals as (
    select coalesce(
      jsonb_object_agg(outcome_class, total) filter (where outcome_class is not null),
      '{}'::jsonb
    ) as payload
    from outcome_rows
  )
  select
    (select percentile_cont(0.5) within group (order by first_text_ms)::integer from first_text),
    (select percentile_cont(0.95) within group (order by first_text_ms)::integer from first_text),
    (select percentile_cont(0.5) within group (order by first_activity_ms)::integer from first_activity),
    (select percentile_cont(0.95) within group (order by first_activity_ms)::integer from first_activity),
    (select count(*) from completed where coalesce(had_text, false) = false),
    (select count(*) from filtered where charged = false and is_continuation = false and outcome = 'completed'),
    (select count(*) from filtered where charged = false and is_continuation = true),
    (select payload from tool_counts),
    (select payload from outcome_totals);
$$;

revoke all on function public.assistant_usage_learning_stats(integer) from public, anon, authenticated;
grant execute on function public.assistant_usage_learning_stats(integer) to service_role;

notify pgrst, 'reload schema';