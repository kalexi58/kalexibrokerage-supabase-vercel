revoke all on function public.record_tax_obligation(text,date,date,date,text,numeric,text,uuid,uuid) from public,anon;
grant execute on function public.record_tax_obligation(text,date,date,date,text,numeric,text,uuid,uuid) to authenticated,service_role;
