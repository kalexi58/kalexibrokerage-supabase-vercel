import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Archive, ArrowRight, CalendarClock, Lightbulb, Plus, Target } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useSession, logAudit } from "@/hooks/useSession";
import { allows } from "@/lib/rbac";
import { formatDate, formatMoney, titleCase } from "@/lib/records";
import { Panel } from "@/components/records";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

type Idea = {
  id: string; idea_ref: string; title: string; description: string | null;
  category: string; planning_horizon: string; priority: string; status: string;
  expected_impact: string | null; estimated_cost: number | null; currency: string;
  target_date: string | null; decision_notes: string | null; linked_objective_id: string | null;
  created_at: string;
};

const HORIZONS = [
  { value: "1_year", label: "1 year" },
  { value: "3_year", label: "3 years" },
  { value: "5_year", label: "5 years" },
  { value: "10_year", label: "10 years" },
  { value: "ongoing", label: "Ongoing" },
];
const CATEGORIES = [
  { value: "government_to_government", label: "Government-to-government" },
  { value: "institutional_brokerage", label: "Institutional brokerage" },
  { value: "market_expansion", label: "Market expansion" },
  { value: "strategic_partnerships", label: "Strategic partnerships" },
  { value: "operations", label: "Operations" },
  { value: "technology", label: "Technology" },
  { value: "compliance", label: "Compliance & governance" },
  { value: "capital", label: "Capital & investment" },
  { value: "other", label: "Other" },
];
const STATUSES = ["captured", "evaluating", "approved", "converted_to_objective", "in_progress", "completed", "deferred", "rejected"];
const blank = {
  title: "", description: "", category: "other", planning_horizon: "1_year",
  priority: "medium", expected_impact: "", estimated_cost: "", currency: "UGX", target_date: "",
};

export function StrategicIdeas() {
  const { data: session } = useSession();
  const access = session?.access;
  const qc = useQueryClient();
  const canView = allows(access, "objectives.view");
  const canCreate = allows(access, "objectives.create");
  const canEdit = allows(access, "objectives.edit");
  const [open, setOpen] = useState(false);
  const [horizon, setHorizon] = useState("all");
  const [status, setStatus] = useState("active");
  const [form, setForm] = useState(blank);

  const ideas = useQuery({
    queryKey: ["strategic-ideas", horizon, status],
    enabled: canView,
    queryFn: async () => {
      let query = (supabase as any).from("strategic_ideas").select("*").is("archived_at", null).order("created_at", { ascending: false }).limit(250);
      if (horizon !== "all") query = query.eq("planning_horizon", horizon);
      if (status === "active") query = query.not("status", "in", "(completed,rejected)");
      else if (status !== "all") query = query.eq("status", status);
      const { data, error } = await query;
      if (error) throw error;
      return (data ?? []) as Idea[];
    },
    refetchOnWindowFocus: true,
  });

  const create = useMutation({
    mutationFn: async () => {
      if (!session) throw new Error("Your session has expired.");
      if (form.title.trim().length < 3) throw new Error("Enter an idea title with at least 3 characters.");
      if (form.estimated_cost && Number(form.estimated_cost) < 0) throw new Error("Estimated cost cannot be negative.");
      const { data, error } = await (supabase as any).from("strategic_ideas").insert({
        title: form.title.trim(), description: form.description.trim() || null,
        category: form.category, planning_horizon: form.planning_horizon,
        priority: form.priority, expected_impact: form.expected_impact.trim() || null,
        estimated_cost: form.estimated_cost ? Number(form.estimated_cost) : null,
        currency: form.currency, target_date: form.target_date || null,
        created_by: session.userId,
      }).select("id, idea_ref").single();
      if (error) throw error;
      await logAudit({ actorId: session.userId, actorEmail: session.email, action: "strategic_idea.created", entityType: "strategic_ideas", entityId: data.id, newValue: { title: form.title, horizon: form.planning_horizon } });
    },
    onSuccess: () => {
      toast.success("Strategic idea captured.");
      setOpen(false); setForm(blank);
      qc.invalidateQueries({ queryKey: ["strategic-ideas"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const updateStatus = useMutation({
    mutationFn: async ({ idea, nextStatus }: { idea: Idea; nextStatus: string }) => {
      if (!session) throw new Error("Your session has expired.");
      const { error } = await (supabase as any).from("strategic_ideas").update({ status: nextStatus, updated_at: new Date().toISOString() }).eq("id", idea.id);
      if (error) throw error;
      await logAudit({ actorId: session.userId, actorEmail: session.email, action: "strategic_idea.status_changed", entityType: "strategic_ideas", entityId: idea.id, previousValue: { status: idea.status }, newValue: { status: nextStatus } });
    },
    onSuccess: () => { toast.success("Idea status updated."); qc.invalidateQueries({ queryKey: ["strategic-ideas"] }); },
    onError: (error: Error) => toast.error(error.message),
  });

  const convert = useMutation({
    mutationFn: async (idea: Idea) => {
      if (!session) throw new Error("Your session has expired.");
      if (!canCreate) throw new Error("You do not have permission to create objectives.");
      const today = new Date().toISOString().slice(0, 10);
      const { data: objective, error: createError } = await (supabase as any).from("objectives").insert({
        title: idea.title, description: idea.description, department: idea.category,
        priority: idea.priority, currency: idea.currency, budget: idea.estimated_cost,
        start_date: today, target_date: idea.target_date, responsible_id: session.userId,
        status: "planned", progress: 0, key_results: [], created_by: session.userId,
        notes: "Created from strategic idea " + idea.idea_ref,
      }).select("id").single();
      if (createError) throw createError;
      const { error: updateError } = await (supabase as any).from("strategic_ideas").update({
        status: "converted_to_objective", linked_objective_id: objective.id, updated_at: new Date().toISOString(),
      }).eq("id", idea.id);
      if (updateError) throw updateError;
      await logAudit({ actorId: session.userId, actorEmail: session.email, action: "strategic_idea.converted_to_objective", entityType: "strategic_ideas", entityId: idea.id, newValue: { objective_id: objective.id } });
    },
    onSuccess: () => { toast.success("Idea converted into a company objective."); qc.invalidateQueries({ queryKey: ["strategic-ideas"] }); qc.invalidateQueries({ queryKey: ["objectives"] }); },
    onError: (error: Error) => toast.error(error.message),
  });

  const counts = useMemo(() => {
    const rows = ideas.data ?? [];
    return {
      total: rows.length,
      captured: rows.filter((item) => item.status === "captured").length,
      approved: rows.filter((item) => item.status === "approved").length,
      converted: rows.filter((item) => item.status === "converted_to_objective").length,
    };
  }, [ideas.data]);

  if (!canView) return null;
  const rows = ideas.data ?? [];

  return (
    <section className="mt-7 space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border/70 pb-4">
        <div>
          <div className="mb-1 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-primary"><Lightbulb className="h-4 w-4"/> Strategy pipeline</div>
          <h2 className="font-display text-xl font-semibold">Strategic ideas & future plans</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">Capture opportunities before they become commitments. Evaluate them, approve the right ones and convert approved ideas into measurable objectives.</p>
        </div>
        {canCreate ? <Button onClick={() => setOpen(true)}><Plus className="mr-2 h-4 w-4"/>Capture an idea</Button> : null}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ["Visible ideas", counts.total],
          ["Captured", counts.captured],
          ["Approved", counts.approved],
          ["Converted to objectives", counts.converted],
        ].map(([label, value]) => <div key={label} className="rounded-xl border bg-card p-4"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 font-display text-2xl font-semibold tabular-nums">{value}</p></div>)}
      </div>

      <div className="flex flex-wrap gap-2">
        <Select value={horizon} onValueChange={setHorizon}>
          <SelectTrigger className="w-full sm:w-44"><SelectValue placeholder="Planning horizon"/></SelectTrigger>
          <SelectContent><SelectItem value="all">All horizons</SelectItem>{HORIZONS.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="w-full sm:w-52"><SelectValue placeholder="Idea status"/></SelectTrigger>
          <SelectContent><SelectItem value="active">Active ideas</SelectItem><SelectItem value="all">All statuses</SelectItem>{STATUSES.map((item) => <SelectItem key={item} value={item}>{titleCase(item)}</SelectItem>)}</SelectContent>
        </Select>
      </div>

      {ideas.isLoading ? <p className="text-sm text-muted-foreground">Loading strategic ideas…</p> :
        rows.length === 0 ? <div className="rounded-xl border border-dashed bg-card/70 p-8 text-center"><Lightbulb className="mx-auto h-7 w-7 text-muted-foreground"/><p className="mt-2 font-medium">No ideas in this view</p><p className="mt-1 text-sm text-muted-foreground">Capture an idea, expansion plan or future opportunity to build the company roadmap.</p></div> :
        <div className="grid gap-4 xl:grid-cols-2">
          {rows.map((idea) => <Panel key={idea.id} title={idea.title}>
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span className="font-mono">{idea.idea_ref}</span>
                <span className="rounded-full border px-2 py-1">{HORIZONS.find((item) => item.value === idea.planning_horizon)?.label ?? titleCase(idea.planning_horizon)}</span>
                <span className="rounded-full border px-2 py-1">{titleCase(idea.status)}</span>
                <span className="rounded-full border px-2 py-1">{titleCase(idea.priority)}</span>
              </div>
              {idea.description ? <p className="whitespace-pre-wrap text-sm text-muted-foreground">{idea.description}</p> : null}
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="rounded-lg bg-muted/40 p-3"><p className="text-[11px] uppercase tracking-wide text-muted-foreground">Category</p><p className="mt-1 text-sm font-medium">{CATEGORIES.find((item) => item.value === idea.category)?.label ?? titleCase(idea.category)}</p></div>
                <div className="rounded-lg bg-muted/40 p-3"><p className="text-[11px] uppercase tracking-wide text-muted-foreground">Target date / budget</p><p className="mt-1 text-sm font-medium">{idea.target_date ? formatDate(idea.target_date) : "Not set"}{idea.estimated_cost != null ? " · " + formatMoney(Number(idea.estimated_cost), idea.currency) : ""}</p></div>
              </div>
              {idea.expected_impact ? <div><p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Expected impact</p><p className="mt-1 text-sm">{idea.expected_impact}</p></div> : null}
              {idea.linked_objective_id ? <p className="text-xs text-primary">Linked to a company objective.</p> : null}
              {(canEdit || (idea.status === "captured" && canCreate)) && idea.status !== "converted_to_objective" ? <div className="flex flex-wrap items-center gap-2 border-t pt-3">
                <Select value={idea.status} onValueChange={(nextStatus) => updateStatus.mutate({ idea, nextStatus })} disabled={updateStatus.isPending}>
                  <SelectTrigger className="min-w-40 flex-1"><SelectValue/></SelectTrigger>
                  <SelectContent>{STATUSES.map((item) => <SelectItem key={item} value={item}>{titleCase(item)}</SelectItem>)}</SelectContent>
                </Select>
                {canCreate && ["approved","evaluating"].includes(idea.status) ? <Button size="sm" onClick={() => convert.mutate(idea)} disabled={convert.isPending}><ArrowRight className="mr-1.5 h-4 w-4"/>Convert to objective</Button> : null}
              </div> : null}
              <p className="flex items-center gap-1 text-[11px] text-muted-foreground"><CalendarClock className="h-3 w-3"/> Captured {formatDate(idea.created_at)}</p>
            </div>
          </Panel>)}
        </div>
      }

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[88dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader><DialogTitle>Capture a strategic idea</DialogTitle></DialogHeader>
          <div className="grid gap-4">
            <div className="space-y-1.5"><Label>Idea or intended achievement *</Label><Input autoFocus value={form.title} onChange={(e) => setForm({...form,title:e.target.value})} placeholder="What do you want the company to achieve?"/></div>
            <div className="space-y-1.5"><Label>Description and context</Label><Textarea rows={3} value={form.description} onChange={(e) => setForm({...form,description:e.target.value})} placeholder="Explain the idea, opportunity or capability you want to build."/></div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5"><Label>Planning horizon</Label><Select value={form.planning_horizon} onValueChange={(v) => setForm({...form,planning_horizon:v})}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent>{HORIZONS.map((v) => <SelectItem key={v.value} value={v.value}>{v.label}</SelectItem>)}</SelectContent></Select></div>
              <div className="space-y-1.5"><Label>Strategic category</Label><Select value={form.category} onValueChange={(v) => setForm({...form,category:v})}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent>{CATEGORIES.map((v) => <SelectItem key={v.value} value={v.value}>{v.label}</SelectItem>)}</SelectContent></Select></div>
              <div className="space-y-1.5"><Label>Priority</Label><Select value={form.priority} onValueChange={(v) => setForm({...form,priority:v})}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent>{["low","medium","high","critical"].map((v) => <SelectItem key={v} value={v}>{titleCase(v)}</SelectItem>)}</SelectContent></Select></div>
              <div className="space-y-1.5"><Label>Target date (optional)</Label><Input type="date" value={form.target_date} onChange={(e) => setForm({...form,target_date:e.target.value})}/></div>
              <div className="space-y-1.5"><Label>Estimated cost (optional)</Label><Input type="number" min="0" value={form.estimated_cost} onChange={(e) => setForm({...form,estimated_cost:e.target.value})} placeholder="0.00"/></div>
              <div className="space-y-1.5"><Label>Currency</Label><Select value={form.currency} onValueChange={(v) => setForm({...form,currency:v})}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent>{["UGX","USD","EUR","GBP","KES","TZS","RWF"].map((v) => <SelectItem key={v} value={v}>{v}</SelectItem>)}</SelectContent></Select></div>
            </div>
            <div className="space-y-1.5"><Label>Expected impact / value</Label><Textarea rows={2} value={form.expected_impact} onChange={(e) => setForm({...form,expected_impact:e.target.value})} placeholder="What will improve if this is achieved?"/></div>
            <div className="flex justify-end gap-2 pt-2"><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={() => create.mutate()} disabled={create.isPending || form.title.trim().length < 3}><Plus className="mr-2 h-4 w-4"/>{create.isPending ? "Saving…" : "Save idea"}</Button></div>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
