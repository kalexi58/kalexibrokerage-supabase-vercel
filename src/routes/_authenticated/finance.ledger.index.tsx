import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { AppShell, PageHeader } from "@/components/AppShell";
import { useSession } from "@/hooks/useSession";
import { allows } from "@/lib/rbac";
import { EmptyState, NoAccess, Panel, StatusPill } from "@/components/records";
import { CURRENCIES, formatDate, formatMoney } from "@/lib/records";
import {
  calculateJournalTotals,
  type JournalLineDraft,
} from "@/lib/finance-accounting";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export const Route = createFileRoute("/_authenticated/finance/ledger/")({
  head: () => ({
    meta: [
      { title: "General Ledger — Kalexi Brokerage" },
      { name: "description", content: "Chart of accounts and balanced journal entries." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: FinanceLedgerPage,
});

const ACCOUNT_TYPES = ["asset", "liability", "equity", "income", "expense"] as const;
const INITIAL_LINES: JournalLineDraft[] = [
  { accountId: "", currency: "UGX", debit: "", credit: "", exchangeRate: "1" },
  { accountId: "", currency: "UGX", debit: "", credit: "", exchangeRate: "1" },
];

type Account = {
  id: string;
  account_code: string;
  name: string;
  account_type: string;
  is_active: boolean;
  is_system: boolean;
  is_cash_account: boolean;
};

function FinanceLedgerPage() {
  const { data: session } = useSession();
  const access = session?.access;
  const qc = useQueryClient();
  const canView = allows(access, "finance.view");
  const canCreate = allows(access, "finance.create");
  const canConfigure = allows(access, "finance.configure");
  const [journalOpen, setJournalOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [expandedAccount, setExpandedAccount] = useState<string | null>(null);
  const [fundingOpen, setFundingOpen] = useState(false);
  const [fundingCashAccountId, setFundingCashAccountId] = useState("");
  const [fundingSourceAccountId, setFundingSourceAccountId] = useState("");
  const [fundingAmount, setFundingAmount] = useState("");
  const [fundingDate, setFundingDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [fundingDescription, setFundingDescription] = useState("");
  const [journalSourceKey, setJournalSourceKey] = useState(() => `manual:${crypto.randomUUID()}`);
  const [entryDate, setEntryDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState("");
  const [lines, setLines] = useState<JournalLineDraft[]>(INITIAL_LINES);
  const [accountCode, setAccountCode] = useState("");
  const [accountName, setAccountName] = useState("");
  const [accountType, setAccountType] = useState<(typeof ACCOUNT_TYPES)[number]>("asset");
  const [isCashAccount, setIsCashAccount] = useState(false);
  const [revenueAllocationOpen, setRevenueAllocationOpen] = useState(false);
  const [revenueAccountId, setRevenueAccountId] = useState("");
  const [revenueDate, setRevenueDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [revenueDescription, setRevenueDescription] = useState("");
  const [revenueAllocations, setRevenueAllocations] = useState([{ accountId: "", amount: "" }]);
  const [expandedEntry, setExpandedEntry] = useState<string | null>(null);

  const settings = useQuery({
    queryKey: ["finance-settings"],
    enabled: canView,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("finance_settings")
        .select("base_currency")
        .eq("singleton", true)
        .single();
      if (error) throw error;
      return data;
    },
  });

  const accounts = useQuery({
    queryKey: ["finance-accounts"],
    enabled: canView,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("finance_accounts")
        .select("id, account_code, name, account_type, is_active, is_system, is_cash_account")
        .order("account_code");
      if (error) throw error;
      return (data ?? []) as Account[];
    },
  });

  const entries = useQuery({
    queryKey: ["finance-journals"],
    enabled: canView,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("finance_journal_entries")
        .select(
          "id, journal_ref, entry_date, description, status, base_currency, base_total, source_type, source_id, created_by, created_at, review_note",
        )
        .order("created_at", { ascending: false })
        .limit(300);
      if (error) throw error;
      return data ?? [];
    },
  });

  const journalIds = (entries.data ?? []).map((entry) => entry.id);
  const journalLines = useQuery({
    queryKey: ["finance-journal-lines", journalIds.join(",")],
    enabled: canView && journalIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("finance_journal_lines")
        .select(
          "id, journal_id, line_number, account_id, description, currency, debit, credit, exchange_rate, base_debit, base_credit",
        )
        .in("journal_id", journalIds)
        .order("line_number");
      if (error) throw error;
      return data ?? [];
    },
  });

  const balances = useQuery({
    queryKey: ["finance-account-balances"],
    enabled: canView,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("finance_account_balances");
      if (error) throw error;
      return data ?? [];
    },
  });

  const cashBalances = useQuery({
    queryKey: ["finance-cash-available-balances"],
    enabled: canView,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("finance_cash_available_balances");
      if (error) throw error;
      return data ?? [];
    },
  });

  const createJournal = useMutation({
    mutationFn: async () => {
      if (!settings.data) throw new Error("Finance base currency is not available. Refresh before submitting.");
      const baseCurrency = settings.data.base_currency;
      const totals = calculateJournalTotals(lines, baseCurrency);
      if (totals.error) throw new Error(totals.error);
      if (!description.trim()) throw new Error("Journal description is required.");
      const journalLines = lines.map((line) => ({
        account_id: line.accountId,
        currency: line.currency,
        debit: Number(line.debit || 0),
        credit: Number(line.credit || 0),
        exchange_rate: Number(line.exchangeRate || (line.currency === baseCurrency ? "1" : "")),
      }));
      const { error } = await supabase.rpc("create_finance_journal", {
        _entry_date: entryDate,
        _description: description.trim(),
        _lines: journalLines,
        _source_key: journalSourceKey,
        _source_type: "manual",
        _source_id: null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Journal submitted for independent approval.");
      setJournalOpen(false);
      setLines(INITIAL_LINES);
      setDescription("");
      setJournalSourceKey(`manual:${crypto.randomUUID()}`);
      void qc.invalidateQueries({ queryKey: ["finance-journals"] });
      void qc.invalidateQueries({ queryKey: ["finance-account-balances"] });
      void qc.invalidateQueries({ queryKey: ["finance-approval-journals"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const saveAccount = useMutation({
    mutationFn: async () => {
      if (!session) throw new Error("Your session expired. Sign in again.");
      if (!/^[A-Z0-9._-]{2,30}$/i.test(accountCode.trim())) throw new Error("Account code must be 2–30 letters, numbers, dots, underscores or hyphens.");
      if (!accountName.trim()) throw new Error("Account name is required.");
      const values = { account_code: accountCode.trim().toUpperCase(), name: accountName.trim(),
        ...(editingAccount ? ((journalLines.data ?? []).some(line => line.account_id === editingAccount.id) ? {} : { account_type: accountType }) : { account_type: accountType, created_by: session.userId }),
        is_cash_account: accountType === "asset" && isCashAccount };
      const result = editingAccount
        ? await supabase.from("finance_accounts").update(values).eq("id", editingAccount.id)
        : await supabase.from("finance_accounts").insert(values);
      if (result.error) throw result.error;
    },
    onSuccess: () => {
      toast.success(editingAccount ? "Account updated." : "Account created.");
      setAccountCode(""); setAccountName(""); setIsCashAccount(false); setEditingAccount(null); setAccountOpen(false);
      void qc.invalidateQueries({ queryKey: ["finance-accounts"] });
      void qc.invalidateQueries({ queryKey: ["finance-account-balances"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const deleteAccount = useMutation({
    mutationFn: async (account: Account) => {
      if (account.is_system) throw new Error("System accounts cannot be deleted.");
      const { count, error: countError } = await supabase.from("finance_journal_lines").select("id", { count: "exact", head: true }).eq("account_id", account.id);
      if (countError) throw countError;
      if ((count ?? 0) > 0) throw new Error("This account has transaction history. Deactivate it instead of deleting it.");
      const { error } = await supabase.from("finance_accounts").delete().eq("id", account.id);
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Unused account deleted."); void qc.invalidateQueries({ queryKey: ["finance-accounts"] }); void qc.invalidateQueries({ queryKey: ["finance-account-balances"] }); },
    onError: (error: Error) => toast.error(error.message),
  });

  const setAccountActive = useMutation({
    mutationFn: async ({ account, active }: { account: Account; active: boolean }) => {
      const { error } = await supabase.from("finance_accounts").update({ is_active: active }).eq("id", account.id);
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Account status updated."); void qc.invalidateQueries({ queryKey: ["finance-accounts"] }); },
    onError: (error: Error) => toast.error(error.message),
  });

  const recordFunding = useMutation({
    mutationFn: async () => {
      if (!settings.data) throw new Error("Finance base currency is not available.");
      const amount = Number(fundingAmount);
      if (!Number.isFinite(amount) || amount <= 0 || Math.round(amount * 100) !== amount * 100) throw new Error("Enter a positive amount with no more than two decimal places.");
      const cashAccount = (accounts.data ?? []).find((account) => account.id === fundingCashAccountId && account.is_cash_account && account.account_type === "asset" && account.is_active);
      const sourceAccount = (accounts.data ?? []).find((account) => account.id === fundingSourceAccountId && ["equity", "liability", "income"].includes(account.account_type) && account.is_active);
      if (!cashAccount) throw new Error("Choose an active cash or bank account.");
      if (!sourceAccount) throw new Error("Choose the correct funding source account: owner capital, loan payable or revenue.");
      if (!fundingDescription.trim()) throw new Error("Add a description for this funding entry.");
      const { error } = await supabase.rpc("create_finance_journal", {
        _entry_date: fundingDate,
        _description: fundingDescription.trim(),
        _lines: [
          { account_id: cashAccount.id, currency: settings.data.base_currency, debit: amount, credit: 0, exchange_rate: 1 },
          { account_id: sourceAccount.id, currency: settings.data.base_currency, debit: 0, credit: amount, exchange_rate: 1 },
        ],
        _source_key: `funding:${crypto.randomUUID()}`,
        _source_type: "manual",
        _source_id: null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Funding entry submitted for independent approval. The cash balance updates after posting.");
      setFundingOpen(false);
      setFundingAmount("");
      setFundingDescription("");
      setFundingCashAccountId("");
      setFundingSourceAccountId("");
      void qc.invalidateQueries({ queryKey: ["finance-journals"] });
      void qc.invalidateQueries({ queryKey: ["finance-account-balances"] });
      void qc.invalidateQueries({ queryKey: ["finance-approval-journals"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const allocateRevenue = useMutation({
    mutationFn: async () => {
      if (!settings.data) throw new Error("Finance base currency is not available.");
      const source = (accounts.data ?? []).find(a => a.id === revenueAccountId && a.is_active && a.account_type === "income");
      if (!source) throw new Error("Choose an active revenue account.");
      if (!revenueDescription.trim()) throw new Error("Enter a revenue reference or description.");
      const valid = revenueAllocations.map(x => ({ account: (accounts.data ?? []).find(a => a.id === x.accountId && a.is_active && a.is_cash_account && a.account_type === "asset"), amount: Number(x.amount) }));
      if (valid.some(x => !x.account || !Number.isFinite(x.amount) || x.amount <= 0 || Math.round(x.amount * 100) !== x.amount * 100)) throw new Error("Every allocation needs an active cash/bank account and a positive amount.");
      const total = valid.reduce((sum, x) => sum + x.amount, 0);
      const seen = new Set<string>();
      if (valid.some(x => { const id=x.account!.id; if(seen.has(id)) return true; seen.add(id); return false; })) throw new Error("Use each cash/bank account only once in the allocation.");
      const journalLines = [...valid.map(x => ({ account_id: x.account!.id, currency: settings.data!.base_currency, debit: x.amount, credit: 0, exchange_rate: 1 })),
        { account_id: source.id, currency: settings.data.base_currency, debit: 0, credit: total, exchange_rate: 1 }];
      const { error } = await supabase.rpc("create_finance_journal", {
        _entry_date: revenueDate, _description: revenueDescription.trim(), _lines: journalLines,
        _source_key: `revenue-allocation:${crypto.randomUUID()}`, _source_type: "manual", _source_id: null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Revenue allocation submitted for independent approval. Available balances update after posting.");
      setRevenueAllocationOpen(false); setRevenueAccountId(""); setRevenueDescription(""); setRevenueAllocations([{ accountId: "", amount: "" }]);
      void qc.invalidateQueries({ queryKey: ["finance-journals"] }); void qc.invalidateQueries({ queryKey: ["finance-account-balances"] }); void qc.invalidateQueries({ queryKey: ["finance-approval-journals"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const reverseJournal = useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason: string }) => {
      const { error } = await supabase.rpc("reverse_finance_journal", {
        _journal_id: id,
        _reason: reason,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Reversal submitted for independent approval.");
      void qc.invalidateQueries({ queryKey: ["finance-journals"] });
      void qc.invalidateQueries({ queryKey: ["finance-journal-lines"] });
      void qc.invalidateQueries({ queryKey: ["finance-approval-journals"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  if (!canView) {
    return (
      <AppShell>
        <PageHeader title="General ledger" />
        <NoAccess module="Finance" />
      </AppShell>
    );
  }

  const baseCurrency = settings.data?.base_currency ?? "UGX";
  const totals = calculateJournalTotals(lines, baseCurrency);

  return (
    <AppShell>
      <PageHeader
        title="General ledger"
        description={`The accounting record of approved and posted transactions in ${baseCurrency}.`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" asChild><Link to="/finance">Finance overview</Link></Button>\n            <Button variant="outline" asChild><Link to="/finance/credit">Receivables & loans</Link></Button>
            <Button variant="outline" asChild><Link to="/finance/approvals">Approvals</Link></Button>
            {canConfigure ? <Button variant="outline" onClick={() => { setEditingAccount(null); setAccountCode(""); setAccountName(""); setAccountType("asset"); setIsCashAccount(false); setAccountOpen(true); }}>Add account</Button> : null}
            {canCreate ? <Button variant="outline" onClick={() => setRevenueAllocationOpen(true)}>Allocate revenue</Button> : null}
            {canCreate ? <Button variant="outline" onClick={() => setFundingOpen(true)}>Record funds</Button> : null}
            {canCreate ? (
              <Button disabled={settings.isLoading || settings.isError} onClick={() => setJournalOpen(true)}>
                New journal
              </Button>
            ) : null}
          </div>
        }
      />

      {settings.isError || accounts.isError || entries.isError || balances.isError ? (
        <p className="mb-4 rounded-md border border-destructive/40 p-3 text-sm text-destructive">
          Some accounting records could not be loaded. Refresh the page or contact Finance.
        </p>
      ) : null}
      <p className="mb-4 rounded-md border bg-muted/30 p-3 text-xs text-muted-foreground">
        Balances include posted journals only. Record ordinary company payments in Finance Operations and approve them in Finance Approvals. Approval posts the linked journal here automatically. Use New Journal for manual adjustments and corrections; pending entries never affect balances.
      </p>

      <div className="grid gap-5 xl:grid-cols-2">
        <Panel title="Chart of accounts">
          {accounts.isLoading || balances.isLoading ? (
            <p className="text-sm text-muted-foreground">Loading account balances…</p>
          ) : (accounts.data ?? []).length === 0 ? (
            <EmptyState title="No accounts configured" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-2 py-2">Code</th>
                    <th className="px-2 py-2">Account</th>
                    <th className="px-2 py-2">Type</th>
                    <th className="px-2 py-2 text-right">Balance / available</th>
                    <th className="px-2 py-2">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {(accounts.data ?? []).map((account) => {
                    const balance = balances.data?.find((item) => item.account_id === account.id);
                    const accountLines = (journalLines.data ?? []).filter(line => line.account_id === account.id);
                    const accountHistory = accountLines.map(line => ({ line, entry: (entries.data ?? []).find(e => e.id === line.journal_id) })).filter(x => x.entry?.status === "posted");
                    const hasHistory = accountLines.length > 0;
                    const isExpanded = expandedAccount === account.id;
                    return (
                      <>
                        <tr key={account.id} className="border-t">
                          <td className="px-2 py-2 font-mono text-xs">{account.account_code}</td>
                          <td className="px-2 py-2">
                            <button type="button" className="text-left font-medium hover:underline" onClick={() => setExpandedAccount(isExpanded ? null : account.id)}>{account.name}</button>
                            {!account.is_active ? <span className="ml-2 text-xs text-muted-foreground">Inactive</span> : null}
                            {account.is_cash_account ? <span className="ml-2 text-xs text-muted-foreground">Cash / bank</span> : null}
                          </td>
                          <td className="px-2 py-2 capitalize">{account.account_type}</td>
                          <td className="px-2 py-2 text-right font-semibold tabular-nums">{account.is_cash_account ? <><span className="block">{formatMoney(cashBalances.data?.find(item => item.account_id === account.id)?.available_balance ?? 0, baseCurrency)}</span><span className="block text-[10px] font-normal text-muted-foreground">Available after pending payments</span></> : formatMoney(balance?.balance ?? 0, balance?.base_currency ?? baseCurrency)}</td>
                          <td className="px-2 py-2">{canConfigure ? <div className="flex flex-wrap gap-1">
                            <Button size="sm" variant="outline" onClick={() => { setEditingAccount(account); setAccountCode(account.account_code); setAccountName(account.name); setAccountType(account.account_type as typeof accountType); setIsCashAccount(account.is_cash_account); setAccountOpen(true); }}>Edit</Button>
                            {!account.is_system ? <Button size="sm" variant="outline" onClick={() => setAccountActive.mutate({ account, active: !account.is_active })}>{account.is_active ? "Deactivate" : "Activate"}</Button> : null}
                            {!account.is_system && !hasHistory ? <Button size="sm" variant="destructive" disabled={deleteAccount.isPending} onClick={() => { if (window.confirm(`Permanently delete unused account ${account.account_code} · ${account.name}?`)) deleteAccount.mutate(account); }}>Delete</Button> : null}
                          </div> : null}</td>
                        </tr>
                        {isExpanded ? <tr key={account.id + "-history"}><td colSpan={5} className="bg-muted/20 px-3 py-3">
                          <p className="mb-2 text-xs font-semibold uppercase text-muted-foreground">Posted money movement and source</p>
                          {accountHistory.length === 0 ? <p className="text-xs text-muted-foreground">No posted movements found in the latest 300 journal entries.</p> : <div className="space-y-2">{accountHistory.map(({line,entry}) => {
                            const counterpart = (journalLines.data ?? []).filter(other => other.journal_id === line.journal_id && other.account_id !== account.id).map(other => accounts.data?.find(a => a.id === other.account_id)?.name ?? "Other account").join(", ");
                            return <div key={line.id} className="flex flex-wrap justify-between gap-2 border-b pb-2 text-xs"><span>{entry!.entry_date} · {entry!.description}<span className="block text-muted-foreground">Source / counterpart: {counterpart || "Not available"}</span></span><span className="font-medium tabular-nums">{line.base_debit > 0 ? "In " : "Out "}{formatMoney(line.base_debit > 0 ? line.base_debit : line.base_credit, baseCurrency)}</span></div>;
                          })}</div>}
                        </td></tr> : null}
                      </>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel title="Journal entries">
          {entries.isLoading ? (
            <p className="text-sm text-muted-foreground">Loading journals…</p>
          ) : (entries.data ?? []).length === 0 ? (
            <EmptyState
              title="No journal entries yet"
              hint="Create a balanced entry; it will remain outside account balances until another authorized user approves it."
            />
          ) : (
            <div className="space-y-2">
              {(entries.data ?? []).map((entry) => {
                const entryLines = (journalLines.data ?? []).filter((line) => line.journal_id === entry.id);
                const isExpanded = expandedEntry === entry.id;
                return (
                  <div key={entry.id} className="rounded-md border">
                    <button
                      type="button"
                      className="flex w-full flex-wrap items-center justify-between gap-3 p-3 text-left"
                      onClick={() => setExpandedEntry(isExpanded ? null : entry.id)}
                    >
                      <span>
                        <span className="block text-sm font-medium">{entry.journal_ref} · {entry.description}</span>
                        <span className="text-xs text-muted-foreground">
                          {formatDate(entry.entry_date)} · {entry.source_type ?? "manual"}
                        </span>
                      </span>
                      <span className="flex items-center gap-2">
                        <StatusPill value={entry.status} />
                        <span className="text-sm font-medium">{formatMoney(entry.base_total, entry.base_currency)}</span>
                      </span>
                    </button>
                    {isExpanded ? (
                      <div className="border-t p-3">
                        {entry.review_note ? (
                          <p className="mb-2 text-xs text-muted-foreground">Review note: {entry.review_note}</p>
                        ) : null}
                        <div className="space-y-1">
                          {entryLines.map((line) => {
                            const account = accounts.data?.find((item) => item.id === line.account_id);
                            return (
                              <div key={line.id} className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                                <span>{account ? `${account.account_code} · ${account.name}` : "Unknown account"}</span>
                                <span>{line.description ?? "—"}</span>
                                <span>Dr {formatMoney(line.debit, line.currency)}</span>
                                <span>Cr {formatMoney(line.credit, line.currency)}</span>
                              </div>
                            );
                          })}
                        </div>
                        {entry.status === "posted" && entry.source_type !== "reversal" && canCreate ? (
                          <Button
                            className="mt-3"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              const reason = window.prompt(`Why are you reversing ${entry.journal_ref}?`);
                              if (reason?.trim()) reverseJournal.mutate({ id: entry.id, reason: reason.trim() });
                            }}
                          >
                            Submit reversal
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </Panel>
      </div>

      <Dialog open={accountOpen} onOpenChange={(open) => { setAccountOpen(open); if (!open) setEditingAccount(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{editingAccount ? "Edit account" : "Add chart-of-account entry"}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1"><Label>Account code</Label><Input value={accountCode} onChange={(event) => setAccountCode(event.target.value)} /></div>
            <div className="space-y-1"><Label>Account name</Label><Input value={accountName} onChange={(event) => setAccountName(event.target.value)} /></div>
            <div className="space-y-1"><Label>Account type</Label>
              <Select value={accountType} disabled={!!editingAccount && (journalLines.data ?? []).some(line => line.account_id === editingAccount.id)} onValueChange={(value) => { setAccountType(value as typeof accountType); if (value !== "asset") setIsCashAccount(false); }}>
                <SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{ACCOUNT_TYPES.map((type) => <SelectItem key={type} value={type}>{type}</SelectItem>)}</SelectContent>
              </Select>
              {editingAccount && (journalLines.data ?? []).some(line => line.account_id === editingAccount.id) ? <p className="text-xs text-muted-foreground">Account type is locked because this account has transaction history.</p> : null}
            </div>
            {accountType === "asset" ? <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={isCashAccount} onChange={(event) => setIsCashAccount(event.target.checked)} /> Use as a cash / bank funding account</label> : null}
            <p className="text-xs text-muted-foreground">Opening funds must be recorded through a balanced entry with a source such as owner capital, loan payable or revenue. Only approved and posted entries count as available balance.</p>
            <Button className="w-full" disabled={saveAccount.isPending} onClick={() => saveAccount.mutate()}>{saveAccount.isPending ? "Saving…" : editingAccount ? "Save changes" : "Create account"}</Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={revenueAllocationOpen} onOpenChange={setRevenueAllocationOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Allocate received revenue</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">Record revenue already received and split it across one or more cash/bank accounts. The allocation must balance exactly and is subject to independent approval.</p>
            <div className="space-y-1"><Label>Revenue source account</Label><Select value={revenueAccountId} onValueChange={setRevenueAccountId}><SelectTrigger><SelectValue placeholder="Choose income account" /></SelectTrigger><SelectContent>{(accounts.data ?? []).filter(a => a.is_active && a.account_type === "income").map(a => <SelectItem key={a.id} value={a.id}>{a.account_code} · {a.name}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-1"><Label>Date received</Label><Input type="date" value={revenueDate} onChange={e => setRevenueDate(e.target.value)} /></div>
            <div className="space-y-1"><Label>Description / reference</Label><Input value={revenueDescription} onChange={e => setRevenueDescription(e.target.value)} placeholder="e.g. Property brokerage commission received" /></div>
            <div className="space-y-2"><div className="flex items-center justify-between"><Label>Allocate money into</Label><Button size="sm" variant="outline" onClick={() => setRevenueAllocations(rows => [...rows,{accountId:"",amount:""}])}>Add allocation</Button></div>
              {revenueAllocations.map((row,index) => <div key={index} className="grid grid-cols-[1fr_120px_auto] items-end gap-2">
                <div className="space-y-1"><Label>Cash / bank account</Label><Select value={row.accountId} onValueChange={value => setRevenueAllocations(rows => rows.map((r,i)=>i===index?{...r,accountId:value}:r))}><SelectTrigger><SelectValue placeholder="Choose account" /></SelectTrigger><SelectContent>{(accounts.data ?? []).filter(a => a.is_active && a.is_cash_account && a.account_type === "asset").map(a => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}</SelectContent></Select></div>
                <div className="space-y-1"><Label>Amount</Label><Input type="number" min="0.01" step="0.01" value={row.amount} onChange={e => setRevenueAllocations(rows => rows.map((r,i)=>i===index?{...r,amount:e.target.value}:r))} /></div>
                <Button size="sm" variant="ghost" disabled={revenueAllocations.length===1} onClick={() => setRevenueAllocations(rows => rows.filter((_,i)=>i!==index))}>Remove</Button>
              </div>)}
            </div>
            <p className="text-sm font-semibold">Total allocated: {formatMoney(revenueAllocations.reduce((sum,row)=>sum+(Number(row.amount)||0),0),baseCurrency)}</p>
            <Button className="w-full" disabled={allocateRevenue.isPending || !revenueAccountId || !revenueDescription.trim() || revenueAllocations.some(row=>!row.accountId || !(Number(row.amount)>0))} onClick={() => allocateRevenue.mutate()}>{allocateRevenue.isPending ? "Submitting…" : "Submit revenue allocation"}</Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={fundingOpen} onOpenChange={setFundingOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Record funds received</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">Record money that has actually entered the company. Choose the cash/bank account receiving it and the accounting source. This creates a balanced journal and requires independent approval before the balance changes.</p>
            <div className="space-y-1"><Label>Money received into</Label><Select value={fundingCashAccountId} onValueChange={setFundingCashAccountId}><SelectTrigger><SelectValue placeholder="Choose cash or bank account" /></SelectTrigger><SelectContent>{(accounts.data ?? []).filter((a) => a.is_active && a.is_cash_account && a.account_type === "asset").map((a) => <SelectItem key={a.id} value={a.id}>{a.account_code} · {a.name}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-1"><Label>Where did the money come from?</Label><Select value={fundingSourceAccountId} onValueChange={setFundingSourceAccountId}><SelectTrigger><SelectValue placeholder="Owner investment, loan or revenue" /></SelectTrigger><SelectContent>{(accounts.data ?? []).filter((a) => a.is_active && ["equity","liability","income"].includes(a.account_type)).map((a) => <SelectItem key={a.id} value={a.id}>{a.account_code} · {a.name} ({a.account_type})</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-1"><Label>Amount ({settings.data?.base_currency ?? "UGX"})</Label><Input type="number" min="0.01" step="0.01" value={fundingAmount} onChange={(event) => setFundingAmount(event.target.value)} /></div>
            <div className="space-y-1"><Label>Date received</Label><Input type="date" value={fundingDate} onChange={(event) => setFundingDate(event.target.value)} /></div>
            <div className="space-y-1"><Label>Description / reference</Label><Input value={fundingDescription} onChange={(event) => setFundingDescription(event.target.value)} placeholder="e.g. Founder capital injection" /></div>
            <Button className="w-full" disabled={recordFunding.isPending || !fundingCashAccountId || !fundingSourceAccountId || !fundingAmount || !fundingDescription.trim()} onClick={() => recordFunding.mutate()}>{recordFunding.isPending ? "Submitting…" : "Submit funds for approval"}</Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={journalOpen} onOpenChange={setJournalOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-5xl">
          <DialogHeader><DialogTitle>New balanced journal</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Entry date</Label>
                <Input type="date" value={entryDate} onChange={(event) => setEntryDate(event.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>Description</Label>
                <Input value={description} onChange={(event) => setDescription(event.target.value)} />
              </div>
            </div>
            <div className="space-y-3">
              {lines.map((line, index) => (
                <div key={index} className="grid gap-2 rounded-md border p-3 sm:grid-cols-6">
                  <div className="space-y-1 sm:col-span-2">
                    <Label>Account</Label>
                    <Select
                      value={line.accountId}
                      onValueChange={(value) => setLines((current) => current.map((item, i) => i === index ? { ...item, accountId: value } : item))}
                    >
                      <SelectTrigger><SelectValue placeholder="Select account" /></SelectTrigger>
                      <SelectContent>
                        {(accounts.data ?? []).filter((account) => account.is_active).map((account) => (
                          <SelectItem key={account.id} value={account.id}>
                            {account.account_code} · {account.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label>Currency</Label>
                    <Select
                      value={line.currency}
                      onValueChange={(value) => setLines((current) => current.map((item, i) => i === index ? { ...item, currency: value, exchangeRate: value === baseCurrency ? "1" : "" } : item))}
                    >
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>{CURRENCIES.map((code) => <SelectItem key={code} value={code}>{code}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label>Debit</Label>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={line.debit}
                      onChange={(event) => setLines((current) => current.map((item, i) => i === index ? { ...item, debit: event.target.value, credit: event.target.value ? "" : item.credit } : item))}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Credit</Label>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={line.credit}
                      onChange={(event) => setLines((current) => current.map((item, i) => i === index ? { ...item, credit: event.target.value, debit: event.target.value ? "" : item.debit } : item))}
                    />
                  </div>
                  {line.currency !== baseCurrency ? (
                    <div className="space-y-1">
                      <Label>Rate to {baseCurrency}</Label>
                      <Input
                        type="number"
                        min="0"
                        step="0.00000001"
                        value={line.exchangeRate}
                        onChange={(event) => setLines((current) => current.map((item, i) => i === index ? { ...item, exchangeRate: event.target.value } : item))}
                      />
                    </div>
                  ) : null}
                  {lines.length > 2 ? (
                    <Button
                      className="sm:col-span-full sm:justify-self-end"
                      size="sm"
                      variant="ghost"
                      onClick={() => setLines((current) => current.filter((_, i) => i !== index))}
                    >
                      Remove line
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Button
                type="button"
                variant="outline"
                disabled={lines.length >= 200}
                onClick={() => setLines((current) => [...current, { accountId: "", currency: baseCurrency, debit: "", credit: "", exchangeRate: "1" }])}
              >
                Add line{lines.length >= 200 ? " (limit reached)" : ""}
              </Button>
              <p className={`text-sm ${totals.error ? "text-destructive" : "text-muted-foreground"}`}>
                Dr {formatMoney(totals.baseDebits, baseCurrency)} · Cr {formatMoney(totals.baseCredits, baseCurrency)}
                {totals.error ? ` · ${totals.error}` : " · Balanced"}
              </p>
            </div>
            <p className="text-xs text-muted-foreground">
              Exchange rates are stored with each line. Submission is not posting: a different authorized reviewer must approve it.
            </p>
            <Button
              className="w-full"
              disabled={createJournal.isPending || !totals.balanced || !description.trim()}
              onClick={() => createJournal.mutate()}
            >
              Submit journal for approval
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}
