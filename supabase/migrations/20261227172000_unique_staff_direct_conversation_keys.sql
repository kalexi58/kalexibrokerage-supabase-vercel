drop index if exists public.staff_channels_direct_key_uidx;
alter table public.staff_channels
  add constraint staff_channels_direct_key_key unique (direct_key);
