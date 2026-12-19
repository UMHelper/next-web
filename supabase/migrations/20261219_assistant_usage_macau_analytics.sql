-- Bucket assistant usage aggregates by Asia/Macau calendar days and expose product-level stats.

create or replace function public.assistant_usage_daily(target_days integer default 14)
returns table(
  day date,
  accepted bigint,
  completed bigint,
  provider_errors bigint,
  client_aborted bigint,
  execution_limit bigint,
  denied bigint,
  rejected bigint,
  input_tokens bigint,
  cached_input_tokens bigint,
  output_tokens bigint,
  reasoning_tokens bigint,
  model_ms bigint,
  steps bigint,
  tool_calls bigint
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
  days as (
    select generate_series(
      (select end_day from bounds) - ((select days from params) - 1),
      (select end_day from bounds),
      interval '1 day'
    )::date as day
  ),
  window_start as (
    select (
      ((select end_day from bounds) - ((select days from params) - 1))::timestamp
      at time zone 'Asia/Macau'
    ) as ts
  ),
  agg as (
    select
      (e.occurred_at at time zone 'Asia/Macau')::date as day,
      count(*) filter (where e.outcome = 'accepted')::bigint as accepted,
      count(*) filter (where e.outcome = 'completed')::bigint as completed,
      count(*) filter (where e.outcome = 'provider_error')::bigint as provider_errors,
      count(*) filter (where e.outcome = 'client_aborted')::bigint as client_aborted,
      count(*) filter (where e.outcome = 'execution_limit')::bigint as execution_limit,
      count(*) filter (where e.outcome = 'denied_quota')::bigint as denied,
      count(*) filter (where e.outcome = 'rejected')::bigint as rejected,
      sum(e.input_tokens)::bigint as input_tokens,
      sum(e.cached_input_tokens)::bigint as cached_input_tokens,
      sum(e.output_tokens)::bigint as output_tokens,
      sum(e.reasoning_tokens)::bigint as reasoning_tokens,
      sum(e.duration_ms)::bigint as model_ms,
      sum(e.steps)::bigint as steps,
      sum(e.tool_calls)::bigint as tool_calls
    from public.assistant_usage_events e
    where e.occurred_at >= (select ts from window_start)
    group by 1
  )
  select
    d.day,
    coalesce(a.accepted, 0),
    coalesce(a.completed, 0),
    coalesce(a.provider_errors, 0),
    coalesce(a.client_aborted, 0),
    coalesce(a.execution_limit, 0),
    coalesce(a.denied, 0),
    coalesce(a.rejected, 0),
    a.input_tokens,
    a.cached_input_tokens,
    a.output_tokens,
    a.reasoning_tokens,
    coalesce(a.model_ms, 0),
    coalesce(a.steps, 0),
    coalesce(a.tool_calls, 0)
  from days d
  left join agg a using (day)
  order by d.day;
$$;

create or replace function public.assistant_usage_product_stats(target_days integer default 14)
returns table(
  unique_users bigint,
  returning_users bigint,
  threads_total bigint,
  threads_multi_run bigint,
  client_aborted bigint,
  execution_limit bigint,
  duration_p50_ms integer,
  duration_p95_ms integer,
  input_tokens bigint,
  cached_input_tokens bigint,
  provider_errors_24h bigint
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
    select e.user_hash, e.thread_hash, e.outcome, e.duration_ms, e.input_tokens, e.cached_input_tokens
    from public.assistant_usage_events e
    where e.occurred_at >= (select ts from window_start)
  ),
  user_counts as (
    select user_hash, count(*)::bigint as runs
    from filtered
    where user_hash is not null
    group by 1
  ),
  thread_counts as (
    select thread_hash, count(*)::bigint as runs
    from filtered
    where thread_hash is not null
    group by 1
  ),
  durations as (
    select duration_ms
    from filtered
    where duration_ms is not null and outcome = 'completed'
  )
  select
    coalesce((select count(*) from user_counts), 0)::bigint,
    coalesce((select count(*) from user_counts where runs > 1), 0)::bigint,
    coalesce((select count(*) from thread_counts), 0)::bigint,
    coalesce((select count(*) from thread_counts where runs > 1), 0)::bigint,
    coalesce((select count(*) from filtered where outcome = 'client_aborted'), 0)::bigint,
    coalesce((select count(*) from filtered where outcome = 'execution_limit'), 0)::bigint,
    (select percentile_cont(0.5) within group (order by duration_ms)::integer from durations),
    (select percentile_cont(0.95) within group (order by duration_ms)::integer from durations),
    (select coalesce(sum(input_tokens), 0) from filtered where outcome = 'completed')::bigint,
    (select coalesce(sum(cached_input_tokens), 0) from filtered where outcome = 'completed')::bigint,
    (
      select count(*)::bigint
      from public.assistant_usage_events e
      where e.outcome = 'provider_error'
        and e.occurred_at >= clock_timestamp() - interval '24 hours'
    );
$$;

create or replace function public.assistant_usage_hourly(target_hours integer default 48)
returns table(
  bucket timestamptz,
  completed bigint,
  provider_errors bigint,
  denied bigint,
  client_aborted bigint
)
language sql
security invoker
set search_path = public
as $$
  with params as (
    select least(greatest(coalesce(target_hours, 48), 1), 168)::integer as hours
  ),
  window_start as (
    select clock_timestamp() - make_interval(hours => (select hours from params)) as ts
  ),
  buckets as (
    select generate_series(
      date_trunc(
        'hour',
        (select ts from window_start) at time zone 'Asia/Macau'
      ),
      date_trunc('hour', clock_timestamp() at time zone 'Asia/Macau'),
      interval '1 hour'
    ) as hour_local
  ),
  agg as (
    select
      date_trunc('hour', e.occurred_at at time zone 'Asia/Macau') as hour_local,
      count(*) filter (where e.outcome = 'completed')::bigint as completed,
      count(*) filter (where e.outcome = 'provider_error')::bigint as provider_errors,
      count(*) filter (where e.outcome = 'denied_quota')::bigint as denied,
      count(*) filter (where e.outcome = 'client_aborted')::bigint as client_aborted
    from public.assistant_usage_events e
    where e.occurred_at >= (select ts from window_start)
    group by 1
  )
  select
    (b.hour_local at time zone 'Asia/Macau') as bucket,
    coalesce(a.completed, 0),
    coalesce(a.provider_errors, 0),
    coalesce(a.denied, 0),
    coalesce(a.client_aborted, 0)
  from buckets b
  left join agg a using (hour_local)
  order by b.hour_local;
$$;

revoke all on function public.assistant_usage_product_stats(integer) from public, anon, authenticated;
revoke all on function public.assistant_usage_hourly(integer) from public, anon, authenticated;

grant execute on function public.assistant_usage_product_stats(integer) to service_role;
grant execute on function public.assistant_usage_hourly(integer) to service_role;

notify pgrst, 'reload schema';