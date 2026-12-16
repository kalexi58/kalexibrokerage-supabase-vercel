-- Add practical short-term horizons alongside multi-year strategic planning.
alter table public.strategic_ideas drop constraint if exists strategic_ideas_planning_horizon_check;
alter table public.strategic_ideas add constraint strategic_ideas_planning_horizon_check
  check (planning_horizon in ('1_month','3_months','1_year','3_year','5_year','10_year','ongoing'));
