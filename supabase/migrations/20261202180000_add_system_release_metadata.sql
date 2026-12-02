alter table public.system_maintenance
  add column if not exists app_version text not null default '1.0.0';

alter table public.system_maintenance
  add column if not exists app_release_notes text;

comment on column public.system_maintenance.app_version is
  'Super Admin managed display version for the Kalexi application release.';

comment on column public.system_maintenance.app_release_notes is
  'Release notes associated with the displayed application version.';
