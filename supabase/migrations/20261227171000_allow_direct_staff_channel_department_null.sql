alter table public.staff_channels
  drop constraint if exists staff_channels_check,
  add constraint staff_channels_check check (
    (channel_type = 'company' and department is null)
    or (channel_type = 'department' and department is not null)
    or (channel_type = 'direct' and department is null)
  );
