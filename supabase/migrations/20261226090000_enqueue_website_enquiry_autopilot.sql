-- Queue website enquiries for the first Kalexi Autopilot workflow.
-- This only records an internal event. It does not message customers or spend money.

create table if not exists public.autopilot_runs (
  id uuid primary key default gen_random_uuid(),
  workflow_key text not null,
  trigger_source text not null default 'system',
  status text not null default 'queued',
  idempotency_key text unique,
  external_execution_id text,
  input_summary jsonb not null default '{}'::jsonb,
  output_summary jsonb not null default '{}'::jsonb,
  error_summary text,
  initiated_by uuid,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.autopilot_runs enable row level security;

create or replace function public.enqueue_website_enquiry_autopilot()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.autopilot_runs (
    workflow_key,
    trigger_source,
    status,
    idempotency_key,
    input_summary
  )
  values (
    'website_enquiry_intake',
    'database',
    'queued',
    'website_enquiry:' || new.id::text,
    jsonb_build_object(
      'enquiry_id', new.id,
      'event', new.event,
      'source', coalesce(new.source, new.source_page, 'website')
    )
  )
  on conflict (idempotency_key) do nothing;

  return new;
end;
$$;

revoke all on function public.enqueue_website_enquiry_autopilot() from public, anon, authenticated;

drop trigger if exists website_enquiry_autopilot_queue on public.website_enquiries;

create trigger website_enquiry_autopilot_queue
after insert on public.website_enquiries
for each row
execute function public.enqueue_website_enquiry_autopilot();
