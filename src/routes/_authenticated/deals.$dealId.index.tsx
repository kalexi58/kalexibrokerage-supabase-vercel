import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { MediaGallery } from "@/components/MediaGallery";
import { AppShell, PageHeader } from "@/components/AppShell";
import { useSession, logAudit } from "@/hooks/useSession";
import { allows } from "@/lib/rbac";
import { EmptyState, Field, NoAccess, Panel, StatusPill } from "@/components/records";
import {
  CURRENCIES,
  DEAL_STAGES,
  DEAL_STAGE_LABEL,
  archiveRecord,
  formatDate,
  formatDateTime,
  formatMoney,
  titleCase,
  type DealStage,
} from "@/lib/records";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export const Route = createFileRoute("/_authenticated/deals/$dealId/")({
  head: () => ({
    meta: [
      { title: "Deal File — Kalexi Brokerage" },
      { name: "description", content: "Deal file: stage, parties, offers, negotiation log." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: DealDetailPage,
});

const ENTRY_TYPES = ["call", "meeting", "counter_offer", "concession", "agreement", "note"];

function DealDetailPage() {
  const { dealId } = useParams({ from: "/_authenticated/deals/$dealId/" });
  const { data: session } = useSession();
  const access = session?.access;
  const qc = useQueryClient();

  const deal = useQuery({
    queryKey: ["deal", dealId],
    enabled: allows(access, "deals.view"),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("deals")
        .select("*, clients(full_name, client_ref, phone)")
        .eq("id", dealId)
        .maybeSingle();
      if (error) throw error;
      return data as never as (Record<string, any> & { clients: any }) | null;
    },
  });

  const parties = useQuery({
    queryKey: ["deal-parties", dealId],
    enabled: allows(access, "deals.view"),
    queryFn: async () => {
      const { data } = await supabase
        .from("deal_parties")
        .select("*")
        .eq("deal_id", dealId)
        .is("archived_at", null)
        .order("created_at");
      return data ?? [];
    },
  });

  const offers = useQuery({
    queryKey: ["deal-offers", dealId],
    enabled: allows(access, "deals.view"),
    queryFn: async () => {
      const { data } = await supabase
        .from("offers")
        .select("*")
        .eq("deal_id", dealId)
        .is("archived_at", null)
        .order("offered_at", { ascending: false });
      return data ?? [];
    },
  });

  const negotiations = useQuery({
    queryKey: ["deal-negotiations", dealId],
    enabled: allows(access, "deals.view"),
    queryFn: async () => {
      const { data } = await supabase
        .from("negotiations")
        .select("*")
        .eq("deal_id", dealId)
        .is("archived_at", null)
        .order("occurred_at", { ascending: false });
      return data ?? [];
    },
  });

  const dealTransactions = useQuery({
    queryKey: ["deal-transactions", dealId],
    enabled: allows(access, "finance.view"),
    queryFn: async () => {
      const { data: transactions, error } = await supabase
        .from("transactions")
        .select("id, transaction_ref, amount, currency, status, purpose, occurred_on")
        .eq("deal_id", dealId)
        .is("archived_at", null)
        .order("occurred_on", { ascending: false });
      if (error) {
        console.error("[deal] failed to load linked transactions", {
          dealId,
          code: error.code,
          message: error.message,
          details: error.details,
          hint: error.hint,
        });
        throw error;
      }

      const transactionRows = transactions ?? [];
      if (transactionRows.length === 0) return [];

      const { data: receipts, error: receiptError } = await supabase
        .from("receipts")
        .select("id, receipt_ref, transaction_id, archived_at")
        .in("transaction_id", transactionRows.map((transaction) => transaction.id))
      if (receiptError) {
        console.error("[deal] failed to load receipts for linked transactions", {
          dealId,
          code: receiptError.code,
          message: receiptError.message,
          details: receiptError.details,
          hint: receiptError.hint,
        });
        throw receiptError;
      }

      return transactionRows.map((transaction) => ({
        ...transaction,
        receipt: (receipts ?? []).find((receipt) => receipt.transaction_id === transaction.id) ?? null,
      }));
    },
  });

  const setStage = useMutation({
    mutationFn: async (stage: DealStage) => {
      const orderedStages = DEAL_STAGES.filter((item) => item !== "archived");
      const currentStage = String(deal.data?.stage ?? "sourced") as DealStage;
      const currentIndex = orderedStages.indexOf(currentStage);
      const targetIndex = orderedStages.indexOf(stage);
      if (targetIndex > currentIndex + 1) {
        throw new Error("Complete the current deal stage before moving to the next one.");
      }

      if (stage === "documentation") {
        const hasBuyer = (parties.data ?? []).some((party: any) => party.party_role === "buyer");
        const hasSeller = (parties.data ?? []).some((party: any) => party.party_role === "seller");
        if (!hasBuyer || !hasSeller) {
          throw new Error("Record both the buyer and seller under Parties before entering Documentation.");
        }
      }

      if (stage === "facilitation" || stage === "transaction") {
        const hasAcceptedOffer = (offers.data ?? []).some((offer: any) => offer.status === "accepted");
        if (!hasAcceptedOffer) {
          throw new Error("An offer must be accepted before the deal can move to Facilitation or Transaction.");
        }
      }

      const patch: Record<string, unknown> = { stage };
      if (stage === "closed") {
        const rawOutcome = window.prompt("Closing outcome: enter completed, lost, or cancelled.", "completed");
        if (rawOutcome === null) throw new Error("Closing was cancelled.");
        const outcome = rawOutcome.trim().toLowerCase();
        if (!["completed", "lost", "cancelled"].includes(outcome)) {
          throw new Error("Use one of these closing outcomes: completed, lost, or cancelled.");
        }
        if (outcome === "completed") {
          const hasAcceptedOffer = (offers.data ?? []).some((offer: any) => offer.status === "accepted");
          const hasClearedPayment = (dealTransactions.data ?? []).some((transaction: any) => transaction.status === "cleared");
          if (!hasAcceptedOffer) throw new Error("Accept the final offer before completing the deal.");
          if (!hasClearedPayment) throw new Error("Finance must record a cleared transaction before a deal can be marked completed.");
        }
        patch["status"] = "closed";
        patch["close_outcome"] = outcome;
        patch["closed_at"] = new Date().toISOString();
      } else if (currentStage === "closed") {
        if (!window.confirm("Reopen this closed deal and return it to an earlier stage?")) {
          throw new Error("Reopening was cancelled.");
        }
        patch["status"] = "active";
        patch["close_outcome"] = null;
        patch["closed_at"] = null;
      }

      const { error } = await supabase.from("deals").update(patch as never).eq("id", dealId);
      if (error) throw error;
      if (session) {
        await logAudit({
          actorId: session.userId,
          actorEmail: session.email,
          action: "deal.stage_changed",
          entityType: "deals",
          entityId: dealId,
          newValue: { stage, status: patch["status"] ?? deal.data?.status, close_outcome: patch["close_outcome"] ?? deal.data?.close_outcome },
        });
      }
    },
    onSuccess: () => {
      toast.success("Deal stage updated.");
      qc.invalidateQueries({ queryKey: ["deal", dealId] });
      qc.invalidateQueries({ queryKey: ["deals"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const updateOfferStatus = useMutation({
    mutationFn: async ({ offerId, decision }: { offerId: string; decision: "accepted" | "rejected" }) => {
      const { data, error } = await supabase.rpc("resolve_deal_offer", {
        p_offer_id: offerId,
        p_decision: decision,
      });
      if (error) throw error;
      if (session) {
        await logAudit({
          actorId: session.userId,
          actorEmail: session.email,
          action: "deal.offer_" + decision,
          entityType: "offers",
          entityId: offerId,
          newValue: { deal_id: dealId, decision },
        });
      }
      return data;
    },
    onSuccess: (_data, variables) => {
      toast.success(variables.decision === "accepted" ? "Offer accepted. Other pending offers were closed." : "Offer rejected.");
      qc.invalidateQueries({ queryKey: ["deal-offers", dealId] });
      qc.invalidateQueries({ queryKey: ["deal", dealId] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (!allows(access, "deals.view")) {
    return (
      <AppShell>
        <PageHeader title="Deal file" />
        <NoAccess module="Deals" />
      </AppShell>
    );
  }

  if (deal.isLoading) {
    return (
      <AppShell>
        <PageHeader title="Deal file" />
        <p className="text-sm text-muted-foreground">Loading deal…</p>
      </AppShell>
    );
  }

  const d = deal.data;
  if (!d) {
    return (
      <AppShell>
        <PageHeader title="Deal file" />
        <EmptyState title="Deal not found" hint="It may have been archived." />
      </AppShell>
    );
  }

  const canEdit = allows(access, "deals.edit");
  const orderedStages = DEAL_STAGES.filter((stage) => stage !== "archived");
  const currentStageIndex = orderedStages.indexOf(d["stage"] as DealStage);
  const readinessItems = [
    { label: "Buyer and seller recorded", complete: (parties.data ?? []).some((party: any) => party.party_role === "buyer") && (parties.data ?? []).some((party: any) => party.party_role === "seller") },
    { label: "Offer accepted", complete: (offers.data ?? []).some((offer: any) => offer.status === "accepted") },
    { label: "Negotiation activity logged", complete: (negotiations.data ?? []).length > 0 },
    { label: "Cleared payment recorded", complete: (dealTransactions.data ?? []).some((transaction: any) => transaction.status === "cleared") },
    { label: "Receipt issued", complete: (dealTransactions.data ?? []).some((transaction: any) => transaction.receipt && !transaction.receipt.archived_at) },
  ];
  const readinessCompleteCount = readinessItems.filter((item) => item.complete).length;
  const readinessPercent = Math.round((readinessCompleteCount / readinessItems.length) * 100);

  return (
    <AppShell>
      <PageHeader
        title={d['title']}
        description={`${d['deal_ref']} · ${d['sector']}`}
        actions={
          allows(access, "deals.archive") && !d['archived_at'] ? (
            <Button
              variant="outline"
              onClick={async () => {
                const reason = window.prompt("Reason for archiving this deal?");
                if (!reason || !session) return;
                try {
                  await archiveRecord({
                    table: "deals",
                    id: dealId,
                    entityRef: d['deal_ref'],
                    title: d['title'],
                    previousStatus: d['status'],
                    reason,
                    actorId: session.userId,
                    actorEmail: session.email,
                  });
                  toast.success("Deal archived.");
                  qc.invalidateQueries({ queryKey: ["deal", dealId] });
                } catch (e) {
                  toast.error((e as Error).message);
                }
              }}
            >
              Archive deal
            </Button>
          ) : null
        }
      />

      <div className="mb-5 overflow-x-auto rounded-lg border bg-card p-4">
        <div className="flex min-w-max items-center gap-1">
          {orderedStages.map((stage) => {
            const active = d['stage'] === stage;
            const lockedAhead = orderedStages.indexOf(stage) > currentStageIndex + 1;
            return (
              <button
                key={stage}
                disabled={!canEdit || setStage.isPending || lockedAhead}
                title={lockedAhead ? "Complete the previous stage first." : undefined}
                onClick={() => setStage.mutate(stage)}
                className={`rounded-md px-3 py-1.5 text-xs transition-colors ${
                  active
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground hover:bg-muted/70"
                } ${canEdit ? "" : "cursor-default"}`}
              >
                {DEAL_STAGE_LABEL[stage as DealStage]}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          {allows(access, "finance.view") ? (
            <Panel title="Payments & receipts">
              {dealTransactions.isLoading ? (
                <p className="text-sm text-muted-foreground">Loading linked payments…</p>
              ) : dealTransactions.isError ? (
                <p className="text-sm text-destructive">Payments could not be loaded. Retry the page or contact Finance.</p>
              ) : (dealTransactions.data ?? []).length === 0 ? (
                <EmptyState title="No payments recorded for this deal" />
              ) : (
                <div className="space-y-2">
                  {(dealTransactions.data ?? []).map((transaction) => (
                    <div key={transaction.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3">
                      <div>
                        <p className="text-sm font-medium">
                          {transaction.transaction_ref} · {formatMoney(transaction.amount, transaction.currency)}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {transaction.purpose} · {formatDate(transaction.occurred_on)}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <StatusPill value={transaction.status} />
                        {transaction.receipt ? (
                          transaction.receipt.archived_at ? (
                            <span className="text-xs text-muted-foreground">
                              {transaction.receipt.receipt_ref} · archived
                            </span>
                          ) : (
                            <Link
                              to="/finance/receipts/$receiptId"
                              params={{ receiptId: transaction.receipt.id }}
                              className="text-xs text-primary hover:underline"
                            >
                              {transaction.receipt.receipt_ref}
                            </Link>
                          )
                        ) : transaction.status === "cleared" && allows(access, "finance.create") ? (
                          <Link
                            to="/finance/receipts"
                            search={{ transactionId: transaction.id }}
                            className="text-xs text-primary hover:underline"
                          >
                            Issue receipt
                          </Link>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Panel>
          ) : null}
          <Panel title="Offers">
            {canEdit ? <OfferForm dealId={dealId} currency={d['currency']} /> : null}
            <div className="mt-4 space-y-2">
              {(offers.data ?? []).length === 0 ? (
                <EmptyState title="No offers recorded" />
              ) : (
                (offers.data ?? []).map((o: any) => (
                  <div key={o.id} className="flex items-center justify-between rounded-md border p-3">
                    <div>
                      <p className="text-sm font-medium">
                        {formatMoney(o.amount, o.currency)} · {titleCase(o.offered_by)}
                      </p>
                      <p className="text-xs text-muted-foreground">{o.terms ?? "No terms noted"}</p>
                    </div>
                    <div className="flex flex-col items-end gap-2">
                      <StatusPill value={o.status} />
                      {canEdit && ["pending", "submitted"].includes(String(o.status).toLowerCase()) ? (
                        <div className="flex gap-2">
                          <Button size="sm" disabled={updateOfferStatus.isPending} onClick={() => updateOfferStatus.mutate({ offerId: o.id, decision: "accepted" })}>
                            Accept
                          </Button>
                          <Button size="sm" variant="outline" disabled={updateOfferStatus.isPending} onClick={() => updateOfferStatus.mutate({ offerId: o.id, decision: "rejected" })}>
                            Reject
                          </Button>
                        </div>
                      ) : null}
                      <p className="text-[11px] text-muted-foreground">
                        {formatDateTime(o.offered_at)}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </Panel>

          <Panel title="Negotiation log">
            {canEdit ? <NegotiationForm dealId={dealId} /> : null}
            <div className="mt-4 space-y-2">
              {(negotiations.data ?? []).length === 0 ? (
                <EmptyState title="No negotiation entries" />
              ) : (
                (negotiations.data ?? []).map((n: any) => (
                  <div key={n.id} className="rounded-md border p-3">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-medium">{n.summary}</p>
                      <span className="text-[11px] text-muted-foreground">
                        {formatDateTime(n.occurred_at)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {titleCase(n.entry_type)}
                      {n.detail ? ` — ${n.detail}` : ""}
                    </p>
                  </div>
                ))
              )}
            </div>
          </Panel>

          <Panel title="Parties">
            {canEdit ? <PartyForm dealId={dealId} /> : null}
            <div className="mt-4 space-y-2">
              {(parties.data ?? []).length === 0 ? (
                <EmptyState title="No parties recorded" />
              ) : (
                (parties.data ?? []).map((p: any) => (
                  <div key={p.id} className="flex items-center justify-between rounded-md border p-3">
                    <div>
                      <p className="text-sm font-medium">{p.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {titleCase(p.party_role)}
                        {p.contact ? ` · ${p.contact}` : ""}
                      </p>
                    </div>
                    <StatusPill value={p.status} />
                  </div>
                ))
              )}
            </div>
          </Panel>
        </div>

        <div className="space-y-5">
          <Panel title="Deal summary">
            <div className="space-y-3">
              <Field label="Reference">
                <span className="ref-mono">{d['deal_ref']}</span>
              </Field>
              <Field label="Stage">
                <StatusPill value={d['stage']} />
              </Field>
              <Field label="Status">
                <StatusPill value={d['status']} />
              </Field>
              <Field label="Client">
                {d.clients ? `${d.clients.full_name} · ${d.clients.client_ref}` : "—"}
              </Field>
              <Field label="Value">{formatMoney(d['value'], d['currency'])}</Field>
              <Field label="Commission rate">
                {d['commission_rate'] ? `${d['commission_rate']}%` : "—"}
              </Field>
              <Field label="Expected close">{formatDate(d['expected_close'])}</Field>
              <Field label="Closing outcome">{d['close_outcome'] ? titleCase(d['close_outcome']) : d['stage'] === "closed" ? "Legacy close · outcome not recorded" : "Not closed"}</Field>
              <Field label="Closed">{formatDateTime(d['closed_at'])}</Field>
              <Field label="Opened">{formatDateTime(d['created_at'])}</Field>
            </div>
          </Panel>

          <Panel title="Close-out readiness">
            <div className="mb-3 flex items-center justify-between gap-3">
              <span className="text-xs text-muted-foreground">Transaction checklist</span>
              <span className="text-sm font-bold text-primary">{readinessCompleteCount}/{readinessItems.length} complete</span>
            </div>
            <div className="mb-4 h-2 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-gradient-to-r from-cyan-600 to-emerald-500 transition-all duration-500" style={{ width: String(readinessPercent) + "%" }} />
            </div>
            <div className="space-y-3">
              {readinessItems.map((item) => (
                <div key={item.label} className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-foreground">{item.label}</span>
                  <span className={item.complete ? "rounded-full bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700" : "rounded-full bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-700"}>
                    {item.complete ? "Complete" : "Pending"}
                  </span>
                </div>
              ))}
            </div>
            <p className="mt-4 border-t pt-3 text-xs text-muted-foreground">A completed deal requires an accepted offer and a cleared payment. A receipt should follow the cleared transaction.</p>
          </Panel>

          <Panel title="Notes">
            <p className="whitespace-pre-wrap text-sm text-muted-foreground">
              {d['notes'] ?? "No internal notes recorded."}
            </p>
          </Panel>
        </div>
      </div>
      <div className="mt-6">
        <MediaGallery parentType="deals" parentId={dealId} title="Deal photos & videos" />
      </div>

    </AppShell>
  );
}

function OfferForm({ dealId, currency }: { dealId: string; currency: string }) {
  const { data: session } = useSession();
  const qc = useQueryClient();
  const [amount, setAmount] = useState("");
  const [cur, setCur] = useState(currency);
  const [offeredBy, setOfferedBy] = useState("buyer");
  const [terms, setTerms] = useState("");

  const add = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("offers").insert({
        deal_id: dealId,
        offered_by: offeredBy,
        amount: Number(amount),
        currency: cur,
        terms: terms.trim() || null,
        status: "pending",
        created_by: session?.userId ?? null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      setAmount("");
      setTerms("");
      qc.invalidateQueries({ queryKey: ["deal-offers", dealId] });
      toast.success("Offer recorded.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="grid gap-3 rounded-md border bg-muted/30 p-3 sm:grid-cols-4">
      <div className="space-y-1">
        <Label className="text-xs">Amount</Label>
        <Input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </div>
      <div className="space-y-1">
        <Label className="text-xs">Currency</Label>
        <Select value={cur} onValueChange={setCur}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {CURRENCIES.map((c) => (
              <SelectItem key={c} value={c}>
                {c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <Label className="text-xs">Offered by</Label>
        <Select value={offeredBy} onValueChange={setOfferedBy}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {["buyer", "seller", "broker"].map((v) => (
              <SelectItem key={v} value={v}>
                {titleCase(v)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <Label className="text-xs">Terms</Label>
        <Input value={terms} onChange={(e) => setTerms(e.target.value)} />
      </div>
      <Button
        className="sm:col-span-4"
        size="sm"
        disabled={!amount || add.isPending}
        onClick={() => add.mutate()}
      >
        Record offer
      </Button>
    </div>
  );
}

function NegotiationForm({ dealId }: { dealId: string }) {
  const { data: session } = useSession();
  const qc = useQueryClient();
  const [entryType, setEntryType] = useState("note");
  const [summary, setSummary] = useState("");
  const [detail, setDetail] = useState("");

  const add = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("negotiations").insert({
        deal_id: dealId,
        entry_type: entryType,
        summary: summary.trim(),
        detail: detail.trim() || null,
        status: "active",
        created_by: session?.userId ?? null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      setSummary("");
      setDetail("");
      qc.invalidateQueries({ queryKey: ["deal-negotiations", dealId] });
      toast.success("Entry logged.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="space-y-3 rounded-md border bg-muted/30 p-3">
      <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
        <div className="space-y-1">
          <Label className="text-xs">Entry type</Label>
          <Select value={entryType} onValueChange={setEntryType}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ENTRY_TYPES.map((t) => (
                <SelectItem key={t} value={t}>
                  {titleCase(t)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Summary</Label>
          <Input value={summary} onChange={(e) => setSummary(e.target.value)} />
        </div>
      </div>
      <Textarea
        rows={2}
        placeholder="Detail (optional)"
        value={detail}
        onChange={(e) => setDetail(e.target.value)}
      />
      <Button size="sm" disabled={summary.trim().length < 3 || add.isPending} onClick={() => add.mutate()}>
        Log entry
      </Button>
    </div>
  );
}

function PartyForm({ dealId }: { dealId: string }) {
  const { data: session } = useSession();
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [role, setRole] = useState("buyer");
  const [contact, setContact] = useState("");

  const add = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("deal_parties").insert({
        deal_id: dealId,
        party_role: role,
        name: name.trim(),
        contact: contact.trim() || null,
        status: "active",
        created_by: session?.userId ?? null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      setName("");
      setContact("");
      qc.invalidateQueries({ queryKey: ["deal-parties", dealId] });
      toast.success("Party added.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="grid gap-3 rounded-md border bg-muted/30 p-3 sm:grid-cols-4">
      <div className="space-y-1 sm:col-span-2">
        <Label className="text-xs">Name</Label>
        <Input value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="space-y-1">
        <Label className="text-xs">Role</Label>
        <Select value={role} onValueChange={setRole}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {["buyer", "seller", "agent", "lawyer", "witness", "financier", "other"].map((v) => (
              <SelectItem key={v} value={v}>
                {titleCase(v)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <Label className="text-xs">Contact</Label>
        <Input value={contact} onChange={(e) => setContact(e.target.value)} />
      </div>
      <Button
        className="sm:col-span-4"
        size="sm"
        disabled={name.trim().length < 2 || add.isPending}
        onClick={() => add.mutate()}
      >
        Add party
      </Button>
    </div>
  );
}
