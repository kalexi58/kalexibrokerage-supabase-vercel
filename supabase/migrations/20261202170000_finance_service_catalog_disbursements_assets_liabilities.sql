-- Finance service catalogue, disbursement and balance-sheet registers.
create sequence if not exists public.finance_disbursement_ref_seq;
create sequence if not exists public.finance_asset_ref_seq;
create sequence if not exists public.finance_liability_ref_seq;

create table if not exists public.finance_service_catalog (
 id uuid primary key default gen_random_uuid(),
 service_code text not null unique check(service_code ~ '^[A-Z0-9._-]{2,30}$'),
 name text not null check(char_length(btrim(name)) between 2 and 160),
 description text, category text not null default 'brokerage',
 default_price numeric(14,2) not null check(default_price>=0 and default_price=round(default_price,2)),
 currency text not null default 'UGX' check(currency ~ '^[A-Z]{3}$'),
 billing_unit text not null default 'per_service',
 payment_methods text[] not null default array['bank_transfer','mobile_money','cash']::text[],
 payment_terms text, allow_custom_price boolean not null default false, is_active boolean not null default true,
 created_by uuid references auth.users(id) on delete set null,
 updated_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check(cardinality(payment_methods)>0),
 check(payment_methods <@ array['bank_transfer','mobile_money','cash','cheque','card','other']::text[])
);
create table if not exists public.finance_service_quotes (
 id uuid primary key default gen_random_uuid(),
 client_id uuid not null references public.clients(id) on delete restrict,
 service_id uuid not null references public.finance_service_catalog(id) on delete restrict,
 service_code_snapshot text not null, service_name_snapshot text not null,
 amount numeric(14,2) not null check(amount>=0 and amount=round(amount,2)),
 currency text not null check(currency ~ '^[A-Z]{3}$'),
 payment_method text not null check(payment_method in ('bank_transfer','mobile_money','cash','cheque','card','other')),
 payment_terms_snapshot text,
 status text not null default 'quoted' check(status in ('quoted','invoiced','paid','cancelled')),
 created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now()
);
create table if not exists public.finance_asset_register (
 id uuid primary key default gen_random_uuid(),
 asset_ref text not null unique default ('KBL-AST-'||lpad(nextval('public.finance_asset_ref_seq')::text,6,'0')),
 asset_name text not null check(char_length(btrim(asset_name)) between 2 and 160),
 asset_type text not null, description text, acquired_on date not null,
 cost numeric(14,2) not null check(cost>0 and cost=round(cost,2)),
 currency text not null check(currency ~ '^[A-Z]{3}$'),
 asset_account_id uuid not null references public.finance_accounts(id) on delete restrict,
 funding_account_id uuid not null references public.finance_accounts(id) on delete restrict,
 location text, serial_number text,
 status text not null default 'pending_approval' check(status in ('pending_approval','active','rejected','disposed')),
 journal_entry_id uuid references public.finance_journal_entries(id) on delete restrict,
 created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now()
);
create table if not exists public.finance_liability_register (
 id uuid primary key default gen_random_uuid(),
 liability_ref text not null unique default ('KBL-LIA-'||lpad(nextval('public.finance_liability_ref_seq')::text,6,'0')),
 creditor_name text not null check(char_length(btrim(creditor_name)) between 2 and 160),
 liability_type text not null, description text, opened_on date not null, due_on date,
 original_amount numeric(14,2) not null check(original_amount>0 and original_amount=round(original_amount,2)),
 amount_paid numeric(14,2) not null default 0 check(amount_paid>=0 and amount_paid<=original_amount),
 currency text not null check(currency ~ '^[A-Z]{3}$'),
 liability_account_id uuid not null references public.finance_accounts(id) on delete restrict,
 counter_account_id uuid not null references public.finance_accounts(id) on delete restrict,
 status text not null default 'pending_approval' check(status in ('pending_approval','active','partially_paid','paid','rejected','waived')),
 journal_entry_id uuid references public.finance_journal_entries(id) on delete restrict,
 created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now()
);
create table if not exists public.finance_disbursements (
 id uuid primary key default gen_random_uuid(),
 payment_ref text not null unique default ('KBL-PAY-'||lpad(nextval('public.finance_disbursement_ref_seq')::text,6,'0')),
 category text not null check(category in ('goods','fine','rent','utilities','professional_services','travel','other','liability_settlement')),
 payee_name text not null check(char_length(btrim(payee_name)) between 2 and 160),
 description text not null check(char_length(btrim(description)) between 3 and 500),
 amount numeric(14,2) not null check(amount>0 and amount=round(amount,2)),
 currency text not null check(currency ~ '^[A-Z]{3}$'),
 payment_method text not null check(payment_method in ('bank_transfer','mobile_money','cash','cheque','card','other')),
 payment_reference text not null check(char_length(btrim(payment_reference)) between 3 and 120), paid_on date not null,
 expense_account_id uuid references public.finance_accounts(id) on delete restrict,
 cash_account_id uuid not null references public.finance_accounts(id) on delete restrict,
 liability_id uuid references public.finance_liability_register(id) on delete restrict,
 journal_entry_id uuid references public.finance_journal_entries(id) on delete restrict,
 status text not null default 'pending_approval' check(status in ('pending_approval','posted','rejected')),
 created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now(),
 check((category='liability_settlement' and liability_id is not null and expense_account_id is null)
    or (category<>'liability_settlement' and liability_id is null and expense_account_id is not null))
);
create index if not exists finance_service_catalog_active_idx on public.finance_service_catalog(is_active,category,name);
create index if not exists finance_service_quotes_client_idx on public.finance_service_quotes(client_id,created_at desc);
create index if not exists finance_disbursements_status_idx on public.finance_disbursements(status,paid_on desc);
create index if not exists finance_assets_status_idx on public.finance_asset_register(status,acquired_on desc);
create index if not exists finance_liabilities_status_idx on public.finance_liability_register(status,due_on);

alter table public.finance_service_catalog enable row level security;
alter table public.finance_service_quotes enable row level security;
alter table public.finance_disbursements enable row level security;
alter table public.finance_asset_register enable row level security;
alter table public.finance_liability_register enable row level security;
grant select,insert,update on public.finance_service_catalog to authenticated;
grant select,insert on public.finance_service_quotes to authenticated;
grant select on public.finance_disbursements,public.finance_asset_register,public.finance_liability_register to authenticated;
grant all on public.finance_service_catalog,public.finance_service_quotes,public.finance_disbursements,public.finance_asset_register,public.finance_liability_register to service_role;

create policy finance_service_catalog_read on public.finance_service_catalog for select to authenticated using(
 (is_active and (public.has_permission(auth.uid(),'clients.create') or public.has_permission(auth.uid(),'finance.view')))
 or public.has_permission(auth.uid(),'finance.configure'));
create policy finance_service_catalog_manage_insert on public.finance_service_catalog for insert to authenticated with check(public.has_permission(auth.uid(),'finance.configure') and created_by=auth.uid());
create policy finance_service_catalog_manage_update on public.finance_service_catalog for update to authenticated using(public.has_permission(auth.uid(),'finance.configure')) with check(public.has_permission(auth.uid(),'finance.configure'));
create policy finance_service_quotes_read on public.finance_service_quotes for select to authenticated using(public.has_permission(auth.uid(),'finance.view') or created_by=auth.uid());
create policy finance_service_quotes_create on public.finance_service_quotes for insert to authenticated with check(public.has_permission(auth.uid(),'clients.create') and created_by=auth.uid());
create policy finance_disbursements_read on public.finance_disbursements for select to authenticated using(public.has_permission(auth.uid(),'finance.payments.view'));
create policy finance_assets_read on public.finance_asset_register for select to authenticated using(public.has_permission(auth.uid(),'finance.view'));
create policy finance_liabilities_read on public.finance_liability_register for select to authenticated using(public.has_permission(auth.uid(),'finance.view'));
create policy finance_service_catalog_maintenance_gate on public.finance_service_catalog as restrictive for all to anon,authenticated using(public.maintenance_access_allowed()) with check(public.maintenance_access_allowed());
create policy finance_service_quotes_maintenance_gate on public.finance_service_quotes as restrictive for all to anon,authenticated using(public.maintenance_access_allowed()) with check(public.maintenance_access_allowed());
create policy finance_disbursements_maintenance_gate on public.finance_disbursements as restrictive for all to anon,authenticated using(public.maintenance_access_allowed()) with check(public.maintenance_access_allowed());
create policy finance_assets_maintenance_gate on public.finance_asset_register as restrictive for all to anon,authenticated using(public.maintenance_access_allowed()) with check(public.maintenance_access_allowed());
create policy finance_liabilities_maintenance_gate on public.finance_liability_register as restrictive for all to anon,authenticated using(public.maintenance_access_allowed()) with check(public.maintenance_access_allowed());

create or replace function public.sync_finance_register_journal_status()
returns trigger language plpgsql security definer set search_path=public as $$
begin
 if new.status is distinct from old.status then
  update public.finance_disbursements set status=case when new.status='posted' then 'posted' when new.status='rejected' then 'rejected' else status end
   where journal_entry_id=new.id and status='pending_approval';
  update public.finance_asset_register set status=case when new.status='posted' then 'active' when new.status='rejected' then 'rejected' else status end
   where journal_entry_id=new.id and status='pending_approval';
  update public.finance_liability_register set status=case when new.status='posted' then 'active' when new.status='rejected' then 'rejected' else status end
   where journal_entry_id=new.id and status='pending_approval';
  if new.status='posted' and old.status<>'posted' then
   update public.finance_liability_register l set amount_paid=least(l.original_amount,l.amount_paid+d.amount),
    status=case when l.amount_paid+d.amount>=l.original_amount then 'paid' else 'partially_paid' end
   from public.finance_disbursements d where d.journal_entry_id=new.id and d.liability_id=l.id and d.status='posted';
  end if;
 end if;
 return new;
end; $$;
drop trigger if exists finance_register_journal_status on public.finance_journal_entries;
create trigger finance_register_journal_status after update of status on public.finance_journal_entries
for each row execute function public.sync_finance_register_journal_status();

create or replace function public.create_finance_disbursement(
 _category text,_payee_name text,_description text,_amount numeric,_currency text,
 _payment_method text,_payment_reference text,_paid_on date,_expense_account_id uuid default null,_liability_id uuid default null
) returns public.finance_disbursements language plpgsql security definer set search_path=public as $$
declare
 v_actor uuid:=auth.uid(); v_base_currency text; v_cash_account uuid; v_debit_account uuid; v_account_type text;
 v_liability public.finance_liability_register%rowtype; v_payment public.finance_disbursements%rowtype;
 v_journal public.finance_journal_entries%rowtype; v_lines jsonb;
begin
 if v_actor is null or not public.has_permission(v_actor,'finance.payments.manage') or not public.has_permission(v_actor,'finance.create') then
  raise exception 'Finance payment management and journal creation permissions are required.'; end if;
 if not public.maintenance_access_allowed() then raise exception 'Finance payments are unavailable during maintenance.'; end if;
 if _category not in ('goods','fine','rent','utilities','professional_services','travel','other','liability_settlement') then raise exception 'Select a valid payment category.'; end if;
 if char_length(btrim(coalesce(_payee_name,''))) not between 2 and 160 or char_length(btrim(coalesce(_description,''))) not between 3 and 500 then raise exception 'Enter a valid payee and payment description.'; end if;
 if _amount is null or _amount<=0 or _amount<>round(_amount,2) then raise exception 'Payment amount must be positive and rounded to two decimals.'; end if;
 if upper(coalesce(_currency,'')) !~ '^[A-Z]{3}$' then raise exception 'Enter a valid three-letter currency code.'; end if;
 if _payment_method not in ('bank_transfer','mobile_money','cash','cheque','card','other') or char_length(btrim(coalesce(_payment_reference,'')))<3 or _paid_on is null then raise exception 'Payment method, payment date and reference are required.'; end if;
 select base_currency into v_base_currency from public.finance_settings where singleton=true;
 if upper(_currency)<>v_base_currency then raise exception 'Record this disbursement in the finance base currency (%). Foreign-currency settlement requires a verified exchange-rate workflow.',v_base_currency; end if;
 select id into v_cash_account from public.finance_accounts where is_active and is_cash_account order by account_code limit 1;
 if v_cash_account is null then raise exception 'An active cash or bank account must be configured.'; end if;
 if _category='liability_settlement' then
  if _liability_id is null or _expense_account_id is not null then raise exception 'Choose the liability being settled.'; end if;
  select * into v_liability from public.finance_liability_register where id=_liability_id and status in ('active','partially_paid') for update;
  if not found then raise exception 'The selected liability is not available for settlement.'; end if;
  if _amount>v_liability.original_amount-v_liability.amount_paid then raise exception 'Payment exceeds the outstanding liability balance.'; end if;
  v_debit_account:=v_liability.liability_account_id;
 else
  if _expense_account_id is null or _liability_id is not null then raise exception 'Choose an expense account for this payment.'; end if;
  select id,account_type into v_debit_account,v_account_type from public.finance_accounts where id=_expense_account_id and is_active;
  if not found or v_account_type<>'expense' then raise exception 'Choose an active expense account.'; end if;
 end if;
 insert into public.finance_disbursements(category,payee_name,description,amount,currency,payment_method,payment_reference,paid_on,expense_account_id,cash_account_id,liability_id,created_by)
 values(_category,btrim(_payee_name),btrim(_description),_amount,v_base_currency,_payment_method,btrim(_payment_reference),_paid_on,_expense_account_id,v_cash_account,_liability_id,v_actor)
 returning * into v_payment;
 v_lines:=jsonb_build_array(
  jsonb_build_object('account_id',v_debit_account,'currency',v_base_currency,'debit',_amount,'credit',0,'exchange_rate',1),
  jsonb_build_object('account_id',v_cash_account,'currency',v_base_currency,'debit',0,'credit',_amount,'exchange_rate',1));
 v_journal:=public.create_finance_journal(_paid_on,'Outgoing payment '||v_payment.payment_ref||' - '||v_payment.payee_name,
  v_lines,'disbursement:'||v_payment.id::text,'disbursement',v_payment.id);
 update public.finance_disbursements set journal_entry_id=v_journal.id where id=v_payment.id returning * into v_payment;
 insert into public.audit_logs(actor_id,actor_email,action,entity_type,entity_id,new_value)
 select v_actor,p.email,'finance.disbursement.submitted','finance_disbursements',v_payment.id::text,
  jsonb_build_object('payment_ref',v_payment.payment_ref,'category',v_payment.category,'payee',v_payment.payee_name,'amount',v_payment.amount,'currency',v_payment.currency,'journal_ref',v_journal.journal_ref)
 from public.profiles p where p.id=v_actor;
 return v_payment;
end; $$;

create or replace function public.create_finance_asset_record(
 _asset_name text,_asset_type text,_description text,_acquired_on date,_cost numeric,_currency text,
 _asset_account_id uuid,_funding_account_id uuid,_location text default null,_serial_number text default null
) returns public.finance_asset_register language plpgsql security definer set search_path=public as $$
declare
 v_actor uuid:=auth.uid(); v_base_currency text; v_asset_type text; v_funding_type text;
 v_asset public.finance_asset_register%rowtype; v_journal public.finance_journal_entries%rowtype; v_lines jsonb;
begin
 if v_actor is null or not public.has_permission(v_actor,'finance.configure') or not public.has_permission(v_actor,'finance.create') then raise exception 'Finance configuration and journal creation permissions are required.'; end if;
 if not public.maintenance_access_allowed() then raise exception 'Asset register is unavailable during maintenance.'; end if;
 if char_length(btrim(coalesce(_asset_name,''))) not between 2 and 160 or _acquired_on is null or _cost is null or _cost<=0 or _cost<>round(_cost,2) then raise exception 'Enter a valid asset name, date and positive cost.'; end if;
 select base_currency into v_base_currency from public.finance_settings where singleton=true;
 if upper(coalesce(_currency,''))<>v_base_currency then raise exception 'Asset opening values must use the finance base currency (%).',v_base_currency; end if;
 select account_type into v_asset_type from public.finance_accounts where id=_asset_account_id and is_active;
 select account_type into v_funding_type from public.finance_accounts where id=_funding_account_id and is_active;
 if v_asset_type is distinct from 'asset' or v_funding_type not in ('asset','liability','equity') then raise exception 'Choose an active asset account and an active cash, liability or equity funding account.'; end if;
 insert into public.finance_asset_register(asset_name,asset_type,description,acquired_on,cost,currency,asset_account_id,funding_account_id,location,serial_number,created_by)
 values(btrim(_asset_name),coalesce(nullif(btrim(_asset_type),''),'other'),nullif(btrim(coalesce(_description,'')),''),_acquired_on,_cost,v_base_currency,_asset_account_id,_funding_account_id,nullif(btrim(coalesce(_location,'')),''),nullif(btrim(coalesce(_serial_number,'')),''),v_actor)
 returning * into v_asset;
 v_lines:=jsonb_build_array(jsonb_build_object('account_id',_asset_account_id,'currency',v_base_currency,'debit',_cost,'credit',0,'exchange_rate',1),jsonb_build_object('account_id',_funding_account_id,'currency',v_base_currency,'debit',0,'credit',_cost,'exchange_rate',1));
 v_journal:=public.create_finance_journal(_acquired_on,'Asset acquisition '||v_asset.asset_ref||' - '||v_asset.asset_name,v_lines,'asset:'||v_asset.id::text,'asset',v_asset.id);
 update public.finance_asset_register set journal_entry_id=v_journal.id where id=v_asset.id returning * into v_asset;
 return v_asset;
end; $$;

create or replace function public.create_finance_liability_record(
 _creditor_name text,_liability_type text,_description text,_opened_on date,_due_on date,
 _amount numeric,_currency text,_liability_account_id uuid,_counter_account_id uuid
) returns public.finance_liability_register language plpgsql security definer set search_path=public as $$
declare
 v_actor uuid:=auth.uid(); v_base_currency text; v_liability_type text; v_counter_type text;
 v_liability public.finance_liability_register%rowtype; v_journal public.finance_journal_entries%rowtype; v_lines jsonb;
begin
 if v_actor is null or not public.has_permission(v_actor,'finance.configure') or not public.has_permission(v_actor,'finance.create') then raise exception 'Finance configuration and journal creation permissions are required.'; end if;
 if not public.maintenance_access_allowed() then raise exception 'Liability register is unavailable during maintenance.'; end if;
 if char_length(btrim(coalesce(_creditor_name,''))) not between 2 and 160 or _opened_on is null or (_due_on is not null and _due_on<_opened_on) or _amount is null or _amount<=0 or _amount<>round(_amount,2) then raise exception 'Enter a valid creditor, opening date, due date and positive liability value.'; end if;
 select base_currency into v_base_currency from public.finance_settings where singleton=true;
 if upper(coalesce(_currency,''))<>v_base_currency then raise exception 'Liability opening values must use the finance base currency (%).',v_base_currency; end if;
 select account_type into v_liability_type from public.finance_accounts where id=_liability_account_id and is_active;
 select account_type into v_counter_type from public.finance_accounts where id=_counter_account_id and is_active;
 if v_liability_type is distinct from 'liability' or v_counter_type not in ('asset','expense') then raise exception 'Choose an active liability account and an active asset or expense counter-account.'; end if;
 insert into public.finance_liability_register(creditor_name,liability_type,description,opened_on,due_on,original_amount,currency,liability_account_id,counter_account_id,created_by)
 values(btrim(_creditor_name),coalesce(nullif(btrim(_liability_type),''),'other'),nullif(btrim(coalesce(_description,'')),''),_opened_on,_due_on,_amount,v_base_currency,_liability_account_id,_counter_account_id,v_actor)
 returning * into v_liability;
 v_lines:=jsonb_build_array(jsonb_build_object('account_id',_counter_account_id,'currency',v_base_currency,'debit',_amount,'credit',0,'exchange_rate',1),jsonb_build_object('account_id',_liability_account_id,'currency',v_base_currency,'debit',0,'credit',_amount,'exchange_rate',1));
 v_journal:=public.create_finance_journal(_opened_on,'Liability recognition '||v_liability.liability_ref||' - '||v_liability.creditor_name,v_lines,'liability:'||v_liability.id::text,'liability',v_liability.id);
 update public.finance_liability_register set journal_entry_id=v_journal.id where id=v_liability.id returning * into v_liability;
 return v_liability;
end; $$;

revoke all on function public.create_finance_disbursement(text,text,text,numeric,text,text,text,date,uuid,uuid) from public,anon;
revoke all on function public.create_finance_asset_record(text,text,text,date,numeric,text,uuid,uuid,text,text) from public,anon;
revoke all on function public.create_finance_liability_record(text,text,text,date,date,numeric,text,uuid,uuid) from public,anon;
grant execute on function public.create_finance_disbursement(text,text,text,numeric,text,text,text,date,uuid,uuid) to authenticated,service_role;
grant execute on function public.create_finance_asset_record(text,text,text,date,numeric,text,uuid,uuid,text,text) to authenticated,service_role;
grant execute on function public.create_finance_liability_record(text,text,text,date,date,numeric,text,uuid,uuid) to authenticated,service_role;
