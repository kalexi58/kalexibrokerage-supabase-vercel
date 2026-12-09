-- Preserve agent ID-photo versions without exposing identity files to client-side roles.
create table if not exists public.agent_photo_history (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.agents(id) on delete cascade,
  previous_photo_path text not null,
  replacement_photo_path text not null,
  changed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists agent_photo_history_agent_created_idx
  on public.agent_photo_history(agent_id, created_at desc);
alter table public.agent_photo_history enable row level security;
revoke all on public.agent_photo_history from anon, authenticated;
grant all on public.agent_photo_history to service_role;
