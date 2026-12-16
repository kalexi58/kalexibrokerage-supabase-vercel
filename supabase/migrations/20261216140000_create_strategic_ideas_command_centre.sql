-- Strategic Command Centre: capture ideas, classify planning horizons and convert approved ideas into objectives.
create table if not exists public.strategic_ideas (
  id uuid primary key default gen_random_uuid(),
  idea_ref text not null unique default ('KBL-IDEA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))),
  title text not null check (char_length(btrim(title)) between 3 and 180),
  description text,
  category text not null default 'other' check (category in ('government_to_government','institutional_brokerage','market_expansion','strategic_partnerships','operations','technology','compliance','capital','other')),
  planning_horizon text not null default '1_year' check (planning_horizon in ('1_year','3_year','5_year','10_year','ongoing')),
  priority text not null default 'medium' check (priority in ('low','medium','high','critical')),
  status text not null default 'captured' check (status in ('captured','evaluating','approved','converted_to_objective','in_progress','completed','deferred','rejected')),
  expected_impact text,
  estimated_cost numeric(18,2) check (estimated_cost is null or estimated_cost >= 0),
  currency text not null default 'UGX' check (currency ~ '^[A-Z]{3}$'),
  target_date date,
  owner_id uuid references auth.users(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  decision_notes text,
  linked_objective_id uuid references public.objectives(id) on delete set null,
  tags text[] not null default '{}',
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists strategic_ideas_horizon_status_idx on public.strategic_ideas (planning_horizon, status) where archived_at is null;
create index if not exists strategic_ideas_created_at_idx on public.strategic_ideas (created_at desc) where archived_at is null;
create index if not exists strategic_ideas_owner_idx on public.strategic_ideas (owner_id) where archived_at is null;
alter table public.strategic_ideas enable row level security;
drop policy if exists strategic_ideas_select on public.strategic_ideas;
create policy strategic_ideas_select on public.strategic_ideas for select to authenticated using (has_permission(auth.uid(), 'objectives.view'));
drop policy if exists strategic_ideas_insert on public.strategic_ideas;
create policy strategic_ideas_insert on public.strategic_ideas for insert to authenticated with check (has_permission(auth.uid(), 'objectives.create') and (created_by is null or created_by = auth.uid()));
drop policy if exists strategic_ideas_update on public.strategic_ideas;
create policy strategic_ideas_update on public.strategic_ideas for update to authenticated using (has_permission(auth.uid(), 'objectives.edit') or created_by = auth.uid()) with check ((has_permission(auth.uid(), 'objectives.edit') or created_by = auth.uid()) and (created_by is null or created_by = auth.uid()));
drop policy if exists strategic_ideas_delete on public.strategic_ideas;
create policy strategic_ideas_delete on public.strategic_ideas for delete to authenticated using (has_role(auth.uid(), 'super_admin'::app_role));
drop trigger if exists set_strategic_ideas_updated_at on public.strategic_ideas;
create trigger set_strategic_ideas_updated_at before update on public.strategic_ideas for each row execute function public.touch_updated_at();
insert into public.strategic_ideas (title, description, category, planning_horizon, priority, status, expected_impact, currency)
select
  'Build government-to-government transaction facilitation capability',
  'Long-term ambition to develop the credibility, institutional relationships, compliance framework and cross-border execution capacity required to facilitate major transactions between governments and public institutions. Treat this as a strategic direction, not a current operating capability.',
  'government_to_government', '10_year', 'critical', 'captured',
  'Position Kalexi to facilitate complex institutional and cross-border transactions when the company has the legal, financial, operational and relationship capacity to do so.',
  'UGX'
where not exists (select 1 from public.strategic_ideas where title = 'Build government-to-government transaction facilitation capability');
