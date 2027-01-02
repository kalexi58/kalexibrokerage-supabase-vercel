import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AppShell, PageHeader } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useSession, logAudit } from "@/hooks/useSession";
import { allows } from "@/lib/rbac";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/founder-centre")({
  head: () => ({ meta: [{ title: "Founder Centre — Kalexi" }, { name: "robots", content: "noindex" }] }),
  component: FounderCentrePage,
});

type Contribution = {
  id: string; contribution_ref: string; contributor_name: string; contribution_type: string;
  description: string; amount: number | null; currency: string; contribution_date: string;
  evidence_url: string | null; verification_status: "pending" | "verified" | "rejected";
  verification_note: string | null; created_at: string;
};
const money = (amount: number, currency: string) => new Intl.NumberFormat("en", { style: "currency", currency, maximumFractionDigits: 2 }).format(amount);

function FounderCentrePage() {
  const { data: session } = useSession();
  const access = session?.access;
  const qc = useQueryClient();
  const canView = allows(access, "founder.view");
  const canCreate = allows(access, "founder.create");
  const canEdit = allows(access, "founder.edit");
  const canApprove = allows(access, "founder.approve");
  const [form, setForm] = useState({ contributor_name: "", contribution_type: "cash", description: "", amount: "", currency: "UGX", contribution_date: new Date().toISOString().slice(0,10), evidence_url: "" });

  const rows = useQuery({
    queryKey: ["founder-contributions"],
    enabled: canView,
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("founder_contributions")
        .select("*").is("archived_at", null).order("contribution_date", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Contribution[];
    },
  });
  const totals = useMemo(() => {
    const grouped = new Map<string, number>();
    for (const item of rows.data ?? []) if (item.verification_status === "verified" && item.amount !== null)
      grouped.set(item.currency, (grouped.get(item.currency) ?? 0) + Number(item.amount));
    return Array.from(grouped.entries());
  }, [rows.data]);

  const create = useMutation({
    mutationFn: async () => {
      if (!session) throw new Error("Your session has expired.");
      if (!form.contributor_name.trim() || !form.description.trim()) throw new Error("Enter the contributor and contribution description.");
      const amount = form.amount.trim() ? Number(form.amount) : null;
      if (amount !== null && (!Number.isFinite(amount) || amount < 0)) throw new Error("Enter a valid contribution amount.");
      const { data, error } = await (supabase as any).from("founder_contributions").insert({
        ...form, contributor_name: form.contributor_name.trim(), description: form.description.trim(),
        amount, evidence_url: form.evidence_url.trim() || null, created_by: session.userId,
      }).select("id,contribution_ref").single();
      if (error) throw error;
      await logAudit({ actorId: session.userId, actorEmail: session.email, action: "founder.contribution.created", entityType: "founder_contributions", entityId: data.id, newValue: { contribution_ref: data.contribution_ref, amount, currency: form.currency } });
    },
    onSuccess: () => { toast.success("Contribution recorded for verification."); setForm({ contributor_name:"", contribution_type:"cash", description:"", amount:"", currency:"UGX", contribution_date:new Date().toISOString().slice(0,10), evidence_url:"" }); qc.invalidateQueries({ queryKey:["founder-contributions"] }); },
    onError: (e: Error) => toast.error(e.message),
  });

  const verify = useMutation({
    mutationFn: async ({ row, status }: { row: Contribution; status: "verified" | "rejected" }) => {
      if (!session) throw new Error("Your session has expired.");
      const note = window.prompt(status === "verified" ? "Verification note (include evidence checked):" : "Reason for rejection:");
      if (!note?.trim()) throw new Error("A verification note is required.");
      const { error } = await (supabase as any).from("founder_contributions").update({
        verification_status: status, verified_by: session.userId, verified_at: new Date().toISOString(), verification_note: note.trim(),
      }).eq("id", row.id);
      if (error) throw error;
      await logAudit({ actorId: session.userId, actorEmail: session.email, action: `founder.contribution.${status}`, entityType: "founder_contributions", entityId: row.id, newValue: { status, note } });
    },
    onSuccess: () => { toast.success("Contribution verification updated."); qc.invalidateQueries({ queryKey:["founder-contributions"] }); },
    onError: (e: Error) => toast.error(e.message),
  });

  if (!canView) return <AppShell><PageHeader title="Founder Centre" /><p className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">Your role does not have access to founder contribution records.</p></AppShell>;

  return <AppShell>
    <PageHeader title="Founder Centre" description="Record founder contributions, attach evidence and verify the contribution history." />
    <div className="mb-5 rounded-xl border border-primary/20 bg-primary/5 p-4 text-sm">
      <strong>Governance note:</strong> Contributions recorded here are not proof of legal shareholding and do not automatically create or change ownership. Shareholding must be documented separately through the company's legal records.
    </div>
    <div className="mb-5 grid gap-3 sm:grid-cols-2">
      {totals.length ? totals.map(([currency, amount]) => <div key={currency} className="rounded-xl border bg-card p-4"><p className="text-xs text-muted-foreground">Verified contributions · {currency}</p><p className="mt-1 text-2xl font-semibold">{money(amount, currency)}</p></div>) : <div className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">No verified contributions have been recorded yet.</div>}
      <div className="rounded-xl border bg-card p-4"><p className="text-xs text-muted-foreground">Pending verification</p><p className="mt-1 text-2xl font-semibold">{(rows.data ?? []).filter(r => r.verification_status === "pending").length}</p></div>
    </div>
    {canCreate && <section className="mb-6 rounded-xl border bg-card p-4">
      <h2 className="mb-3 font-semibold">Record a contribution</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input placeholder="Contributor name" value={form.contributor_name} onChange={e=>setForm({...form,contributor_name:e.target.value})}/>
        <select className="h-10 rounded-md border bg-background px-3 text-sm" value={form.contribution_type} onChange={e=>setForm({...form,contribution_type:e.target.value})}>{["cash","asset","service","time","expense","other"].map(v=><option key={v} value={v}>{v}</option>)}</select>
        <Input placeholder="Amount (optional)" inputMode="decimal" value={form.amount} onChange={e=>setForm({...form,amount:e.target.value})}/>
        <select className="h-10 rounded-md border bg-background px-3 text-sm" value={form.currency} onChange={e=>setForm({...form,currency:e.target.value})}>{["UGX","USD","EUR","GBP","KES","TZS"].map(v=><option key={v}>{v}</option>)}</select>
        <Input type="date" value={form.contribution_date} onChange={e=>setForm({...form,contribution_date:e.target.value})}/>
        <Input placeholder="Evidence URL (optional)" value={form.evidence_url} onChange={e=>setForm({...form,evidence_url:e.target.value})}/>
        <div className="sm:col-span-2"><Textarea placeholder="Describe what was contributed and its purpose" value={form.description} onChange={e=>setForm({...form,description:e.target.value})}/></div>
      </div>
      <Button className="mt-3" disabled={!canCreate || create.isPending} onClick={()=>create.mutate()}>{create.isPending ? "Saving…" : "Save contribution"}</Button>
    </section>}
    {rows.isLoading ? <p className="text-sm text-muted-foreground">Loading contribution register…</p> : rows.isError ? <p role="alert" className="text-sm text-destructive">Contribution records could not be loaded.</p> : <div className="overflow-x-auto rounded-xl border bg-card"><table className="w-full min-w-[760px] text-sm"><thead className="bg-muted/50 text-left text-xs text-muted-foreground"><tr>{["Reference","Contributor","Contribution","Amount","Date","Status","Evidence / action"].map(v=><th key={v} className="px-3 py-3">{v}</th>)}</tr></thead><tbody>{(rows.data ?? []).map(row=><tr key={row.id} className="border-t"><td className="px-3 py-3 font-mono text-xs">{row.contribution_ref}</td><td className="px-3 py-3">{row.contributor_name}</td><td className="px-3 py-3"><span className="capitalize">{row.contribution_type}</span><p className="max-w-xs text-xs text-muted-foreground">{row.description}</p></td><td className="px-3 py-3">{row.amount === null ? "—" : money(Number(row.amount),row.currency)}</td><td className="px-3 py-3">{row.contribution_date}</td><td className="px-3 py-3"><span className="rounded-full border px-2 py-1 text-xs capitalize">{row.verification_status}</span></td><td className="px-3 py-3">{row.evidence_url ? <a className="text-primary underline" href={row.evidence_url} target="_blank" rel="noreferrer">Open evidence</a> : "—"}{row.verification_status==="pending" && canApprove && <div className="mt-2 flex gap-2"><Button size="sm" onClick={()=>verify.mutate({row,status:"verified"})}>Verify</Button><Button size="sm" variant="outline" onClick={()=>verify.mutate({row,status:"rejected"})}>Reject</Button></div>}</td></tr>)}</tbody></table></div>}
  </AppShell>;
}
