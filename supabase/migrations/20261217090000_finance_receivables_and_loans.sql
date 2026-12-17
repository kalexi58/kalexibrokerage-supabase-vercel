-- Finance foundation: dedicated receivables and employee/third-party loan registers.
-- This migration is additive. It does not modify or delete existing financial records.
-- All cash movements must still be posted through the approved double-entry journal workflow.

create table if not exists public.finance_receivables (
  id uuid primary key default gen_random_uuid(),
  receivable_ref text not null unique default ('KBL-REC-' || lpad(nextval('public.finance_receivable_ref_seq')::text, 6, '0')),
  debtor_name text not null check (char_length(btrim(debtor_name)) between 2 and 160),
  receivable_type text not null default 'customer' check (receivable_type in ('customer','service','commission','rent','other')),
  description text,
  opened_on date not null default current_date,
  due_on date,
  original_amount numeric(14,2) not null check (original_amount > 0),
  amount_received numeric(14,2) not null default 0 check (amount_received >= 0 and amount_received <= original_amount),
  currency text not null default 'UGX' check (currency ~ '^[A-Z]{3}$'),
  receivable_account_id uuid not null references public.finance_accounts(id),
  income_account_id uuid references public.finance_accounts(id),
  status text not null default 'open' check (status in ('open','partially_paid','paid','overdue','written_off','cancelled')),
  journal_entry_id uuid references public.finance_journal_entries(id),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (due_on is null or due_on >= opened_on)
);

create sequence if not exists public.finance_receivable_ref_seq;

create table if not exists public.finance_loans (
  id uuid primary key default gen_random_uuid(),
  loan_ref text not null unique default ('KBL-LOAN-' || lpad(nextval('public.finance_loan_ref_seq')::text, 6, '0')),
  borrower_name text not null check (char_length(btrim(borrower_name)) between 2 and 160),
  borrower_type text not null default 'employee' check (borrower_type in ('employee','agent','customer','other')),
  description text,
  issued_on date not null default current_date,
  due_on date,
  principal_amount numeric(14,2) not null check (principal_amount > 0),
  amount_repaid numeric(14,2) not null default 0 check (amount_repaid >= 0 and amount_repaid <= principal_amount),
  currency text not null default 'UGX' check (currency ~ '^[A-Z]{3}$'),
  receivable_account_id uuid not null references public.finance_accounts(id),
  cash_account_id uuid not null references public.finance_accounts(id),
  status text not null default 'pending_approval' check (status in ('pending_approval','active','partially_repaid','repaid','overdue','written_off','rejected')),
  journal_entry_id uuid references public.finance_journal_entries(id),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (due_on is null or due_on >= issued_on)
);

create sequence if not exists public.finance_loan_ref_seq;

create index if not exists finance_receivables_due_idx
  on public.finance_receivables (due_on, status) where status in ('open','partially_paid','overdue');
create index if not exists finance_receivables_debtor_idx
  on public.finance_receivables (lower(debtor_name));
create index if not exists finance_loans_due_idx
  on public.finance_loans (due_on, status) where status in ('active','partially_repaid','overdue');
create index if not exists finance_loans_borrower_idx
  on public.finance_loans (lower(borrower_name));

alter table public.finance_receivables enable row level security;
alter table public.finance_loans enable row level security;

drop policy if exists finance_receivables_read on public.finance_receivables;
create policy finance_receivables_read on public.finance_receivables
  for select to authenticated
  using (public.maintenance_access_allowed() and public.has_permission(auth.uid(),'finance.view'));

drop policy if exists finance_receivables_insert on public.finance_receivables;
create policy finance_receivables_insert on public.finance_receivables
  for insert to authenticated
  with check (public.maintenance_access_allowed() and public.has_permission(auth.uid(),'finance.create') and created_by = auth.uid());

drop policy if exists finance_receivables_update on public.finance_receivables;
create policy finance_receivables_update on public.finance_receivables
  for update to authenticated
  using (public.maintenance_access_allowed() and public.has_permission(auth.uid(),'finance.edit'))
  with check (public.maintenance_access_allowed() and public.has_permission(auth.uid(),'finance.edit'));

drop policy if exists finance_loans_read on public.finance_loans;
create policy finance_loans_read on public.finance_loans
  for select to authenticated
  using (public.maintenance_access_allowed() and public.has_permission(auth.uid(),'finance.view'));

drop policy if exists finance_loans_insert on public.finance_loans;
create policy finance_loans_insert on public.finance_loans
  for insert to authenticated
  with check (public.maintenance_access_allowed() and public.has_permission(auth.uid(),'finance.create') and created_by = auth.uid());

drop policy if exists finance_loans_update on public.finance_loans;
create policy finance_loans_update on public.finance_loans
  for update to authenticated
  using (public.maintenance_access_allowed() and public.has_permission(auth.uid(),'finance.edit'))
  with check (public.maintenance_access_allowed() and public.has_permission(auth.uid(),'finance.edit'));

drop policy if exists finance_receivables_maintenance_gate on public.finance_receivables;
create policy finance_receivables_maintenance_gate on public.finance_receivables
  for all to authenticated
  using (public.maintenance_access_allowed())
  with check (public.maintenance_access_allowed());

drop policy if exists finance_loans_maintenance_gate on public.finance_loans;
create policy finance_loans_maintenance_gate on public.finance_loans
  for all to authenticated
  using (public.maintenance_access_allowed())
  with check (public.maintenance_access_allowed());

grant select, insert, update on public.finance_receivables to authenticated;
grant select, insert, update on public.finance_loans to authenticated;

comment on table public.finance_receivables is 'Amounts owed to Kalexi; expected receipts are not cash until a receipt is journal-posted.';
comment on table public.finance_loans is 'Loans and advances issued by Kalexi; disbursements reduce cash and create a receivable, not an expense.';
