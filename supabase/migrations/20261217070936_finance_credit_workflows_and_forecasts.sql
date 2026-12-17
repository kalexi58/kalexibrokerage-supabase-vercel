-- Finance management completion: controlled receivable/loan workflows and cash forecasts.
-- All cash movements use the existing balanced journal and independent approval engine.
alter table public.finance_receivables
  drop constraint if exists finance_receivables_status_check;
alter table public.finance_receivables
  add constraint finance_receivables_status_check
  check (status in ('pending_approval','open','partially_paid','paid','overdue','written_off','cancelled'));

create table if not exists public.finance_receivable_payments (
  id uuid primary key default gen_random_uuid(),
  payment_ref text not null unique default ('KBL-RCP-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,10))),
  receivable_id uuid not null references public.finance_receivables(id),
  amount numeric(14,2) not null check (amount > 0 and amount = round(amount,2)),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  cash_account_id uuid not null references public.finance_accounts(id),
  paid_on date not null default current_date,
  payment_method text not null check (payment_method in ('cash','mobile_money','bank_transfer','cheque','card','other')),
  payment_reference text not null check (char_length(btrim(payment_reference)) between 2 and 160),
  journal_entry_id uuid references public.finance_journal_entries(id),
  status text not null default 'pending_approval' check (status in ('pending_approval','posted','rejected')),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.finance_loan_repayments (
  id uuid primary key default gen_random_uuid(),
  repayment_ref text not null unique default ('KBL-LRP-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,10))),
  loan_id uuid not null references public.finance_loans(id),
  amount numeric(14,2) not null check (amount > 0 and amount = round(amount,2)),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  cash_account_id uuid not null references public.finance_accounts(id),
  paid_on date not null default current_date,
  payment_method text not null check (payment_method in ('cash','mobile_money','bank_transfer','cheque','card','other')),
  payment_reference text not null check (char_length(btrim(payment_reference)) between 2 and 160),
  journal_entry_id uuid references public.finance_journal_entries(id),
  status text not null default 'pending_approval' check (status in ('pending_approval','posted','rejected')),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.finance_cash_forecasts (
  id uuid primary key default gen_random_uuid(),
  forecast_ref text not null unique default ('KBL-FC-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,10))),
  direction text not null check (direction in ('incoming','outgoing')),
  confidence text not null check (confidence in ('confirmed','probable','speculative')),
  description text not null check (char_length(btrim(description)) between 3 and 240),
  counterparty text,
  amount numeric(14,2) not null check (amount > 0 and amount = round(amount,2)),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  expected_on date not null,
  status text not null default 'open' check (status in ('open','realized','cancelled')),
  linked_receivable_id uuid references public.finance_receivables(id),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists finance_receivable_payments_receivable_idx on public.finance_receivable_payments(receivable_id,status);
create index if not exists finance_loan_repayments_loan_idx on public.finance_loan_repayments(loan_id,status);
create index if not exists finance_cash_forecasts_date_idx on public.finance_cash_forecasts(expected_on,direction,confidence) where status='open';

alter table public.finance_receivable_payments enable row level security;
alter table public.finance_loan_repayments enable row level security;
alter table public.finance_cash_forecasts enable row level security;

drop policy if exists finance_receivable_payments_read on public.finance_receivable_payments;
create policy finance_receivable_payments_read on public.finance_receivable_payments for select to authenticated
using (public.maintenance_access_allowed() and public.has_permission(auth.uid(),'finance.view'));
drop policy if exists finance_receivable_payments_insert on public.finance_receivable_payments;
create policy finance_receivable_payments_insert on public.finance_receivable_payments for insert to authenticated
with check (public.maintenance_access_allowed() and public.has_permission(auth.uid(),'finance.create') and created_by=auth.uid());

drop policy if exists finance_loan_repayments_read on public.finance_loan_repayments;
create policy finance_loan_repayments_read on public.finance_loan_repayments for select to authenticated
using (public.maintenance_access_allowed() and public.has_permission(auth.uid(),'finance.view'));
drop policy if exists finance_loan_repayments_insert on public.finance_loan_repayments;
create policy finance_loan_repayments_insert on public.finance_loan_repayments for insert to authenticated
with check (public.maintenance_access_allowed() and public.has_permission(auth.uid(),'finance.create') and created_by=auth.uid());

drop policy if exists finance_cash_forecasts_read on public.finance_cash_forecasts;
create policy finance_cash_forecasts_read on public.finance_cash_forecasts for select to authenticated
using (public.maintenance_access_allowed() and public.has_permission(auth.uid(),'finance.view'));
drop policy if exists finance_cash_forecasts_insert on public.finance_cash_forecasts;
create policy finance_cash_forecasts_insert on public.finance_cash_forecasts for insert to authenticated
with check (public.maintenance_access_allowed() and public.has_permission(auth.uid(),'finance.create') and created_by=auth.uid());
drop policy if exists finance_cash_forecasts_update on public.finance_cash_forecasts;
create policy finance_cash_forecasts_update on public.finance_cash_forecasts for update to authenticated
using (public.maintenance_access_allowed() and public.has_permission(auth.uid(),'finance.edit'))
with check (public.maintenance_access_allowed() and public.has_permission(auth.uid(),'finance.edit'));

grant select,insert on public.finance_receivable_payments to authenticated;
grant select,insert on public.finance_loan_repayments to authenticated;
grant select,insert,update on public.finance_cash_forecasts to authenticated;

create or replace function public.create_finance_receivable(
  _debtor_name text,_receivable_type text,_description text,_opened_on date,_due_on date,
  _amount numeric,_currency text,_receivable_account_id uuid,_income_account_id uuid
) returns public.finance_receivables
language plpgsql security invoker set search_path=public
as $$
declare v_actor uuid:=auth.uid(); v_base text; v_rec public.finance_receivables%rowtype; v_journal public.finance_journal_entries%rowtype;
begin
  if v_actor is null or not public.maintenance_access_allowed() or not public.has_permission(v_actor,'finance.create') then raise exception 'Finance create permission is required.'; end if;
  select base_currency into v_base from public.finance_settings where singleton=true;
  if upper(coalesce(_currency,''))<>v_base then raise exception 'Use the finance base currency (%).',v_base; end if;
  if _amount is null or _amount<=0 or _amount<>round(_amount,2) then raise exception 'Enter a positive amount rounded to two decimals.'; end if;
  if char_length(btrim(coalesce(_debtor_name,''))) not between 2 and 160 then raise exception 'Enter a valid customer or debtor name.'; end if;
  if _receivable_type not in ('customer','service','commission','rent','other') then raise exception 'Choose a valid receivable type.'; end if;
  if _due_on is not null and _opened_on is not null and _due_on<_opened_on then raise exception 'Due date cannot be before the opening date.'; end if;
  if not exists(select 1 from public.finance_accounts where id=_receivable_account_id and is_active and account_type='asset') then raise exception 'Choose an active receivables asset account.'; end if;
  if not exists(select 1 from public.finance_accounts where id=_income_account_id and is_active and account_type='income') then raise exception 'Choose an active income account.'; end if;
  insert into public.finance_receivables(debtor_name,receivable_type,description,opened_on,due_on,original_amount,currency,receivable_account_id,income_account_id,status,created_by)
  values(btrim(_debtor_name),_receivable_type,nullif(btrim(_description),''),coalesce(_opened_on,current_date),_due_on,_amount,v_base,_receivable_account_id,_income_account_id,'pending_approval',v_actor)
  returning * into v_rec;
  v_journal:=public.create_finance_journal(coalesce(_opened_on,current_date),'Receivable recognition '||v_rec.receivable_ref||' - '||v_rec.debtor_name,
    jsonb_build_array(jsonb_build_object('account_id',_receivable_account_id,'currency',v_base,'debit',_amount,'credit',0,'exchange_rate',1),
    jsonb_build_object('account_id',_income_account_id,'currency',v_base,'debit',0,'credit',_amount,'exchange_rate',1)),
    'receivable:'||v_rec.id::text,'receivable',v_rec.id);
  update public.finance_receivables set journal_entry_id=v_journal.id where id=v_rec.id returning * into v_rec;
  return v_rec;
end; $$;

create or replace function public.create_finance_loan(
  _borrower_name text,_borrower_type text,_description text,_issued_on date,_due_on date,
  _amount numeric,_currency text,_receivable_account_id uuid,_cash_account_id uuid
) returns public.finance_loans
language plpgsql security invoker set search_path=public
as $$
declare v_actor uuid:=auth.uid(); v_base text; v_loan public.finance_loans%rowtype; v_journal public.finance_journal_entries%rowtype; v_available numeric;
begin
  if v_actor is null or not public.maintenance_access_allowed() or not public.has_permission(v_actor,'finance.create') then raise exception 'Finance create permission is required.'; end if;
  select base_currency into v_base from public.finance_settings where singleton=true;
  if upper(coalesce(_currency,''))<>v_base then raise exception 'Use the finance base currency (%).',v_base; end if;
  if _amount is null or _amount<=0 or _amount<>round(_amount,2) then raise exception 'Enter a positive amount rounded to two decimals.'; end if;
  if char_length(btrim(coalesce(_borrower_name,''))) not between 2 and 160 then raise exception 'Enter a valid borrower name.'; end if;
  if _borrower_type not in ('employee','agent','customer','other') then raise exception 'Choose a valid borrower type.'; end if;
  if _due_on is not null and _issued_on is not null and _due_on<_issued_on then raise exception 'Due date cannot be before the issue date.'; end if;
  if not exists(select 1 from public.finance_accounts where id=_receivable_account_id and is_active and account_type='asset') then raise exception 'Choose an active loans/advances asset account.'; end if;
  if not exists(select 1 from public.finance_accounts where id=_cash_account_id and is_active and is_cash_account and account_type='asset') then raise exception 'Choose an active cash or bank account.'; end if;
  perform 1 from public.finance_accounts where id=_cash_account_id for update;
  select coalesce(sum(l.base_debit-l.base_credit),0) into v_available from public.finance_journal_lines l join public.finance_journal_entries e on e.id=l.journal_id and e.status='posted' where l.account_id=_cash_account_id;
  v_available:=v_available-coalesce((select sum(d.amount) from public.finance_disbursements d where d.cash_account_id=_cash_account_id and d.status='pending_approval'),0)
    -coalesce((select sum(x.principal_amount) from public.finance_loans x where x.cash_account_id=_cash_account_id and x.status='pending_approval'),0);
  if _amount>v_available then raise exception 'Insufficient available cash. Available after pending commitments: % %.',round(v_available,2),v_base; end if;
  insert into public.finance_loans(borrower_name,borrower_type,description,issued_on,due_on,principal_amount,currency,receivable_account_id,cash_account_id,status,created_by)
  values(btrim(_borrower_name),_borrower_type,nullif(btrim(_description),''),coalesce(_issued_on,current_date),_due_on,_amount,v_base,_receivable_account_id,_cash_account_id,'pending_approval',v_actor)
  returning * into v_loan;
  v_journal:=public.create_finance_journal(coalesce(_issued_on,current_date),'Loan/advance '||v_loan.loan_ref||' - '||v_loan.borrower_name,
    jsonb_build_array(jsonb_build_object('account_id',_receivable_account_id,'currency',v_base,'debit',_amount,'credit',0,'exchange_rate',1),
    jsonb_build_object('account_id',_cash_account_id,'currency',v_base,'debit',0,'credit',_amount,'exchange_rate',1)),
    'loan:'||v_loan.id::text,'loan',v_loan.id);
  update public.finance_loans set journal_entry_id=v_journal.id where id=v_loan.id returning * into v_loan;
  return v_loan;
end; $$;

create or replace function public.record_finance_receivable_payment(
  _receivable_id uuid,_amount numeric,_paid_on date,_cash_account_id uuid,_payment_method text,_payment_reference text
) returns public.finance_receivable_payments
language plpgsql security invoker set search_path=public
as $$
declare v_actor uuid:=auth.uid(); v_rec public.finance_receivables%rowtype; v_base text; v_pending numeric; v_pay public.finance_receivable_payments%rowtype; v_journal public.finance_journal_entries%rowtype;
begin
  if v_actor is null or not public.maintenance_access_allowed() or not public.has_permission(v_actor,'finance.create') then raise exception 'Finance create permission is required.'; end if;
  select * into v_rec from public.finance_receivables where id=_receivable_id for update;
  if not found or v_rec.status not in ('open','partially_paid','overdue') then raise exception 'Receivable is not open for payment.'; end if;
  select base_currency into v_base from public.finance_settings where singleton=true;
  if v_rec.currency<>v_base then raise exception 'Foreign-currency receipt requires a verified exchange-rate workflow.'; end if;
  if _amount is null or _amount<=0 or _amount<>round(_amount,2) then raise exception 'Enter a positive amount rounded to two decimals.'; end if;
  if not exists(select 1 from public.finance_accounts where id=_cash_account_id and is_active and is_cash_account and account_type='asset') then raise exception 'Choose an active cash or bank account.'; end if;
  if _payment_method not in ('cash','mobile_money','bank_transfer','cheque','card','other') or char_length(btrim(coalesce(_payment_reference,'')))<2 then raise exception 'Payment method and reference are required.'; end if;
  select coalesce(sum(amount),0) into v_pending from public.finance_receivable_payments where receivable_id=_receivable_id and status='pending_approval';
  if _amount>v_rec.original_amount-v_rec.amount_received-v_pending then raise exception 'Receipt exceeds the outstanding amount after pending receipts.'; end if;
  insert into public.finance_receivable_payments(receivable_id,amount,currency,cash_account_id,paid_on,payment_method,payment_reference,created_by)
  values(_receivable_id,_amount,v_base,_cash_account_id,coalesce(_paid_on,current_date),_payment_method,btrim(_payment_reference),v_actor) returning * into v_pay;
  v_journal:=public.create_finance_journal(coalesce(_paid_on,current_date),'Receivable payment '||v_pay.payment_ref,
    jsonb_build_array(jsonb_build_object('account_id',_cash_account_id,'currency',v_base,'debit',_amount,'credit',0,'exchange_rate',1),
    jsonb_build_object('account_id',v_rec.receivable_account_id,'currency',v_base,'debit',0,'credit',_amount,'exchange_rate',1)),
    'receivable-payment:'||v_pay.id::text,'receivable_payment',v_pay.id);
  update public.finance_receivable_payments set journal_entry_id=v_journal.id where id=v_pay.id returning * into v_pay;
  return v_pay;
end; $$;

create or replace function public.record_finance_loan_repayment(
  _loan_id uuid,_amount numeric,_paid_on date,_cash_account_id uuid,_payment_method text,_payment_reference text
) returns public.finance_loan_repayments
language plpgsql security invoker set search_path=public
as $$
declare v_actor uuid:=auth.uid(); v_loan public.finance_loans%rowtype; v_base text; v_pending numeric; v_pay public.finance_loan_repayments%rowtype; v_journal public.finance_journal_entries%rowtype;
begin
  if v_actor is null or not public.maintenance_access_allowed() or not public.has_permission(v_actor,'finance.create') then raise exception 'Finance create permission is required.'; end if;
  select * into v_loan from public.finance_loans where id=_loan_id for update;
  if not found or v_loan.status not in ('active','partially_repaid','overdue') then raise exception 'Loan is not open for repayment.'; end if;
  select base_currency into v_base from public.finance_settings where singleton=true;
  if v_loan.currency<>v_base then raise exception 'Foreign-currency repayment requires a verified exchange-rate workflow.'; end if;
  if _amount is null or _amount<=0 or _amount<>round(_amount,2) then raise exception 'Enter a positive amount rounded to two decimals.'; end if;
  if not exists(select 1 from public.finance_accounts where id=_cash_account_id and is_active and is_cash_account and account_type='asset') then raise exception 'Choose an active cash or bank account.'; end if;
  if _payment_method not in ('cash','mobile_money','bank_transfer','cheque','card','other') or char_length(btrim(coalesce(_payment_reference,'')))<2 then raise exception 'Payment method and reference are required.'; end if;
  select coalesce(sum(amount),0) into v_pending from public.finance_loan_repayments where loan_id=_loan_id and status='pending_approval';
  if _amount>v_loan.principal_amount-v_loan.amount_repaid-v_pending then raise exception 'Repayment exceeds the outstanding loan balance after pending repayments.'; end if;
  insert into public.finance_loan_repayments(loan_id,amount,currency,cash_account_id,paid_on,payment_method,payment_reference,created_by)
  values(_loan_id,_amount,v_base,_cash_account_id,coalesce(_paid_on,current_date),_payment_method,btrim(_payment_reference),v_actor) returning * into v_pay;
  v_journal:=public.create_finance_journal(coalesce(_paid_on,current_date),'Loan repayment '||v_pay.repayment_ref,
    jsonb_build_array(jsonb_build_object('account_id',_cash_account_id,'currency',v_base,'debit',_amount,'credit',0,'exchange_rate',1),
    jsonb_build_object('account_id',v_loan.receivable_account_id,'currency',v_base,'debit',0,'credit',_amount,'exchange_rate',1)),
    'loan-repayment:'||v_pay.id::text,'loan_repayment',v_pay.id);
  update public.finance_loan_repayments set journal_entry_id=v_journal.id where id=v_pay.id returning * into v_pay;
  return v_pay;
end; $$;

create or replace function public.sync_finance_credit_registers()
returns trigger language plpgsql security definer set search_path=public
as $$
declare v_id uuid;
begin
  if new.status is not distinct from old.status then return new; end if;
  if new.status not in ('posted','rejected') then return new; end if;
  update public.finance_receivables set status=case when new.status='rejected' then 'cancelled' else 'open' end, updated_at=now()
    where journal_entry_id=new.id and status='pending_approval';
  update public.finance_loans set status=case when new.status='rejected' then 'rejected' else 'active' end, updated_at=now()
    where journal_entry_id=new.id and status='pending_approval';
  update public.finance_receivable_payments set status=new.status where journal_entry_id=new.id;
  update public.finance_loan_repayments set status=new.status where journal_entry_id=new.id;
  for v_id in select receivable_id from public.finance_receivable_payments where journal_entry_id=new.id
  loop
    update public.finance_receivables r set
      amount_received=coalesce((select sum(p.amount) from public.finance_receivable_payments p join public.finance_journal_entries j on j.id=p.journal_entry_id and j.status='posted' where p.receivable_id=v_id),0),
      status=case
        when coalesce((select sum(p.amount) from public.finance_receivable_payments p join public.finance_journal_entries j on j.id=p.journal_entry_id and j.status='posted' where p.receivable_id=v_id),0)>=r.original_amount then 'paid'
        when coalesce((select sum(p.amount) from public.finance_receivable_payments p join public.finance_journal_entries j on j.id=p.journal_entry_id and j.status='posted' where p.receivable_id=v_id),0)>0 then 'partially_paid'
        when r.due_on is not null and r.due_on<current_date then 'overdue' else 'open' end,
      updated_at=now() where r.id=v_id;
  end loop;
  for v_id in select loan_id from public.finance_loan_repayments where journal_entry_id=new.id
  loop
    update public.finance_loans l set
      amount_repaid=coalesce((select sum(p.amount) from public.finance_loan_repayments p join public.finance_journal_entries j on j.id=p.journal_entry_id and j.status='posted' where p.loan_id=v_id),0),
      status=case
        when coalesce((select sum(p.amount) from public.finance_loan_repayments p join public.finance_journal_entries j on j.id=p.journal_entry_id and j.status='posted' where p.loan_id=v_id),0)>=l.principal_amount then 'repaid'
        when coalesce((select sum(p.amount) from public.finance_loan_repayments p join public.finance_journal_entries j on j.id=p.journal_entry_id and j.status='posted' where p.loan_id=v_id),0)>0 then 'partially_repaid'
        when l.due_on is not null and l.due_on<current_date then 'overdue' else 'active' end,
      updated_at=now() where l.id=v_id;
  end loop;
  return new;
end; $$;

drop trigger if exists finance_credit_register_journal_sync on public.finance_journal_entries;
create trigger finance_credit_register_journal_sync after update of status on public.finance_journal_entries
for each row execute function public.sync_finance_credit_registers();

revoke all on function public.sync_finance_credit_registers() from public, anon, authenticated;
revoke all on function public.create_finance_receivable(text,text,text,date,date,numeric,text,uuid,uuid) from public, anon;
revoke all on function public.create_finance_loan(text,text,text,date,date,numeric,text,uuid,uuid) from public, anon;
revoke all on function public.record_finance_receivable_payment(uuid,numeric,date,uuid,text,text) from public, anon;
revoke all on function public.record_finance_loan_repayment(uuid,numeric,date,uuid,text,text) from public, anon;
grant execute on function public.create_finance_receivable(text,text,text,date,date,numeric,text,uuid,uuid) to authenticated;
grant execute on function public.create_finance_loan(text,text,text,date,date,numeric,text,uuid,uuid) to authenticated;
grant execute on function public.record_finance_receivable_payment(uuid,numeric,date,uuid,text,text) to authenticated;
grant execute on function public.record_finance_loan_repayment(uuid,numeric,date,uuid,text,text) to authenticated;


-- Financial register balances are derived from posted journal-linked payments.
-- Do not permit direct client edits to principal/received/repaid amounts or statuses.
drop policy if exists finance_receivables_update on public.finance_receivables;
drop policy if exists finance_loans_update on public.finance_loans;
revoke update, delete on public.finance_receivables from authenticated;
revoke update, delete on public.finance_loans from authenticated;
revoke update, delete on public.finance_receivable_payments from authenticated;
revoke update, delete on public.finance_loan_repayments from authenticated;


-- Mutating the registers must go through the checked RPCs below; direct inserts
-- would create balances without the matching journal and must not be possible.
drop policy if exists finance_receivables_insert on public.finance_receivables;
drop policy if exists finance_loans_insert on public.finance_loans;
drop policy if exists finance_receivable_payments_insert on public.finance_receivable_payments;
drop policy if exists finance_loan_repayments_insert on public.finance_loan_repayments;
revoke insert, update, delete on public.finance_receivables from authenticated;
revoke insert, update, delete on public.finance_loans from authenticated;
revoke insert, update, delete on public.finance_receivable_payments from authenticated;
revoke insert, update, delete on public.finance_loan_repayments from authenticated;
alter function public.create_finance_receivable(text,text,text,date,date,numeric,text,uuid,uuid) security definer;
alter function public.create_finance_loan(text,text,text,date,date,numeric,text,uuid,uuid) security definer;
alter function public.record_finance_receivable_payment(uuid,numeric,date,uuid,text,text) security definer;
alter function public.record_finance_loan_repayment(uuid,numeric,date,uuid,text,text) security definer;


-- Reversal-aware register reconciliation. A posted reversal cancels the original
-- payment effect in the receivable/loan register without deleting audit history.
alter table public.finance_receivable_payments drop constraint if exists finance_receivable_payments_status_check;
alter table public.finance_receivable_payments add constraint finance_receivable_payments_status_check check (status in ('pending_approval','posted','rejected','reversed'));
alter table public.finance_loan_repayments drop constraint if exists finance_loan_repayments_status_check;
alter table public.finance_loan_repayments add constraint finance_loan_repayments_status_check check (status in ('pending_approval','posted','rejected','reversed'));
alter table public.finance_loans drop constraint if exists finance_loans_status_check;
alter table public.finance_loans add constraint finance_loans_status_check check (status in ('pending_approval','active','partially_repaid','repaid','overdue','written_off','rejected','cancelled'));

create or replace function public.sync_finance_credit_registers()
returns trigger language plpgsql security definer set search_path=public
as $finance_sync$
declare
  v_id uuid;
  v_original_type text;
  v_original_id uuid;
begin
  if new.status is not distinct from old.status then return new; end if;
  if new.status not in ('posted','rejected') then return new; end if;

  update public.finance_receivables set status=case when new.status='rejected' then 'cancelled' else 'open' end, updated_at=now()
    where journal_entry_id=new.id and status='pending_approval';
  update public.finance_loans set status=case when new.status='rejected' then 'rejected' else 'active' end, updated_at=now()
    where journal_entry_id=new.id and status='pending_approval';
  update public.finance_receivable_payments set status=new.status where journal_entry_id=new.id;
  update public.finance_loan_repayments set status=new.status where journal_entry_id=new.id;

  if new.status='posted' and new.source_type='reversal' and new.source_id is not null then
    select source_type,source_id into v_original_type,v_original_id
      from public.finance_journal_entries where id=new.source_id;
    if v_original_type='receivable_payment' then
      update public.finance_receivable_payments set status='reversed' where journal_entry_id=v_original_id;
      select receivable_id into v_id from public.finance_receivable_payments where journal_entry_id=v_original_id;
    elsif v_original_type='loan_repayment' then
      update public.finance_loan_repayments set status='reversed' where journal_entry_id=v_original_id;
      select loan_id into v_id from public.finance_loan_repayments where journal_entry_id=v_original_id;
    elsif v_original_type='receivable' then
      update public.finance_receivables set status='cancelled',updated_at=now() where journal_entry_id=v_original_id;
    elsif v_original_type='loan' then
      update public.finance_loans set status='cancelled',updated_at=now() where journal_entry_id=v_original_id;
    end if;
  end if;

  for v_id in select distinct receivable_id from public.finance_receivable_payments
    where journal_entry_id=new.id or (new.source_type='reversal' and journal_entry_id=v_original_id)
  loop
    update public.finance_receivables r set
      amount_received=coalesce((select sum(p.amount) from public.finance_receivable_payments p where p.receivable_id=v_id and p.status='posted'),0),
      status=case
        when r.status='cancelled' then 'cancelled'
        when coalesce((select sum(p.amount) from public.finance_receivable_payments p where p.receivable_id=v_id and p.status='posted'),0)>=r.original_amount then 'paid'
        when coalesce((select sum(p.amount) from public.finance_receivable_payments p where p.receivable_id=v_id and p.status='posted'),0)>0 then 'partially_paid'
        when r.due_on is not null and r.due_on<current_date then 'overdue' else 'open' end,
      updated_at=now() where r.id=v_id;
  end loop;

  for v_id in select distinct loan_id from public.finance_loan_repayments
    where journal_entry_id=new.id or (new.source_type='reversal' and journal_entry_id=v_original_id)
  loop
    update public.finance_loans l set
      amount_repaid=coalesce((select sum(p.amount) from public.finance_loan_repayments p where p.loan_id=v_id and p.status='posted'),0),
      status=case
        when l.status in ('cancelled','rejected') then l.status
        when coalesce((select sum(p.amount) from public.finance_loan_repayments p where p.loan_id=v_id and p.status='posted'),0)>=l.principal_amount then 'repaid'
        when coalesce((select sum(p.amount) from public.finance_loan_repayments p where p.loan_id=v_id and p.status='posted'),0)>0 then 'partially_repaid'
        when l.due_on is not null and l.due_on<current_date then 'overdue' else 'active' end,
      updated_at=now() where l.id=v_id;
  end loop;
  return new;
end; $finance_sync$;
revoke all on function public.sync_finance_credit_registers() from public, anon, authenticated;


-- Include pending loan/advance disbursements in available-cash reservations.
create or replace function public.finance_cash_available_balances()
returns table(account_id uuid,account_code text,account_name text,base_currency text,posted_balance numeric,pending_payments numeric,available_balance numeric)
language plpgsql stable security definer set search_path=public
as $cash_available$
begin
  if not public.maintenance_access_allowed() or not public.has_permission(auth.uid(),'finance.view') then
    raise exception 'Finance view permission is required.';
  end if;
  return query
  select a.id,a.account_code,a.name,s.base_currency,
    coalesce(j.posted_balance,0)::numeric,
    coalesce(p.pending_payments,0)::numeric,
    (coalesce(j.posted_balance,0)-coalesce(p.pending_payments,0))::numeric
  from public.finance_accounts a
  cross join public.finance_settings s
  left join lateral (
    select sum(l.base_debit-l.base_credit) as posted_balance
    from public.finance_journal_lines l
    join public.finance_journal_entries e on e.id=l.journal_id and e.status='posted'
    where l.account_id=a.id
  ) j on true
  left join lateral (
    select
      coalesce((select sum(d.amount) from public.finance_disbursements d where d.cash_account_id=a.id and d.status='pending_approval'),0)
      + coalesce((select sum(x.principal_amount) from public.finance_loans x where x.cash_account_id=a.id and x.status='pending_approval'),0)
      as pending_payments
  ) p on true
  where a.is_active and a.is_cash_account and a.account_type='asset' and s.singleton=true
  order by a.account_code;
end; $cash_available$;

comment on table public.finance_cash_forecasts is 'Expected cash flows; forecast entries are never included in actual cash or posted ledger balances.';
