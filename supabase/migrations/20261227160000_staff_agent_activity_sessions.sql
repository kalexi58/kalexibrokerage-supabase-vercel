-- Track authenticated staff and agent workspace sessions.
create table if not exists public.user_activity_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  started_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  ended_at timestamptz,
  online_seconds integer not null default 0 check (online_seconds >= 0),
  active_seconds integer not null default 0 check (active_seconds >= 0),
  created_at timestamptz not null default now()
);

create index if not exists user_activity_sessions_user_started_idx
  on public.user_activity_sessions(user_id, started_at desc);
create index if not exists user_activity_sessions_started_idx
  on public.user_activity_sessions(started_at desc);

alter table public.user_activity_sessions enable row level security;
revoke all on public.user_activity_sessions from anon, authenticated;
grant select on public.user_activity_sessions to authenticated;

drop policy if exists "Users and oversight can view activity sessions" on public.user_activity_sessions;
create policy "Users and oversight can view activity sessions"
on public.user_activity_sessions for select to authenticated
using (
  user_id = auth.uid()
  or public.has_role(auth.uid(),'super_admin')
  or public.has_role(auth.uid(),'management')
  or public.has_role(auth.uid(),'auditor')
  or public.has_permission(auth.uid(),'admin.users')
);

create or replace function public.start_activity_session()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_session_id uuid;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  update public.user_activity_sessions
  set ended_at = last_seen_at
  where user_id = v_user_id and ended_at is null;
  insert into public.user_activity_sessions(user_id, started_at, last_seen_at)
  values (v_user_id, now(), now())
  returning id into v_session_id;
  return v_session_id;
end;
$$;

create or replace function public.heartbeat_activity_session(
  p_session_id uuid,
  p_is_visible boolean default true,
  p_is_active boolean default true
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  update public.user_activity_sessions
  set
    online_seconds = online_seconds + case when p_is_visible then least(90, greatest(0, floor(extract(epoch from (v_now - last_seen_at)))::integer)) else 0 end,
    active_seconds = active_seconds + case when p_is_visible and p_is_active then least(90, greatest(0, floor(extract(epoch from (v_now - last_seen_at)))::integer)) else 0 end,
    last_seen_at = v_now
  where id = p_session_id and user_id = auth.uid() and ended_at is null;
end;
$$;

create or replace function public.end_activity_session(
  p_session_id uuid,
  p_is_visible boolean default true,
  p_is_active boolean default true
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  update public.user_activity_sessions
  set
    online_seconds = online_seconds + case when p_is_visible then least(90, greatest(0, floor(extract(epoch from (v_now - last_seen_at)))::integer)) else 0 end,
    active_seconds = active_seconds + case when p_is_visible and p_is_active then least(90, greatest(0, floor(extract(epoch from (v_now - last_seen_at)))::integer)) else 0 end,
    last_seen_at = v_now,
    ended_at = v_now
  where id = p_session_id and user_id = auth.uid() and ended_at is null;
end;
$$;

revoke all on function public.start_activity_session() from public, anon;
revoke all on function public.heartbeat_activity_session(uuid, boolean, boolean) from public, anon;
revoke all on function public.end_activity_session(uuid, boolean, boolean) from public, anon;
grant execute on function public.start_activity_session() to authenticated;
grant execute on function public.heartbeat_activity_session(uuid, boolean, boolean) to authenticated;
grant execute on function public.end_activity_session(uuid, boolean, boolean) to authenticated;
