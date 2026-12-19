create table if not exists public.assistant_reports (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  reporter_id text not null,
  user_hash text not null,
  thread_hash text not null,
  reason text not null check (reason in ('wrong_info', 'harmful', 'broken', 'other')),
  note text,
  transcript jsonb,
  page_path text,
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  admin_note text,
  resolved_by text,
  resolved_at timestamptz
);

alter table public.assistant_reports enable row level security;

revoke all on public.assistant_reports from public, anon, authenticated;
grant select, insert, update on public.assistant_reports to service_role;

create or replace function public.prune_assistant_reports()
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  deleted integer;
begin
  delete from public.assistant_reports
    where created_at < clock_timestamp() - interval '90 days';
  get diagnostics deleted = row_count;
  return deleted;
end;
$$;

revoke all on function public.prune_assistant_reports() from public, anon, authenticated;
grant execute on function public.prune_assistant_reports() to service_role;

notify pgrst, 'reload schema';