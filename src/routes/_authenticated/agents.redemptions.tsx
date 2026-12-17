import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Check, Banknote, X } from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageHeader } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { EmptyState, NoAccess, StatusPill } from "@/components/records";
import { useSession } from "@/hooks/useSession";
import { allows } from "@/lib/rbac";
import { supabase } from "@/integrations/supabase/client";
import { setRedemptionStatus } from "@/lib/agents.functions";
import {
  getAgentCommissionPayouts,
  getAgentCommissionLedger,
  processAgentCommissionPayout,
  type AgentCommissionPayoutRecord,
} from "@/lib/agent-commission.functions";

export const Route = createFileRoute("/_authenticated/agents/redemptions")({
  head: () => ({ meta: [{ title: "Agent Reward Payouts — Kalexi" }, { name: "description", content: "Review, approve and record agent token and commission payouts." }, { property: "og:title", content: "Agent Reward Payouts — Kalexi" }, { property: "og:description", content: "Kalexi agent token reward and commission payout requests." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" }] }),
  component: RedemptionPage,
});
function escapeReceiptHtml(value: unknown) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character] as string);
}
function redemptionReceiptHtml(receipt: any) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeReceiptHtml(receipt.receipt_ref)}</title><style>
  body{font-family:Arial,sans-serif;color:#172b4d;padding:36px;max-width:760px;margin:auto}
  h1{font-size:22px;margin-bottom:4px}.muted{color:#667085;font-size:12px}.ref{font-size:18px;font-weight:700;margin:18px 0}
  table{width:100%;border-collapse:collapse;margin-top:18px}td{padding:11px;border-bottom:1px solid #e5e7eb}td:first-child{color:#667085;width:38%}
  .amount{font-size:24px;font-weight:700}</style></head><body><h1>KALEXI BROKERAGE LTD</h1>
  <p class="muted">Agent reward payment receipt</p><div class="ref">${escapeReceiptHtml(receipt.receipt_ref)}</div>
  <p class="amount">${escapeReceiptHtml(receipt.currency)} ${Number(receipt.amount).toLocaleString()}</p>
  <table><tr><td>Paid to</td><td>${escapeReceiptHtml(receipt.recipient_name)}</td></tr>
  <tr><td>Phone / account</td><td>${escapeReceiptHtml(receipt.recipient_phone)} · ${escapeReceiptHtml(receipt.destination_account_number)}</td></tr>
  <tr><td>Payment method</td><td>${escapeReceiptHtml(receipt.payment_provider || receipt.payment_method)}</td></tr>
  <tr><td>Transaction ID</td><td>${escapeReceiptHtml(receipt.transaction_id)}</td></tr>
  <tr><td>Kalexi Finance reference</td><td>${escapeReceiptHtml(receipt.finance_payment_ref || "—")}</td></tr>
  <tr><td>Additional reference</td><td>${escapeReceiptHtml(receipt.external_reference || "—")}</td></tr>
  <tr><td>Date paid</td><td>${escapeReceiptHtml(receipt.paid_on)}</td></tr>
  <tr><td>Purpose</td><td>${escapeReceiptHtml(receipt.purpose)}</td></tr></table>
  <p class="muted" style="margin-top:28px">This receipt records a payment entered into the Kalexi system.</p></body></html>`;
}
function printRedemptionReceipt(receipt: any) {
  const win = window.open("", "_blank");
  if (!win) { window.alert("Allow pop-ups to print this receipt."); return; }
  win.document.write(redemptionReceiptHtml(receipt)); win.document.close(); win.focus(); win.print();
}
function downloadRedemptionReceipt(receipt: any) {
  const url = URL.createObjectURL(new Blob([redemptionReceiptHtml(receipt)], { type: "text/html;charset=utf-8" }));
  const anchor = document.createElement("a"); anchor.href = url; anchor.download = `${receipt.receipt_ref}.html`; anchor.click(); URL.revokeObjectURL(url);
}
function shareRedemptionReceipt(receipt: any) {
  const text = `Kalexi receipt ${receipt.receipt_ref}\nPaid to: ${receipt.recipient_name}\nAmount: ${receipt.currency} ${Number(receipt.amount).toLocaleString()}\nTransaction ID: ${receipt.transaction_id}\nPurpose: ${receipt.purpose}`;
  const file = new File([redemptionReceiptHtml(receipt)], `${receipt.receipt_ref}.html`, { type: "text/html" });
  if (navigator.share && navigator.canShare?.({ files: [file] })) void navigator.share({ title: "Kalexi payment receipt", text, files: [file] }).catch(() => undefined);
  else if (navigator.share) void navigator.share({ title: "Kalexi payment receipt", text }).catch(() => undefined);
  else void navigator.clipboard.writeText(text);
}

function RedemptionPage() {
  const { data: session } = useSession();
  const read = allows(session?.access, "agents.view");
  const manage = allows(session?.access, "agents.manage");
  const canRecordPayment = manage && allows(session?.access, "finance.payments.manage") && allows(session?.access, "finance.create");
  const [filter, setFilter] = useState("requested"); const [busy, setBusy] = useState<string | null>(null);
  const [paymentTarget, setPaymentTarget] = useState<any | null>(null);
  const [paymentForm, setPaymentForm] = useState({
    transactionId: "", recipientName: "", recipientPhone: "", method: "mobile_money" as "mobile_money" | "bank",
    provider: "", destinationAccountNumber: "", externalReference: "",
    paidOn: new Date().toISOString().slice(0, 10), fundingAccountId: "",
  });
  const qc = useQueryClient(); const process = useServerFn(setRedemptionStatus);
  const processCommission = useServerFn(processAgentCommissionPayout);
  const q = useQuery({ queryKey: ["agent-redemptions"], enabled: read, queryFn: async () => {
    const { data, error } = await (supabase as any).from("agent_redemptions")
      .select("*, agents(full_name, agent_code, phone, application_id)")
      .order("created_at", { ascending: false });
    if (error) throw error;
    const redemptionRows = data ?? [];
    const ids = redemptionRows.map((row) => row.id);
    const applicationIds = [...new Set(redemptionRows.flatMap((row) => row.agents?.application_id ? [row.agents.application_id] : []))];
    const [payments, allocations, receipts] = await Promise.all([
      applicationIds.length
        ? (supabase as any).from("agent_applications").select("id,payment_method,payment_provider,payment_account_name,payment_account_number,declarations").in("id", applicationIds)
        : Promise.resolve({ data: [], error: null } as any),
      ids.length
        ? (supabase as any).from("agent_redemption_client_allocations").select("redemption_id,clients(id,client_ref,full_name,phone,created_at)").in("redemption_id", ids)
        : Promise.resolve({ data: [], error: null } as any),
      ids.length
        ? (supabase as any).from("agent_redemption_receipts").select("*").in("redemption_id", ids)
        : Promise.resolve({ data: [], error: null } as any),
    ]);
    if (payments.error || allocations.error || receipts.error) throw payments.error ?? allocations.error ?? receipts.error;
    return redemptionRows.map((row) => ({
      ...row,
      paymentProfile: (payments.data ?? []).find((p: any) => p.id === row.agents?.application_id) ?? null,
      referredClients: (allocations.data ?? []).filter((item: any) => item.redemption_id === row.id).map((item: any) => item.clients).filter(Boolean),
      receipt: (receipts.data ?? []).find((item: any) => item.redemption_id === row.id) ?? null,
    }));
  } });
  const fundingAccounts = useQuery({
    queryKey: ["agent-redemption-funding-accounts"],
    enabled: canRecordPayment,
    queryFn: async () => {
      const { data, error } = await supabase.from("finance_accounts")
        .select("id,account_code,name,is_cash_account")
        .eq("is_active", true).eq("is_cash_account", true).order("account_code");
      if (error) throw error;
      return data ?? [];
    },
  });
  const commissionLedger = useQuery({
    queryKey: ["agent-commission-ledger"],
    enabled: read,
    queryFn: () => getAgentCommissionLedger(),
  });
  const commissionPayouts = useQuery({
    queryKey: ["agent-commission-payouts"],
    enabled: read,
    queryFn: () => getAgentCommissionPayouts(),
  });
  async function action(id: string, status: "approved" | "rejected") {
    if (!window.confirm(`${status === "approved" ? "Approve" : "Reject"} this reward request?`)) return;
    setBusy(id);
    try {
      await process({ data: { id, status } });
      toast.success("Request updated");
      await qc.invalidateQueries({ queryKey: ["agent-redemptions"] });
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not update request"); }
    finally { setBusy(null); }
  }
  function openPaymentForm(row: any) {
    setPaymentTarget(row);
    setPaymentForm({
      transactionId: "", recipientName: row.payment_account_name ?? row.paymentProfile?.payment_account_name ?? row.agents?.full_name ?? "",
      recipientPhone: row.agents?.phone ?? "",
      method: row.payment_method === "bank" ? "bank" : "mobile_money",
      provider: row.payment_provider ?? row.paymentProfile?.payment_provider ?? "",
      destinationAccountNumber: row.payment_account_number ?? row.paymentProfile?.payment_account_number ?? "",
      externalReference: "", paidOn: new Date().toISOString().slice(0, 10),
      fundingAccountId: fundingAccounts.data?.[0]?.id ?? "",
    });
  }
  async function recordPayment() {
    if (!paymentTarget) return;
    if (!paymentForm.transactionId.trim() || !paymentForm.recipientName.trim()
      || !paymentForm.recipientPhone.trim() || !paymentForm.destinationAccountNumber.trim()
      || !paymentForm.fundingAccountId) {
      toast.error("Complete the payment transaction ID, recipient and funding account.");
      return;
    }
    if (!window.confirm("Confirm that this agent has actually received the payment. This will issue a receipt and create a Finance disbursement for review.")) return;
    setBusy(paymentTarget.id);
    try {
      const { data, error } = await (supabase as any).rpc("record_agent_redemption_payment", {
        _redemption_id: paymentTarget.id,
        _transaction_id: paymentForm.transactionId.trim(),
        _recipient_name: paymentForm.recipientName.trim(),
        _recipient_phone: paymentForm.recipientPhone.trim(),
        _payment_method: paymentForm.method,
        _payment_provider: paymentForm.provider.trim(),
        _destination_account_number: paymentForm.destinationAccountNumber.trim(),
        _external_reference: paymentForm.externalReference.trim(),
        _paid_on: paymentForm.paidOn,
        _funding_account_id: paymentForm.fundingAccountId,
      });
      if (error) throw error;
      if (!data?.receipt_ref) throw new Error("The payment was recorded but the receipt reference was not returned.");
      toast.success(`Payment recorded. Receipt ${data.receipt_ref} issued.`);
      setPaymentTarget(null);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["agent-redemptions"] }),
        qc.invalidateQueries({ queryKey: ["finance-approval-journals"] }),
        qc.invalidateQueries({ queryKey: ["finance-approval-disbursements"] }),
        qc.invalidateQueries({ queryKey: ["finance-disbursements"] }),
        qc.invalidateQueries({ queryKey: ["finance-account-balances"] }),
        qc.invalidateQueries({ queryKey: ["finance-management-metrics"] }),
        qc.invalidateQueries({ queryKey: ["agent-dashboard"] }),
      ]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Payment could not be recorded.");
    } finally {
      setBusy(null);
    }
  }
  async function commissionAction(id: string, status: "approved" | "paid" | "rejected") {
    if (!window.confirm(status === "paid" ? "Confirm this commission payout has been paid outside this system?" : `${status === "approved" ? "Approve" : "Reject"} this commission payout request?`)) return;
    setBusy(`commission:${id}`);
    try {
      await processCommission({ data: { id, status } });
      toast.success(status === "paid" ? "Commission payment recorded" : "Commission payout updated");
      await qc.invalidateQueries({ queryKey: ["agent-commission-payouts"] });
      await qc.invalidateQueries({ queryKey: ["agent-commission-summary"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Commission payout could not be updated.");
    } finally {
      setBusy(null);
    }
  }
  const rows = (q.data ?? []).filter(r => filter === "all" || (filter === "requested" ? ["requested", "pending"].includes(r.status) : r.status === filter));
  const commissionRows = (commissionPayouts.data ?? []).filter((r: AgentCommissionPayoutRecord) => filter === "all" || r.status === filter);
  const payoutCount = (status: string) =>
    (q.data ?? []).filter((row) => status === "requested" ? ["requested", "pending"].includes(row.status) : row.status === status).length +
    (commissionPayouts.data ?? []).filter((row) => row.status === status).length;
  return <AppShell><PageHeader title="Agent reward payouts" description="Review token rewards and cleared-receipt commission payouts. Approval and recorded payment remain separate steps." />{!read ? <NoAccess module="Agent rewards" /> : <>
    <div className="no-print mb-5 flex flex-wrap gap-2">{["requested", "approved", "paid", "rejected", "all"].map(s => <Button key={s} size="sm" variant={s === filter ? "default" : "outline"} onClick={() => setFilter(s)} className="capitalize">{s} {s === "all" ? (q.data?.length ?? 0) + (commissionPayouts.data?.length ?? 0) : payoutCount(s)}</Button>)}</div>
    <h2 className="mb-3 font-display text-lg font-semibold">Token rewards</h2>
    {q.isPending ? <p>Loading requests…</p> : q.isError ? <div role="alert"><p className="text-destructive">Could not load requests.</p><Button onClick={() => q.refetch()}>Try again</Button></div> : !rows.length ? <EmptyState title="No token reward requests in this view" /> : <div className="space-y-3">{rows.map(r => <article key={r.id} className="rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-semibold">{r.agents?.full_name ?? "Agent"}</h2><p className="text-xs text-muted-foreground">{r.agents?.agent_code} · {r.agents?.phone}</p></div><div className="text-right"><p className="font-display text-xl font-semibold">{r.currency} {Number(r.amount).toLocaleString()}</p><StatusPill value={r.status} /></div></div>
      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div><dt className="text-xs text-muted-foreground">Requested</dt><dd>{new Date(r.created_at).toLocaleString()}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Tokens redeemed</dt><dd>{Number(r.tokens_used).toLocaleString()}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Requested deposit method</dt><dd>{r.payment_provider || r.payment_method || "Not provided"}</dd><dd>{r.payment_account_name}</dd><dd className="text-xs text-muted-foreground">{r.payment_account_number}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Processed</dt><dd>{r.processed_at ? new Date(r.processed_at).toLocaleString() : "Awaiting review"}</dd></div>
      </dl>
      <div className="mt-4 border-t pt-3">
        <p className="text-sm font-semibold">Clients that generated these tokens</p>
        {(r.referredClients ?? []).length ? <ul className="mt-2 grid gap-2 text-sm sm:grid-cols-2">{r.referredClients.map((client: any) => <li key={client.id} className="rounded-md bg-muted/40 p-2"><strong>{client.full_name}</strong><span className="block text-xs text-muted-foreground">{client.client_ref} · {client.phone}</span></li>)}</ul> : <p className="mt-1 text-xs text-muted-foreground">No client allocations are linked to this request.</p>}
        {r.paymentProfile?.declarations ? <details className="mt-3 text-xs"><summary className="cursor-pointer font-semibold">Agent programme terms accepted</summary><pre className="mt-2 whitespace-pre-wrap rounded bg-muted p-2">{JSON.stringify(r.paymentProfile.declarations, null, 2)}</pre></details> : null}
      </div>
      {r.status === "paid" && !r.receipt ? <p className="mt-4 rounded-md bg-muted/40 p-3 text-xs text-muted-foreground">Historical payment recorded before receipt tracking was introduced. This request has no digital receipt yet and needs Finance reconciliation.</p> : null}
      {r.receipt ? <div className="mt-4 rounded-lg border border-primary/20 bg-primary/5 p-3">
        <p className="font-semibold">Receipt issued · {r.receipt.receipt_ref}</p>
        <p className="mt-1 text-xs text-muted-foreground">Transaction ID: {r.receipt.transaction_id} · Finance payment ref: {r.receipt.finance_payment_ref ?? r.receipt.disbursement_id}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => printRedemptionReceipt(r.receipt)}>Print / Save PDF</Button>
          <Button size="sm" variant="outline" onClick={() => downloadRedemptionReceipt(r.receipt)}>Download receipt</Button>
          <Button size="sm" variant="outline" onClick={() => shareRedemptionReceipt(r.receipt)}>Share receipt details</Button>
        </div>
      </div> : null}
      {manage && (r.status === "requested" || r.status === "pending") ? <div className="mt-4 flex flex-wrap gap-2 border-t pt-3"><Button disabled={busy === r.id} size="sm" onClick={() => action(r.id, "approved")}><Check color="#16A34A" strokeWidth={2.2} />Approve reward</Button><Button disabled={busy === r.id} variant="outline" size="sm" onClick={() => action(r.id, "rejected")}><X color="#DC2626" strokeWidth={2.2} />Reject</Button></div> : null}
      {canRecordPayment && r.status === "approved" && !r.receipt ? <div className="mt-4 flex flex-wrap gap-2 border-t pt-3"><Button disabled={busy === r.id} size="sm" onClick={() => openPaymentForm(r)}><Banknote />Record payment & issue receipt</Button></div> : null}
      {manage && r.status === "approved" && !canRecordPayment && !r.receipt ? <p className="mt-3 text-xs text-muted-foreground">Finance payment management permissions are required to record the transfer and issue a receipt.</p> : null}
      {paymentTarget?.id === r.id && canRecordPayment ? <div className="mt-4 space-y-3 rounded-lg border bg-muted/20 p-4">
        <h3 className="font-semibold">Confirm actual payment and issue receipt</h3>
        <p className="text-xs text-muted-foreground">Only complete this after the transfer has actually been made. A linked Finance disbursement and journal will be created for review.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs font-medium">Transaction ID *<input value={paymentForm.transactionId} onChange={e => setPaymentForm(v => ({...v,transactionId:e.target.value}))} className="min-h-10 w-full rounded-md border bg-background px-3 text-sm" /></label>
          <label className="space-y-1 text-xs font-medium">Payment date *<input type="date" value={paymentForm.paidOn} onChange={e => setPaymentForm(v => ({...v,paidOn:e.target.value}))} className="min-h-10 w-full rounded-md border bg-background px-3 text-sm" /></label>
          <label className="space-y-1 text-xs font-medium">Recipient / account holder name *<input value={paymentForm.recipientName} onChange={e => setPaymentForm(v => ({...v,recipientName:e.target.value}))} className="min-h-10 w-full rounded-md border bg-background px-3 text-sm" /></label>
          <label className="space-y-1 text-xs font-medium">Recipient phone *<input value={paymentForm.recipientPhone} onChange={e => setPaymentForm(v => ({...v,recipientPhone:e.target.value}))} className="min-h-10 w-full rounded-md border bg-background px-3 text-sm" /></label>
          <label className="space-y-1 text-xs font-medium">Payment method *<select value={paymentForm.method} onChange={e => setPaymentForm(v => ({...v,method:e.target.value as "mobile_money" | "bank"}))} className="min-h-10 w-full rounded-md border bg-background px-3 text-sm"><option value="mobile_money">Mobile money</option><option value="bank">Bank transfer</option></select></label>
          <label className="space-y-1 text-xs font-medium">Provider / bank<input value={paymentForm.provider} onChange={e => setPaymentForm(v => ({...v,provider:e.target.value}))} className="min-h-10 w-full rounded-md border bg-background px-3 text-sm" /></label>
          <label className="space-y-1 text-xs font-medium">Number / account paid to *<input value={paymentForm.destinationAccountNumber} onChange={e => setPaymentForm(v => ({...v,destinationAccountNumber:e.target.value}))} className="min-h-10 w-full rounded-md border bg-background px-3 text-sm" /></label>
          <label className="space-y-1 text-xs font-medium">Additional reference<input value={paymentForm.externalReference} onChange={e => setPaymentForm(v => ({...v,externalReference:e.target.value}))} className="min-h-10 w-full rounded-md border bg-background px-3 text-sm" /></label>
          <label className="space-y-1 text-xs font-medium sm:col-span-2">Money paid from (Finance cash / bank account) *
            <select value={paymentForm.fundingAccountId} onChange={e => setPaymentForm(v => ({...v,fundingAccountId:e.target.value}))} className="min-h-10 w-full rounded-md border bg-background px-3 text-sm">
              <option value="">Select company account</option>{(fundingAccounts.data ?? []).map(a => <option key={a.id} value={a.id}>{a.account_code} · {a.name}</option>)}
            </select>
            {fundingAccounts.isError ? <span className="block text-destructive">Finance accounts could not be loaded. Check finance permissions.</span> : null}
          </label>
        </div>
        <div className="flex flex-wrap gap-2"><Button disabled={busy === r.id || fundingAccounts.isPending} onClick={() => void recordPayment()}>{busy === r.id ? "Recording…" : "Confirm payment & issue receipt"}</Button><Button variant="outline" disabled={busy === r.id} onClick={() => setPaymentTarget(null)}>Cancel</Button></div>
      </div> : null}
    </article>)}</div>}
    <section className="mt-8 border-t pt-6">
      <h2 className="mb-2 font-display text-lg font-semibold">Agent commission ledger</h2>
      <p className="mb-4 text-sm text-muted-foreground">Verified commissions calculated from cleared Kalexi brokerage-fee receipts. Pending or ordinary transactions are not counted as earned commissions.</p>
      {commissionLedger.isPending ? <p>Loading commission records…</p> : commissionLedger.isError ? (
        <div role="alert" className="space-y-2">
          <p className="text-destructive">Could not load the agent commission ledger.</p>
          <Button onClick={() => void commissionLedger.refetch()}>Try again</Button>
        </div>
      ) : !(commissionLedger.data ?? []).length ? <EmptyState title="No agent commissions recorded yet" hint="A commission appears here after Finance records an eligible cleared brokerage-fee receipt." /> : (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr><th className="px-3 py-3">Agent</th><th className="px-3 py-3">Referred client</th><th className="px-3 py-3">Fee receipt</th><th className="px-3 py-3">Eligible fee</th><th className="px-3 py-3">Rate</th><th className="px-3 py-3">Net payable</th><th className="px-3 py-3">Status</th></tr>
            </thead>
            <tbody>
              {commissionLedger.data.map((row) => (
                <tr key={row.id} className="border-t">
                  <td className="px-3 py-3"><span className="font-medium">{row.agent?.full_name ?? "Agent"}</span><span className="block text-xs text-muted-foreground">{row.agent?.agent_code ?? "—"}</span></td>
                  <td className="px-3 py-3">{row.client?.full_name ?? "—"}<span className="block text-xs text-muted-foreground">{row.client?.client_ref ?? ""}</span></td>
                  <td className="px-3 py-3 ref-mono text-xs">{row.fee?.transaction_ref ?? "—"}</td>
                  <td className="px-3 py-3 tabular-nums">{row.currency} {Number(row.eligible_fee_amount).toLocaleString()}</td>
                  <td className="px-3 py-3 tabular-nums">{Number(row.commission_rate)}%</td>
                  <td className="px-3 py-3 font-semibold tabular-nums">{row.currency} {Number(row.net_payable).toLocaleString()}</td>
                  <td className="px-3 py-3"><StatusPill value={row.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
    <section className="mt-8 border-t pt-6">
      <h2 className="mb-3 font-display text-lg font-semibold">Commission payout requests</h2>
      {commissionPayouts.isPending ? <p>Loading commission payouts…</p> : commissionPayouts.isError ? (
        <div role="alert" className="space-y-2">
          <p className="text-destructive">Could not load commission payout requests.</p>
          <Button onClick={() => void commissionPayouts.refetch()}>Try again</Button>
        </div>
      ) : !commissionRows.length ? <EmptyState title="No commission payout requests in this view" /> : (
        <div className="space-y-3">{commissionRows.map((r) => (
          <article key={r.id} className="rounded-lg border bg-card p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="font-semibold">{r.agents?.full_name ?? "Agent"}</h3>
                <p className="text-xs text-muted-foreground">{r.agents?.agent_code} · {r.agents?.phone}</p>
              </div>
              <div className="text-right">
                <p className="font-display text-xl font-semibold">{r.currency} {Number(r.amount).toLocaleString()}</p>
                <StatusPill value={r.status} />
              </div>
            </div>
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
              <div><dt className="text-xs text-muted-foreground">Requested</dt><dd>{new Date(r.created_at).toLocaleString()}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Payment destination</dt><dd>{r.payment ? `${r.payment.payment_provider ?? r.payment.payment_method} · ${r.payment.payment_account_number}` : "Confirm with agent"}</dd><dd className="text-xs text-muted-foreground">{r.payment?.payment_account_name}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Processed</dt><dd>{r.processed_at ? new Date(r.processed_at).toLocaleString() : "Awaiting review"}</dd></div>
            </dl>
            {manage && (r.status === "requested" || r.status === "approved") ? (
              <div className="mt-4 flex flex-wrap gap-2 border-t pt-3">
                <Button disabled={busy === `commission:${r.id}`} size="sm" onClick={() => void commissionAction(r.id, r.status === "requested" ? "approved" : "paid")}>
                  {r.status === "requested" ? <Check color="#16A34A" strokeWidth={2.2} /> : <Banknote color="#16A34A" strokeWidth={2.2} />}
                  {r.status === "requested" ? "Approve payout" : "Record payment"}
                </Button>
                <Button disabled={busy === `commission:${r.id}`} variant="outline" size="sm" onClick={() => void commissionAction(r.id, "rejected")}><X color="#DC2626" strokeWidth={2.2} />Reject</Button>
              </div>
            ) : null}
          </article>
        ))}</div>
      )}
    </section>
  </>}</AppShell>;
}