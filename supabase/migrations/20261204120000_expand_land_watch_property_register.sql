-- Extend Land Watch records with practical land-title, survey and boundary context.
alter table public.land_watch_sites
  add column if not exists title_reference text,
  add column if not exists tenure_type text,
  add column if not exists block_number text,
  add column if not exists plot_number text,
  add column if not exists survey_plan_reference text,
  add column if not exists access_notes text,
  add column if not exists boundary_markers jsonb not null default '[]'::jsonb,
  add column if not exists risk_indicators jsonb not null default '[]'::jsonb;
