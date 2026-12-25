-- Tighten table-level grants in addition to RLS policies for the finance credit registers.
revoke all on table public.finance_receivables from public, anon;
revoke all on table public.finance_loans from public, anon;
revoke all on table public.finance_receivable_payments from public, anon;
revoke all on table public.finance_loan_repayments from public, anon;
revoke all on table public.finance_cash_forecasts from public, anon;

grant select on public.finance_receivables to authenticated;
grant select on public.finance_loans to authenticated;
grant select on public.finance_receivable_payments to authenticated;
grant select on public.finance_loan_repayments to authenticated;
grant select, insert, update on public.finance_cash_forecasts to authenticated;
