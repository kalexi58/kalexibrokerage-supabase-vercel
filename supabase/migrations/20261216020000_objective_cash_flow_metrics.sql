-- Add cash movement metrics sourced exclusively from posted double-entry journals.
create or replace function public.objective_metric_value(_metric text,_start_date date,_target_date date,_currency text)
returns numeric language plpgsql stable security definer set search_path=public,pg_temp as $$
declare v_value numeric;
begin
  if _metric='clients_created' then
    select count(*)::numeric into v_value from public.clients c where c.archived_at is null and (_start_date is null or c.created_at::date>=_start_date) and (_target_date is null or c.created_at::date<=_target_date);
  elsif _metric='properties_approved' then
    select count(distinct r.property_id)::numeric into v_value from public.property_reviews r join public.properties p on p.id=r.property_id where r.decision='verified' and p.archived_at is null and (_start_date is null or r.reviewed_at::date>=_start_date) and (_target_date is null or r.reviewed_at::date<=_target_date);
  elsif _metric='deals_completed' then
    select count(*)::numeric into v_value from public.deals d where d.stage='closed' and d.archived_at is null and (_start_date is null or coalesce(d.closed_at,d.updated_at)::date>=_start_date) and (_target_date is null or coalesce(d.closed_at,d.updated_at)::date<=_target_date);
  elsif _metric='cleared_brokerage_fees' then
    select coalesce(sum(t.amount),0)::numeric into v_value from public.transactions t where t.purpose='KALEXI_BROKERAGE_FEE_RECEIPT' and t.status='cleared' and t.archived_at is null and t.currency=_currency and (_start_date is null or t.occurred_on::date>=_start_date) and (_target_date is null or t.occurred_on::date<=_target_date);
  elsif _metric='opportunities_created' then
    select count(*)::numeric into v_value from public.opportunities o where o.archived_at is null and (_start_date is null or o.created_at::date>=_start_date) and (_target_date is null or o.created_at::date<=_target_date);
  elsif _metric='verifications_completed' then
    select count(*)::numeric into v_value from public.verifications v where v.status in ('verified','cleared') and v.archived_at is null and (_start_date is null or coalesce(v.decided_at,v.updated_at)::date>=_start_date) and (_target_date is null or coalesce(v.decided_at,v.updated_at)::date<=_target_date);
  elsif _metric in ('cash_inflows','cash_outflows','net_cash_flow') then
    select case
      when _metric='cash_inflows' then coalesce(sum(l.base_debit),0)
      when _metric='cash_outflows' then coalesce(sum(l.base_credit),0)
      else coalesce(sum(l.base_debit-l.base_credit),0)
    end into v_value
    from public.finance_journal_lines l
    join public.finance_journal_entries e on e.id=l.journal_id and e.status='posted'
    join public.finance_accounts a on a.id=l.account_id and a.is_cash_account=true and a.account_type='asset'
    where e.base_currency=_currency
      and (_start_date is null or e.entry_date>=_start_date)
      and (_target_date is null or e.entry_date<=_target_date);
  else
    raise exception 'Unsupported objective metric.';
  end if;
  return coalesce(v_value,0);
end;
$$;

create or replace function public.refresh_company_objective_progress()
returns integer language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_objective record; v_key_result jsonb; v_updated_key_result jsonb; v_updated_key_results jsonb;
  v_metric text; v_target numeric; v_current numeric; v_total_percent numeric;
  v_result_count integer; v_progress integer; v_updated_id uuid; v_updated_count integer:=0;
begin
  for v_objective in
    select id,key_results,start_date,target_date,currency,progress from public.objectives
    where archived_at is null and status in ('planned','in_progress') and jsonb_typeof(key_results)='array'
  loop
    v_updated_key_results:='[]'::jsonb; v_total_percent:=0; v_result_count:=0;
    for v_key_result in select item.value from jsonb_array_elements(v_objective.key_results) as item(value)
    loop
      v_metric:=v_key_result->>'metric';
      if v_metric is null or v_metric not in ('clients_created','properties_approved','deals_completed','cleared_brokerage_fees','opportunities_created','verifications_completed','cash_inflows','cash_outflows','net_cash_flow')
        or jsonb_typeof(v_key_result->'target') is distinct from 'number' then
        v_updated_key_results:=v_updated_key_results||jsonb_build_array(v_key_result); continue;
      end if;
      v_target:=(v_key_result->>'target')::numeric;
      if v_target<=0 then v_updated_key_results:=v_updated_key_results||jsonb_build_array(v_key_result); continue; end if;
      v_current:=public.objective_metric_value(v_metric,v_objective.start_date,v_objective.target_date,v_objective.currency);
      v_updated_key_result:=jsonb_set(v_key_result,'{current}',to_jsonb(v_current),true);
      v_updated_key_results:=v_updated_key_results||jsonb_build_array(v_updated_key_result);
      v_total_percent:=v_total_percent+least(100,(v_current/v_target)*100); v_result_count:=v_result_count+1;
    end loop;
    if v_result_count=0 then continue; end if;
    v_progress:=round(v_total_percent/v_result_count)::integer;
    update public.objectives set progress=v_progress,key_results=v_updated_key_results,updated_at=now()
      where id=v_objective.id and (progress is distinct from v_progress or key_results is distinct from v_updated_key_results)
      returning id into v_updated_id;
    if found then
      insert into public.objective_progress(objective_id,progress,note,status)
      values(v_updated_id,v_progress,'Automatically recalculated from live company and posted finance records.','automatic');
      v_updated_count:=v_updated_count+1;
    end if;
  end loop;
  return v_updated_count;
end;
$$;

drop trigger if exists refresh_objectives_after_finance_journal_change on public.finance_journal_entries;
create trigger refresh_objectives_after_finance_journal_change
after insert or update or delete on public.finance_journal_entries
for each statement execute function public.refresh_company_objectives_after_data_change();

drop trigger if exists refresh_objectives_after_finance_journal_lines_change on public.finance_journal_lines;
create trigger refresh_objectives_after_finance_journal_lines_change
after insert or update or delete on public.finance_journal_lines
for each statement execute function public.refresh_company_objectives_after_data_change();

select public.refresh_company_objective_progress();
