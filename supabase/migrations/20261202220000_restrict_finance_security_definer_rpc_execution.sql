-- Restrict financial SECURITY DEFINER RPCs to authenticated application users.
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as signature
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public'
      and p.proname = any(array[
        'create_finance_journal','review_finance_journal_entry','reverse_finance_journal',
        'finance_account_balances','finance_management_metrics','finance_overview_totals',
        'create_finance_disbursement','create_finance_asset_record','create_finance_liability_record',
        'record_tax_obligation','record_tax_obligation_payment',
        'create_payroll_run','submit_payroll_run','review_payroll_run',
        'create_payroll_payment_batch','submit_finance_payment_batch','review_finance_payment_batch',
        'mark_finance_payment_batch_exported','record_finance_payment_batch_item_result'
      ])
  loop
    execute format('revoke all on function %s from public, anon',r.signature);
    execute format('grant execute on function %s to authenticated, service_role',r.signature);
  end loop;
end $$;

revoke all on function public.sync_finance_register_journal_status() from public,anon,authenticated;
grant execute on function public.sync_finance_register_journal_status() to service_role;
