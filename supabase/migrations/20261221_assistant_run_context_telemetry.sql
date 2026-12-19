-- Bounded run context for product telemetry (no prompt text).

alter table public.assistant_usage_events
  add column if not exists page_kind text,
  add column if not exists entry_point text,
  add column if not exists starter_id text;

notify pgrst, 'reload schema';