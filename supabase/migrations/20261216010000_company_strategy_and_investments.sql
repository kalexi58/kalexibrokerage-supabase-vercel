-- Company strategy profile and investment register for Kalexi System.
-- Strategy editing follows Objectives permissions; investments use Finance permissions.
create table if not exists public.company_strategy_profile (
  singleton boolean primary key default true check (singleton),
  company_name text not null default 'Kalexi Brokerage Ltd',
  vision text not null default '',
  mission text not null default '',
  core_values jsonb not null default '[]'::jsonb check (jsonb_typeof(core_values) = 'array'),
  strategic_pillars jsonb not null default '[]'::jsonb check (jsonb_typeof(strategic_pillars) = 'array'),
  long_term_direction text not null default '',
  effective_from date,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.company_strategy_profile (singleton)
values (true)
on conflict (singleton) do nothing;

create table if not exists public.company_investments (
  id uuid primary key default gen_random_uuid(),
  investment_ref text not null unique default ('INV-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))),
  title text not null check (char_length(btrim(title)) between 3 and 180),
  investment_type text not null check (investment_type in (
    'property', 'equipment', 'technology', 'agriculture', 'business', 'financial',
    'research_development', 'strategic_partnership', 'other'
  )),
  description text,
  strategic_objective text,
  counterparty text,
  location text,
  currency text not null default 'UGX' check (currency ~ '^[A-Z]{3}$'),
  proposed_amount numeric(16,2) not null default 0 check (proposed_amount >= 0),
  approved_amount numeric(16,2) not null default 0 check (approved_amount >= 0),
  amount_invested numeric(16,2) not null default 0 check (amount_invested >= 0),
  realized_return numeric(16,2) not null default 0,
  expected_return numeric(16,2),
  expected_return_date date,
  proposed_on date not null default current_date,
  approved_on date,
  invested_on date,
  review_date date,
  status text not null default 'proposed' check (status in (
    'proposed', 'under_review', 'approved', 'active', 'paused',
    'completed', 'rejected', 'written_off'
  )),
  risk_level text not null default 'medium' check (risk_level in ('low', 'medium', 'high', 'critical')),
  owner_id uuid references auth.users(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (approved_amount <= proposed_amount or proposed_amount = 0),
  check (amount_invested <= approved_amount or approved_amount = 0)
);

create index if not exists company_investments_status_idx
  on public.company_investments (status, proposed_on desc)
  where archived_at is null;
create index if not exists company_investments_owner_idx
  on public.company_investments (owner_id)
  where archived_at is null;

alter table public.company_strategy_profile enable row level security;
alter table public.company_investments enable row level security;

drop policy if exists company_strategy_profile_select on public.company_strategy_profile;
create policy company_strategy_profile_select
on public.company_strategy_profile for select to authenticated
using (public.has_permission(auth.uid(), 'objectives.view'));

drop policy if exists company_strategy_profile_insert on public.company_strategy_profile;
create policy company_strategy_profile_insert
on public.company_strategy_profile for insert to authenticated
with check (
  public.has_permission(auth.uid(), 'objectives.edit')
  and (updated_by is null or updated_by = auth.uid())
);

drop policy if exists company_strategy_profile_update on public.company_strategy_profile;
create policy company_strategy_profile_update
on public.company_strategy_profile for update to authenticated
using (public.has_permission(auth.uid(), 'objectives.edit'))
with check (
  public.has_permission(auth.uid(), 'objectives.edit')
  and (updated_by is null or updated_by = auth.uid())
);

drop policy if exists company_investments_select on public.company_investments;
create policy company_investments_select
on public.company_investments for select to authenticated
using (public.has_permission(auth.uid(), 'finance.view'));

drop policy if exists company_investments_insert on public.company_investments;
create policy company_investments_insert
on public.company_investments for insert to authenticated
with check (
  public.has_permission(auth.uid(), 'finance.create')
  and (created_by is null or created_by = auth.uid())
  and (updated_by is null or updated_by = auth.uid())
);

drop policy if exists company_investments_update on public.company_investments;
create policy company_investments_update
on public.company_investments for update to authenticated
using (public.has_permission(auth.uid(), 'finance.edit'))
with check (
  public.has_permission(auth.uid(), 'finance.edit')
  and (updated_by is null or updated_by = auth.uid())
);

drop policy if exists company_investments_archive on public.company_investments;
create policy company_investments_archive
on public.company_investments for delete to authenticated
using (public.has_permission(auth.uid(), 'finance.configure'));

grant select, insert, update on public.company_strategy_profile to authenticated;
grant select, insert, update, delete on public.company_investments to authenticated;

comment on table public.company_strategy_profile is
  'Singleton corporate profile holding the editable vision, mission, values and strategic pillars.';
comment on table public.company_investments is
  'Official register of proposed, approved, active and completed company investments. This register does not itself post accounting entries.';
