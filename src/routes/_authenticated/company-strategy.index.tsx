import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Compass, Save, Target } from "lucide-react";
import { AppShell, PageHeader } from "@/components/AppShell";
import { useSession, logAudit } from "@/hooks/useSession";
import { allows } from "@/lib/rbac";
import { NoAccess, Panel } from "@/components/records";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { StrategicIdeas } from "@/components/StrategicIdeas";
import { GlobalHolidaysPage } from "./holidays";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export const Route = createFileRoute("/_authenticated/company-strategy/")({
  head: () => ({ meta: [{ title: "Company Strategy — Kalexi" }, { name: "robots", content: "noindex" }] }),
  component: CompanyStrategyPage,
});
type Strategy = { company_name: string; vision: string; mission: string; core_values: string[]; strategic_pillars: string[]; long_term_direction: string; effective_from: string | null };
const empty: Strategy = { company_name: "Kalexi Brokerage Ltd", vision: "", mission: "", core_values: [], strategic_pillars: [], long_term_direction: "", effective_from: null };
const parseLines = (value: string) => value.split("\n").map(v => v.trim()).filter(Boolean);

function CompanyStrategyPage() {
  const { data: session } = useSession();
  const access = session?.access;
  const qc = useQueryClient();
  const canView = allows(access, "objectives.view");
  const canEdit = allows(access, "objectives.edit");
  const [form, setForm] = useState<Strategy>(empty);
  const [loaded, setLoaded] = useState(false);
  const profile = useQuery({
    queryKey: ["company-strategy-profile"], enabled: canView,
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("company_strategy_profile").select("*").eq("singleton", true).maybeSingle();
      if (error) throw error;
      const row = (data ?? empty) as Strategy; setForm(row); setLoaded(true); return row;
    },
  });
  const save = useMutation({
    mutationFn: async () => {
      if (!session) throw new Error("Your session has expired.");
      if (!form.vision.trim() || !form.mission.trim()) throw new Error("Enter both the company vision and mission.");
      const payload = { company_name: form.company_name.trim() || "Kalexi Brokerage Ltd", vision: form.vision.trim(), mission: form.mission.trim(), core_values: form.core_values, strategic_pillars: form.strategic_pillars, long_term_direction: form.long_term_direction.trim(), updated_by: session.userId, updated_at: new Date().toISOString() };
      const { error } = await (supabase as any).from("company_strategy_profile").upsert({ singleton: true, ...payload }, { onConflict: "singleton" });
      if (error) throw error;
      await logAudit({ actorId: session.userId, actorEmail: session.email, action: "company.strategy.updated", entityType: "company_strategy_profile", newValue: payload });
    },
    onSuccess: () => { toast.success("Company strategy saved."); qc.invalidateQueries({ queryKey: ["company-strategy-profile"] }); },
    onError: (e: Error) => toast.error(e.message),
  });
  if (!canView) return <AppShell><PageHeader title="Company strategy" /><NoAccess module="Objectives" /></AppShell>;
  return <AppShell>
    <PageHeader title="Strategic Command Centre" description="Set the company direction, capture future opportunities and turn approved ideas into measurable objectives." actions={canEdit ? <Button onClick={() => save.mutate()} disabled={save.isPending || !loaded}><Save className="mr-2 h-4 w-4"/>{save.isPending ? "Saving…" : "Save strategy"}</Button> : undefined}/>
    <Tabs defaultValue="profile" className="space-y-4">
      <TabsList className="grid w-full max-w-md grid-cols-2">
        <TabsTrigger value="profile">Company Content & Strategy</TabsTrigger>
        <TabsTrigger value="holidays">Company Holidays</TabsTrigger>
      </TabsList>
      <TabsContent value="profile" className="space-y-5">
    {profile.isLoading ? <p className="text-sm text-muted-foreground">Loading company strategy…</p> : <div className="grid gap-5 xl:grid-cols-[1.15fr_.85fr]">
      <div className="space-y-5">
        <Panel title="Corporate identity"><div className="grid gap-4">
          <div className="space-y-1.5"><Label>Company name</Label><Input disabled={!canEdit} value={form.company_name} onChange={e => setForm({...form,company_name:e.target.value})}/></div>
          <div className="space-y-1.5"><Label>Vision</Label><Textarea disabled={!canEdit} rows={4} placeholder="What does the company ultimately want to become?" value={form.vision} onChange={e => setForm({...form,vision:e.target.value})}/></div>
          <div className="space-y-1.5"><Label>Mission</Label><Textarea disabled={!canEdit} rows={4} placeholder="Why does the company exist, who does it serve and how?" value={form.mission} onChange={e => setForm({...form,mission:e.target.value})}/></div>
          <div className="space-y-1.5"><Label>Long-term direction</Label><Textarea disabled={!canEdit} rows={3} value={form.long_term_direction} onChange={e => setForm({...form,long_term_direction:e.target.value})}/></div>
        </div></Panel>
        <Panel title="Core values and strategic pillars"><div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-1.5"><Label>Core values</Label><Textarea disabled={!canEdit} rows={7} placeholder={"Integrity\nAccountability\nProfessionalism"} value={form.core_values.join("\n")} onChange={e => setForm({...form,core_values:parseLines(e.target.value)})}/><p className="text-xs text-muted-foreground">Enter one value per line.</p></div>
          <div className="space-y-1.5"><Label>Strategic pillars</Label><Textarea disabled={!canEdit} rows={7} placeholder={"Customer trust\nOperational excellence\nSustainable growth"} value={form.strategic_pillars.join("\n")} onChange={e => setForm({...form,strategic_pillars:parseLines(e.target.value)})}/><p className="text-xs text-muted-foreground">Enter one priority per line.</p></div>
        </div></Panel>
      </div>
      <div className="space-y-5">
        <Panel title="Strategy at a glance"><div className="space-y-4">
          <div className="rounded-xl border bg-muted/30 p-4"><div className="mb-2 flex items-center gap-2 text-sm font-semibold"><Compass className="h-4 w-4 text-primary"/>Vision</div><p className="whitespace-pre-wrap text-sm text-muted-foreground">{form.vision || "Your company vision will appear here."}</p></div>
          <div className="rounded-xl border bg-muted/30 p-4"><div className="mb-2 flex items-center gap-2 text-sm font-semibold"><Target className="h-4 w-4 text-primary"/>Mission</div><p className="whitespace-pre-wrap text-sm text-muted-foreground">{form.mission || "Your company mission will appear here."}</p></div>
          <div><p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Strategic pillars</p><div className="flex flex-wrap gap-2">{form.strategic_pillars.length ? form.strategic_pillars.map(v => <span key={v} className="rounded-full border bg-background px-3 py-1.5 text-xs">{v}</span>) : <p className="text-sm text-muted-foreground">No pillars defined yet.</p>}</div></div>
        </div></Panel>
        <div className="rounded-xl border border-primary/15 bg-primary/[0.04] p-4 text-sm text-muted-foreground">Company objectives and key results measure delivery against this strategy. Keep the vision stable and update measurable objectives as priorities change.</div>
      </div>
    </div>}
    <StrategicIdeas />
      </TabsContent>
      <TabsContent value="holidays">
        <GlobalHolidaysPage />
      </TabsContent>
    </Tabs>
  </AppShell>;
}
