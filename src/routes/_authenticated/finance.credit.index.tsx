import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { AppShell, PageHeader } from "@/components/AppShell";
import { useSession } from "@/hooks/useSession";
import { allows } from "@/lib/rbac";
import { NoAccess, Panel, StatusPill, EmptyState } from "@/components/records";
import { CURRENCIES, formatDate, formatMoney } from "@/lib/records";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export const Route = createFileRoute("/_authenticated/finance/credit/")({
  head: () => ({ meta: [{ title: "Receivables, Loans & Forecast — Kalexi Brokerage" }, { name: "robots", content: "noindex" }] }),
  component: FinanceCreditPage,
});

const today = () => new Date().toISOString().slice(0, 10);
type Account = { id: string; account_code: string; name: string; account_type: string; is_active: boolean; is_cash_account: boolean };
type Receivable = { id: string; receivable_ref: string; debtor_name: string; receivable_type: string; description: string | null; opened_on: string; due_on: string | null; original_amount: number; amount_received: number; currency: string; status: string; journal_entry_id: string | null };
type Loan = { id: string; loan_ref: string; borrower_name: string; borrower_type: string; description: string | null; issued_on: string; due_on: string | null; principal_amount: number; amount_repaid: number; currency: string; status: string; journal_entry_id: string | null };
type Forecast = { id: string; forecast_ref: string; direction: string; confidence: string; description: string; counterparty: string | null; amount: number; currency: string; expected_on: string; status: string };

function FinanceCreditPage() {
  const { data: session } = useSession();
  const access = session?.access;
  const qc = useQueryClient();
  const canView = allows(access, "finance.view");
  const canCreate = allows(access, "finance.create");
  const canEdit = allows(access, "finance.edit");
  const [tab, setTab] = useState("receivables");
  const [receivableOpen, setReceivableOpen] = useState(false);
  const [loanOpen, setLoanOpen] = useState(false);
  const [forecastOpen, setForecastOpen] = useState(false);
  const [paymentTarget, setPaymentTarget] = useState<{ kind: "receivable" | "loan"; id: string; name: string; outstanding: number } | null>(null);
  const [payment, setPayment] = useState({ amount: "", paidOn: today(), cashAccountId: "", method: "bank_transfer", reference: "" });
  const [receivable, setReceivable] = useState({ name: "", type: "customer", description: "", openedOn: today(), dueOn: "", amount: "", assetAccountId: "", incomeAccountId: "" });
  const [loan, setLoan] = useState({ name: "", type: "employee", description: "", issuedOn: today(), dueOn: "", amount: "", assetAccountId: "", cashAccountId: "" });
  const [forecast, setForecast] = useState({ direction: "incoming", confidence: "probable", description: "", counterparty: "", amount: "", currency: "UGX", expectedOn: today() });

  const settings = useQuery({ queryKey: ["finance-settings"], enabled: canView, queryFn: async () => {
    const { data, error } = await supabase.from("finance_settings").select("base_currency").eq("singleton", true).single();
    if (error) throw error; return data;
  }});
  const accounts = useQuery({ queryKey: ["finance-credit-accounts"], enabled: canView, queryFn: async () => {
    const { data, error } = await supabase.from("finance_accounts").select("id,account_code,name,account_type,is_active,is_cash_account").eq("is_active", true).order("account_code");
    if (error) throw error; return (data ?? []) as Account[];
  }});
  const receivables = useQuery({ queryKey: ["finance-receivables"], enabled: canView, queryFn: async () => {
    const { data, error } = await supabase.from("finance_receivables").select("id,receivable_ref,debtor_name,receivable_type,description,opened_on,due_on,original_amount,amount_received,currency,status,journal_entry_id").order("created_at", { ascending: false }).limit(500);
    if (error) throw error; return (data ?? []) as Receivable[];
  }});
  const loans = useQuery({ queryKey: ["finance-loans"], enabled: canView, queryFn: async () => {
    const { data, error } = await supabase.from("finance_loans").select("id,loan_ref,borrower_name,borrower_type,description,issued_on,due_on,principal_amount,amount_repaid,currency,status,journal_entry_id").order("created_at", { ascending: false }).limit(500);
    if (error) throw error; return (data ?? []) as Loan[];
  }});
  const forecasts = useQuery({ queryKey: ["finance-cash-forecasts"], enabled: canView, queryFn: async () => {
    const { data, error } = await supabase.from("finance_cash_forecasts").select("id,forecast_ref,direction,confidence,description,counterparty,amount,currency,expected_on,status").order("expected_on").limit(500);
    if (error) throw error; return (data ?? []) as Forecast[];
  }});

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["finance-receivables"] });
    void qc.invalidateQueries({ queryKey: ["finance-loans"] });
    void qc.invalidateQueries({ queryKey: ["finance-cash-forecasts"] });
    void qc.invalidateQueries({ queryKey: ["finance-account-balances"] });
    void qc.invalidateQueries({ queryKey: ["finance-cash-available-balances"] });
    void qc.invalidateQueries({ queryKey: ["finance-journals"] });
  };
  const createReceivable = useMutation({ mutationFn: async () => {
    const { error } = await supabase.rpc("create_finance_receivable", {
      _debtor_name: receivable.name.trim(), _receivable_type: receivable.type, _description: receivable.description.trim(),
      _opened_on: receivable.openedOn, _due_on: receivable.dueOn || null, _amount: Number(receivable.amount),
      _currency: settings.data?.base_currency ?? "UGX", _receivable_account_id: receivable.assetAccountId, _income_account_id: receivable.incomeAccountId,
    }); if (error) throw error;
  }, onSuccess: () => { toast.success("Receivable recorded and journal submitted for independent approval."); setReceivableOpen(false); setReceivable({ name:"",type:"customer",description:"",openedOn:today(),dueOn:"",amount:"",assetAccountId:"",incomeAccountId:"" }); refresh(); }, onError: (e: Error) => toast.error(e.message) });
  const createLoan = useMutation({ mutationFn: async () => {
    const { error } = await supabase.rpc("create_finance_loan", {
      _borrower_name: loan.name.trim(), _borrower_type: loan.type, _description: loan.description.trim(),
      _issued_on: loan.issuedOn, _due_on: loan.dueOn || null, _amount: Number(loan.amount),
      _currency: settings.data?.base_currency ?? "UGX", _receivable_account_id: loan.assetAccountId, _cash_account_id: loan.cashAccountId,
    }); if (error) throw error;
  }, onSuccess: () => { toast.success("Loan/advance recorded. Cash and receivable journal submitted for approval."); setLoanOpen(false); setLoan({ name:"",type:"employee",description:"",issuedOn:today(),dueOn:"",amount:"",assetAccountId:"",cashAccountId:"" }); refresh(); }, onError: (e: Error) => toast.error(e.message) });
  const recordPayment = useMutation({ mutationFn: async () => {
    if (!paymentTarget) throw new Error("Select a receivable or loan first.");
    const args = { _amount: Number(payment.amount), _paid_on: payment.paidOn, _cash_account_id: payment.cashAccountId, _payment_method: payment.method, _payment_reference: payment.reference.trim() };
    const result = paymentTarget.kind === "receivable"
      ? await supabase.rpc("record_finance_receivable_payment", { _receivable_id: paymentTarget.id, ...args })
      : await supabase.rpc("record_finance_loan_repayment", { _loan_id: paymentTarget.id, ...args });
    if (result.error) throw result.error;
  }, onSuccess: () => { toast.success("Payment recorded and journal submitted for approval. Outstanding balances update only after posting."); setPaymentTarget(null); setPayment({ amount:"",paidOn:today(),cashAccountId:"",method:"bank_transfer",reference:"" }); refresh(); }, onError: (e: Error) => toast.error(e.message) });
  const createForecast = useMutation({ mutationFn: async () => {
    if (!session) throw new Error("Your session expired. Sign in again.");
    const { error } = await supabase.from("finance_cash_forecasts").insert({
      direction: forecast.direction, confidence: forecast.confidence, description: forecast.description.trim(),
      counterparty: forecast.counterparty.trim() || null, amount: Number(forecast.amount), currency: forecast.currency,
      expected_on: forecast.expectedOn, created_by: session.userId,
    }); if (error) throw error;
  }, onSuccess: () => { toast.success("Cash forecast added. It is not counted as actual cash."); setForecastOpen(false); setForecast({ direction:"incoming",confidence:"probable",description:"",counterparty:"",amount:"",currency:settings.data?.base_currency ?? "UGX",expectedOn:today() }); refresh(); }, onError: (e: Error) => toast.error(e.message) });
  const updateForecast = useMutation({ mutationFn: async ({ id, status }: { id: string; status: string }) => {
    const { error } = await supabase.from("finance_cash_forecasts").update({ status, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) throw error;
  }, onSuccess: () => { toast.success("Forecast status updated."); refresh(); }, onError: (e: Error) => toast.error(e.message) });

  if (!canView) return <AppShell><PageHeader title="Receivables, loans & forecasts" /><NoAccess module="Finance" /></AppShell>;

  const base = settings.data?.base_currency ?? "UGX";
  const openReceivables = (receivables.data ?? []).filter(r => ["open","partially_paid","overdue"].includes(r.status));
  const openLoans = (loans.data ?? []).filter(l => ["active","partially_repaid","overdue"].includes(l.status));
  const outstandingReceivables = openReceivables.reduce((sum,r) => sum + Math.max(0,Number(r.original_amount)-Number(r.amount_received)),0);
  const outstandingLoans = openLoans.reduce((sum,l) => sum + Math.max(0,Number(l.principal_amount)-Number(l.amount_repaid)),0);
  const forecastTotal = (direction: string, confidence?: string) => (forecasts.data ?? []).filter(f => f.status==="open" && f.direction===direction && (!confidence || f.confidence===confidence) && f.currency===base).reduce((sum,f)=>sum+Number(f.amount),0);
  const cashAccounts = (accounts.data ?? []).filter(a => a.is_cash_account && a.account_type==="asset");
  const assetAccounts = (accounts.data ?? []).filter(a => a.account_type==="asset" && !a.is_cash_account);
  const incomeAccounts = (accounts.data ?? []).filter(a => a.account_type==="income");

  const openPayment = (kind: "receivable" | "loan", id: string, name: string, outstanding: number) => {
    setPayment({ amount:"",paidOn:today(),cashAccountId:"",method:"bank_transfer",reference:"" });
    setPaymentTarget({ kind,id,name,outstanding });
  };

  return <AppShell>
    <PageHeader title="Receivables, loans & cash forecasts" description="Track money owed to Kalexi, advances issued and expected cash movements without mixing forecasts with actual balances."
      actions={<div className="flex flex-wrap gap-2"><Button variant="outline" asChild><Link to="/finance">Finance overview</Link></Button><Button variant="outline" asChild><Link to="/finance/ledger">General ledger</Link></Button><Button variant="outline" asChild><Link to="/finance/operations">Finance operations</Link></Button></div>} />
    <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Panel title="Outstanding receivables"><p className="text-2xl font-semibold tabular-nums">{formatMoney(outstandingReceivables,base)}</p><p className="text-xs text-muted-foreground">{openReceivables.length} open records · pending journals excluded</p></Panel>
      <Panel title="Loans & advances outstanding"><p className="text-2xl font-semibold tabular-nums">{formatMoney(outstandingLoans,base)}</p><p className="text-xs text-muted-foreground">{openLoans.length} active records · not expenses</p></Panel>
      <Panel title="Expected incoming"><p className="text-2xl font-semibold tabular-nums">{formatMoney(forecastTotal("incoming"),base)}</p><p className="text-xs text-muted-foreground">Open forecasts in {base}</p></Panel>
      <Panel title="Expected outgoing"><p className="text-2xl font-semibold tabular-nums">{formatMoney(forecastTotal("outgoing"),base)}</p><p className="text-xs text-muted-foreground">Open forecasts in {base}</p></Panel>
    </div>
    <div className="mb-4 rounded-lg border bg-muted/30 p-3 text-sm text-muted-foreground">
      Receivables and loans are recognized through balanced journals. Every new record and repayment requires independent approval. Balances change only after the linked journal is posted. Forecasts are planning estimates, never cash.
    </div>
    <Tabs value={tab} onValueChange={setTab}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabsList><TabsTrigger value="receivables">Receivables</TabsTrigger><TabsTrigger value="loans">Loans & advances</TabsTrigger><TabsTrigger value="forecasts">Cash forecast</TabsTrigger></TabsList>
        {canCreate ? <div className="flex flex-wrap gap-2">
          {tab==="receivables" ? <Button onClick={()=>setReceivableOpen(true)}>New receivable</Button> : null}
          {tab==="loans" ? <Button onClick={()=>setLoanOpen(true)}>Issue loan / advance</Button> : null}
          {tab==="forecasts" ? <Button onClick={()=>setForecastOpen(true)}>Add forecast</Button> : null}
        </div> : null}
      </div>
      <TabsContent value="receivables">
        <Panel title="Money owed to Kalexi" description="Invoices or service amounts expected from customers and other debtors.">
          {receivables.isLoading ? <p className="text-sm text-muted-foreground">Loading receivables…</p> : (receivables.data ?? []).length===0 ? <EmptyState title="No receivables recorded" description="Add an amount owed to Kalexi to start tracking it." /> : <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="p-2">Reference / debtor</th><th className="p-2">Due</th><th className="p-2 text-right">Original</th><th className="p-2 text-right">Received</th><th className="p-2 text-right">Outstanding</th><th className="p-2">Status</th><th className="p-2">Action</th></tr></thead><tbody>{(receivables.data ?? []).map(r=>{const due=Math.max(0,Number(r.original_amount)-Number(r.amount_received));return <tr key={r.id} className="border-b"><td className="p-2"><div className="font-medium">{r.debtor_name}</div><div className="text-xs text-muted-foreground">{r.receivable_ref} · {r.receivable_type}</div>{r.description ? <div className="text-xs text-muted-foreground">{r.description}</div>:null}</td><td className="p-2">{r.due_on ? formatDate(r.due_on) : "—"}</td><td className="p-2 text-right tabular-nums">{formatMoney(r.original_amount,r.currency)}</td><td className="p-2 text-right tabular-nums">{formatMoney(r.amount_received,r.currency)}</td><td className="p-2 text-right font-semibold tabular-nums">{formatMoney(due,r.currency)}</td><td className="p-2"><StatusPill status={r.status==="open" && r.due_on && r.due_on<today() ? "overdue" : r.status} /></td><td className="p-2">{canCreate && due>0 && ["open","partially_paid","overdue"].includes(r.status) ? <Button size="sm" variant="outline" onClick={()=>openPayment("receivable",r.id,r.debtor_name,due)}>Record payment</Button> : r.status==="pending_approval" ? <span className="text-xs text-muted-foreground">Awaiting approval</span> : "—"}</td></tr>})}</tbody></table></div>}
        </Panel>
      </TabsContent>
      <TabsContent value="loans">
        <Panel title="Loans and staff advances" description="Money issued by Kalexi remains an asset until repaid or formally written off.">
          {loans.isLoading ? <p className="text-sm text-muted-foreground">Loading loans…</p> : (loans.data ?? []).length===0 ? <EmptyState title="No loans or advances recorded" description="Record a loan or advance when company money is issued." /> : <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="p-2">Reference / borrower</th><th className="p-2">Due</th><th className="p-2 text-right">Principal</th><th className="p-2 text-right">Repaid</th><th className="p-2 text-right">Outstanding</th><th className="p-2">Status</th><th className="p-2">Action</th></tr></thead><tbody>{(loans.data ?? []).map(l=>{const due=Math.max(0,Number(l.principal_amount)-Number(l.amount_repaid));return <tr key={l.id} className="border-b"><td className="p-2"><div className="font-medium">{l.borrower_name}</div><div className="text-xs text-muted-foreground">{l.loan_ref} · {l.borrower_type}</div>{l.description ? <div className="text-xs text-muted-foreground">{l.description}</div>:null}</td><td className="p-2">{l.due_on ? formatDate(l.due_on) : "—"}</td><td className="p-2 text-right tabular-nums">{formatMoney(l.principal_amount,l.currency)}</td><td className="p-2 text-right tabular-nums">{formatMoney(l.amount_repaid,l.currency)}</td><td className="p-2 text-right font-semibold tabular-nums">{formatMoney(due,l.currency)}</td><td className="p-2"><StatusPill status={l.status==="active" && l.due_on && l.due_on<today() ? "overdue" : l.status} /></td><td className="p-2">{canCreate && due>0 && ["active","partially_repaid","overdue"].includes(l.status) ? <Button size="sm" variant="outline" onClick={()=>openPayment("loan",l.id,l.borrower_name,due)}>Record repayment</Button> : l.status==="pending_approval" ? <span className="text-xs text-muted-foreground">Awaiting approval</span> : "—"}</td></tr>})}</tbody></table></div>}
        </Panel>
      </TabsContent>
      <TabsContent value="forecasts">
        <Panel title="Expected cash movements" description="Use confidence levels to avoid treating uncertain money as guaranteed.">
          <div className="mb-3 flex flex-wrap gap-4 text-xs text-muted-foreground"><span>Confirmed: {formatMoney(forecastTotal("incoming","confirmed"),base)}</span><span>Probable: {formatMoney(forecastTotal("incoming","probable"),base)}</span><span>Speculative: {formatMoney(forecastTotal("incoming","speculative"),base)}</span></div>
          {forecasts.isLoading ? <p className="text-sm text-muted-foreground">Loading forecasts…</p> : (forecasts.data ?? []).length===0 ? <EmptyState title="No cash forecasts" description="Add expected receipts and obligations to plan future cash flow." /> : <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="p-2">Expected date</th><th className="p-2">Description</th><th className="p-2">Direction</th><th className="p-2">Confidence</th><th className="p-2 text-right">Amount</th><th className="p-2">Status</th><th className="p-2">Action</th></tr></thead><tbody>{(forecasts.data ?? []).map(f=><tr key={f.id} className="border-b"><td className="p-2">{formatDate(f.expected_on)}</td><td className="p-2"><div className="font-medium">{f.description}</div><div className="text-xs text-muted-foreground">{f.forecast_ref}{f.counterparty ? " · "+f.counterparty : ""}</div></td><td className="p-2 capitalize">{f.direction}</td><td className="p-2 capitalize">{f.confidence}</td><td className="p-2 text-right tabular-nums">{formatMoney(f.amount,f.currency)}</td><td className="p-2"><StatusPill status={f.status} /></td><td className="p-2">{canEdit && f.status==="open" ? <div className="flex gap-1"><Button size="sm" variant="outline" onClick={()=>updateForecast.mutate({id:f.id,status:"realized"})}>Realized</Button><Button size="sm" variant="ghost" onClick={()=>updateForecast.mutate({id:f.id,status:"cancelled"})}>Cancel</Button></div> : "—"}</td></tr>)}</tbody></table></div>}
        </Panel>
      </TabsContent>
    </Tabs>

    <Dialog open={receivableOpen} onOpenChange={setReceivableOpen}><DialogContent className="max-h-[90vh] overflow-y-auto"><DialogHeader><DialogTitle>Record money owed to Kalexi</DialogTitle></DialogHeader><div className="space-y-3">
      <div><Label>Customer / debtor</Label><Input value={receivable.name} onChange={e=>setReceivable(s=>({...s,name:e.target.value}))} /></div>
      <div><Label>Type</Label><Select value={receivable.type} onValueChange={v=>setReceivable(s=>({...s,type:v}))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{["customer","service","commission","rent","other"].map(v=><SelectItem key={v} value={v}>{v}</SelectItem>)}</SelectContent></Select></div>
      <div><Label>Description</Label><Textarea value={receivable.description} onChange={e=>setReceivable(s=>({...s,description:e.target.value}))} /></div>
      <div className="grid grid-cols-2 gap-2"><div><Label>Amount ({base})</Label><Input type="number" min="0.01" step="0.01" value={receivable.amount} onChange={e=>setReceivable(s=>({...s,amount:e.target.value}))} /></div><div><Label>Opened on</Label><Input type="date" value={receivable.openedOn} onChange={e=>setReceivable(s=>({...s,openedOn:e.target.value}))} /></div></div>
      <div><Label>Due date</Label><Input type="date" value={receivable.dueOn} onChange={e=>setReceivable(s=>({...s,dueOn:e.target.value}))} /></div>
      <div><Label>Receivables asset account</Label><Select value={receivable.assetAccountId} onValueChange={v=>setReceivable(s=>({...s,assetAccountId:v}))}><SelectTrigger><SelectValue placeholder="Choose accounts receivable" /></SelectTrigger><SelectContent>{assetAccounts.map(a=><SelectItem key={a.id} value={a.id}>{a.account_code} · {a.name}</SelectItem>)}</SelectContent></Select></div>
      <div><Label>Income account</Label><Select value={receivable.incomeAccountId} onValueChange={v=>setReceivable(s=>({...s,incomeAccountId:v}))}><SelectTrigger><SelectValue placeholder="Choose income account" /></SelectTrigger><SelectContent>{incomeAccounts.map(a=><SelectItem key={a.id} value={a.id}>{a.account_code} · {a.name}</SelectItem>)}</SelectContent></Select></div>
      <p className="text-xs text-muted-foreground">This creates a balanced receivable journal. The amount will not be treated as cash or posted revenue until independently approved.</p>
      <Button className="w-full" disabled={createReceivable.isPending || !receivable.name.trim() || !(Number(receivable.amount)>0) || !receivable.assetAccountId || !receivable.incomeAccountId} onClick={()=>createReceivable.mutate()}>{createReceivable.isPending?"Submitting…":"Submit receivable for approval"}</Button>
    </div></DialogContent></Dialog>

    <Dialog open={loanOpen} onOpenChange={setLoanOpen}><DialogContent className="max-h-[90vh] overflow-y-auto"><DialogHeader><DialogTitle>Issue a loan or advance</DialogTitle></DialogHeader><div className="space-y-3">
      <div><Label>Borrower</Label><Input value={loan.name} onChange={e=>setLoan(s=>({...s,name:e.target.value}))} /></div>
      <div><Label>Borrower type</Label><Select value={loan.type} onValueChange={v=>setLoan(s=>({...s,type:v}))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{["employee","agent","customer","other"].map(v=><SelectItem key={v} value={v}>{v}</SelectItem>)}</SelectContent></Select></div>
      <div><Label>Description / purpose</Label><Textarea value={loan.description} onChange={e=>setLoan(s=>({...s,description:e.target.value}))} /></div>
      <div className="grid grid-cols-2 gap-2"><div><Label>Principal ({base})</Label><Input type="number" min="0.01" step="0.01" value={loan.amount} onChange={e=>setLoan(s=>({...s,amount:e.target.value}))} /></div><div><Label>Issued on</Label><Input type="date" value={loan.issuedOn} onChange={e=>setLoan(s=>({...s,issuedOn:e.target.value}))} /></div></div>
      <div><Label>Due date</Label><Input type="date" value={loan.dueOn} onChange={e=>setLoan(s=>({...s,dueOn:e.target.value}))} /></div>
      <div><Label>Loans / advances asset account</Label><Select value={loan.assetAccountId} onValueChange={v=>setLoan(s=>({...s,assetAccountId:v}))}><SelectTrigger><SelectValue placeholder="Choose loans receivable" /></SelectTrigger><SelectContent>{assetAccounts.map(a=><SelectItem key={a.id} value={a.id}>{a.account_code} · {a.name}</SelectItem>)}</SelectContent></Select></div>
      <div><Label>Pay from cash / bank account</Label><Select value={loan.cashAccountId} onValueChange={v=>setLoan(s=>({...s,cashAccountId:v}))}><SelectTrigger><SelectValue placeholder="Choose funding account" /></SelectTrigger><SelectContent>{cashAccounts.map(a=><SelectItem key={a.id} value={a.id}>{a.account_code} · {a.name}</SelectItem>)}</SelectContent></Select></div>
      <p className="text-xs text-muted-foreground">A loan is an asset owed back to Kalexi, not an expense. Available funds are checked before submission. The journal requires independent approval.</p>
      <Button className="w-full" disabled={createLoan.isPending || !loan.name.trim() || !(Number(loan.amount)>0) || !loan.assetAccountId || !loan.cashAccountId} onClick={()=>createLoan.mutate()}>{createLoan.isPending?"Submitting…":"Submit loan for approval"}</Button>
    </div></DialogContent></Dialog>

    <Dialog open={!!paymentTarget} onOpenChange={open=>{if(!open)setPaymentTarget(null);}}><DialogContent><DialogHeader><DialogTitle>{paymentTarget?.kind==="loan"?"Record loan repayment":"Record receivable payment"}</DialogTitle></DialogHeader><div className="space-y-3">
      <p className="text-sm text-muted-foreground">{paymentTarget?.name} · Outstanding {formatMoney(paymentTarget?.outstanding ?? 0,base)}</p>
      <div><Label>Amount ({base})</Label><Input type="number" min="0.01" max={paymentTarget?.outstanding} step="0.01" value={payment.amount} onChange={e=>setPayment(s=>({...s,amount:e.target.value}))} /></div>
      <div><Label>Date received</Label><Input type="date" value={payment.paidOn} onChange={e=>setPayment(s=>({...s,paidOn:e.target.value}))} /></div>
      <div><Label>Received into</Label><Select value={payment.cashAccountId} onValueChange={v=>setPayment(s=>({...s,cashAccountId:v}))}><SelectTrigger><SelectValue placeholder="Choose cash or bank account" /></SelectTrigger><SelectContent>{cashAccounts.map(a=><SelectItem key={a.id} value={a.id}>{a.account_code} · {a.name}</SelectItem>)}</SelectContent></Select></div>
      <div><Label>Payment method</Label><Select value={payment.method} onValueChange={v=>setPayment(s=>({...s,method:v}))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{["cash","mobile_money","bank_transfer","cheque","card","other"].map(v=><SelectItem key={v} value={v}>{v.replace("_"," ")}</SelectItem>)}</SelectContent></Select></div>
      <div><Label>Payment reference</Label><Input value={payment.reference} onChange={e=>setPayment(s=>({...s,reference:e.target.value}))} placeholder="Receipt / bank / mobile money reference" /></div>
      <p className="text-xs text-muted-foreground">Repayments are not counted until their journal is approved and posted. Pending repayments are reserved against the outstanding balance to prevent over-allocation.</p>
      <Button className="w-full" disabled={recordPayment.isPending || !(Number(payment.amount)>0) || Number(payment.amount)>(paymentTarget?.outstanding ?? 0) || !payment.cashAccountId || payment.reference.trim().length<2} onClick={()=>recordPayment.mutate()}>{recordPayment.isPending?"Submitting…":"Submit payment for approval"}</Button>
    </div></DialogContent></Dialog>

    <Dialog open={forecastOpen} onOpenChange={setForecastOpen}><DialogContent><DialogHeader><DialogTitle>Add cash-flow forecast</DialogTitle></DialogHeader><div className="space-y-3">
      <div><Label>Direction</Label><Select value={forecast.direction} onValueChange={v=>setForecast(s=>({...s,direction:v}))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="incoming">Incoming money</SelectItem><SelectItem value="outgoing">Outgoing obligation</SelectItem></SelectContent></Select></div>
      <div><Label>Confidence</Label><Select value={forecast.confidence} onValueChange={v=>setForecast(s=>({...s,confidence:v}))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="confirmed">Confirmed</SelectItem><SelectItem value="probable">Probable</SelectItem><SelectItem value="speculative">Speculative</SelectItem></SelectContent></Select></div>
      <div><Label>Description</Label><Input value={forecast.description} onChange={e=>setForecast(s=>({...s,description:e.target.value}))} /></div>
      <div><Label>Customer / supplier (optional)</Label><Input value={forecast.counterparty} onChange={e=>setForecast(s=>({...s,counterparty:e.target.value}))} /></div>
      <div className="grid grid-cols-2 gap-2"><div><Label>Amount</Label><Input type="number" min="0.01" step="0.01" value={forecast.amount} onChange={e=>setForecast(s=>({...s,amount:e.target.value}))} /></div><div><Label>Currency</Label><Select value={forecast.currency} onValueChange={v=>setForecast(s=>({...s,currency:v}))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{CURRENCIES.map(c=><SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent></Select></div></div>
      <div><Label>Expected date</Label><Input type="date" value={forecast.expectedOn} onChange={e=>setForecast(s=>({...s,expectedOn:e.target.value}))} /></div>
      <p className="text-xs text-muted-foreground">Forecast amounts stay separate from posted balances. Use Realized only after the money actually arrives or the payment is made and recorded in the ledger.</p>
      <Button className="w-full" disabled={createForecast.isPending || forecast.description.trim().length<3 || !(Number(forecast.amount)>0)} onClick={()=>createForecast.mutate()}>{createForecast.isPending?"Saving…":"Save forecast"}</Button>
    </div></DialogContent></Dialog>
  </AppShell>;
}
