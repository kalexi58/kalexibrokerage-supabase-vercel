-- Kalexi Autopilot control plane.
-- Safe defaults: automation is disabled and all spending caps are zero.

create table if not exists public.autopilot_settings (
  setting_key text primary key check (setting_key = 'global'),
  automation_enabled boolean not null default false,
  max_monthly_ai_spend_ugx numeric(14,2) not null default 0 check (max_monthly_ai_spend_ugx >= 0),
  max_daily_ad_spend_ugx numeric(14,2) not null default 0 check (max_daily_ad_spend_ugx >= 0),
  currency text not null default 'UGX' check (currency = 'UGX'),
  pause_reason text,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.autopilot_runs (
  id uuid primary key default gen_random_uuid(),
  workflow_key text not null,
  trigger_source text not null default 'system',
  status text not null default 'queued'
    check (status in ('queued','running','succeeded','failed','cancelled','skipped')),
  idempotency_key text unique,
  external_execution_id text,
  input_summary jsonb not null default '{}'::jsonb,
  output_summary jsonb not null default '{}'::jsonb,
  error_summary text,
  initiated_by uuid references auth.users(id) on delete set null,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists autopilot_runs_workflow_created_idx
  on public.autopilot_runs(workflow_key, created_at desc);
create index if not exists autopilot_runs_status_created_idx
  on public.autopilot_runs(status, created_at desc);

create table if not exists public.autopilot_approvals (
  id uuid primary key default gen_random_uuid(),
  action_type text not null,
  title text not null,
  description text,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending'
    check (status in ('pending','approved','rejected','cancelled','expired')),
  requested_by uuid references auth.users(id) on delete set null,
  decided_by uuid references auth.users(id) on delete set null,
  decision_note text,
  expires_at timestamptz,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists autopilot_approvals_status_created_idx
  on public.autopilot_approvals(status, created_at desc);

insert into public.autopilot_settings (setting_key)
values ('global')
on conflict (setting_key) do nothing;

alter table public.autopilot_settings enable row level security;
alter table public.autopilot_runs enable row level security;
alter table public.autopilot_approvals enable row level security;

grant select, update on public.autopilot_settings to authenticated;
grant select, insert, update on public.autopilot_runs to authenticated;
grant select, insert, update on public.autopilot_approvals to authenticated;
grant all on public.autopilot_settings, public.autopilot_runs, public.autopilot_approvals to service_role;

drop policy if exists autopilot_settings_view on public.autopilot_settings;
create policy autopilot_settings_view on public.autopilot_settings
  for select to authenticated
  using (public.has_permission(auth.uid(), 'autopilot.view'));

drop policy if exists autopilot_settings_configure on public.autopilot_settings;
create policy autopilot_settings_configure on public.autopilot_settings
  for update to authenticated
  using (public.has_permission(auth.uid(), 'autopilot.configure'))
  with check (public.has_permission(auth.uid(), 'autopilot.configure'));

drop policy if exists autopilot_runs_view on public.autopilot_runs;
create policy autopilot_runs_view on public.autopilot_runs
  for select to authenticated
  using (public.has_permission(auth.uid(), 'autopilot.view'));

drop policy if exists autopilot_runs_create on public.autopilot_runs;
create policy autopilot_runs_create on public.autopilot_runs
  for insert to authenticated
  with check (public.has_permission(auth.uid(), 'autopilot.configure'));

drop policy if exists autopilot_runs_update on public.autopilot_runs;
create policy autopilot_runs_update on public.autopilot_runs
  for update to authenticated
  using (public.has_permission(auth.uid(), 'autopilot.configure'))
  with check (public.has_permission(auth.uid(), 'autopilot.configure'));

drop policy if exists autopilot_approvals_view on public.autopilot_approvals;
create policy autopilot_approvals_view on public.autopilot_approvals
  for select to authenticated
  using (public.has_permission(auth.uid(), 'autopilot.view'));

drop policy if exists autopilot_approvals_request on public.autopilot_approvals;
create policy autopilot_approvals_request on public.autopilot_approvals
  for insert to authenticated
  with check (public.has_permission(auth.uid(), 'autopilot.configure'));

drop policy if exists autopilot_approvals_decide on public.autopilot_approvals;
create policy autopilot_approvals_decide on public.autopilot_approvals
  for update to authenticated
  using (status = 'pending' and public.has_permission(auth.uid(), 'autopilot.approve'))
  with check (public.has_permission(auth.uid(), 'autopilot.approve'));
