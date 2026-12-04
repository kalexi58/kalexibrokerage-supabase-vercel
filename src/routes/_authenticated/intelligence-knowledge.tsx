import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { BrainCircuit, Database, GitBranch, Plus, RefreshCw, ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { AppShell, PageHeader } from "@/components/AppShell";
import { useSession } from "@/hooks/useSession";
import { allows } from "@/lib/rbac";
import { NoAccess } from "@/components/records";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/intelligence-knowledge")({
  head: () => ({ meta: [{ title: "Knowledge Graph — Kalexi Brokerage" }, { name: "robots", content: "noindex" }] }),
  component: KnowledgeGraphPage,
});

type Entity = { id: string; entity_type: string; canonical_name: string; aliases: string[]; description: string | null; verification_status: string; created_at: string };
type Memory = { id: string; memory_type: string; subject: string; content: string; verification_status: string; created_at: string };

function KnowledgeGraphPage() {
  const { data: session } = useSession();
  const canView = allows(session?.access, "research.view");
  const canCreate = allows(session?.access, "research.create");
  const canReview = allows(session?.access, "research.edit");
  const [entities, setEntities] = useState<Entity[]>([]);
  const [memories, setMemories] = useState<Memory[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [type, setType] = useState("property");
  const [description, setDescription] = useState("");
  const [aliases, setAliases] = useState("");
  const [filter, setFilter] = useState("all");

  async function load() {
    setLoading(true);
    const [e, m] = await Promise.all([
      supabase.from("intelligence_entities").select("id,entity_type,canonical_name,aliases,description,verification_status,created_at").order("created_at", { ascending: false }).limit(150),
      supabase.from("research_intelligence_memory").select("id,memory_type,subject,content,verification_status,created_at").order("created_at", { ascending: false }).limit(100),
    ]);
    if (e.error) toast.error("Knowledge entities: " + e.error.message);
    if (m.error) toast.error("Research memory: " + m.error.message);
    setEntities((e.data ?? []) as Entity[]);
    setMemories((m.data ?? []) as Memory[]);
    setLoading(false);
  }
  useEffect(() => { if (canView) void load(); }, [canView]);

  async function addEntity(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim()) return toast.error("Enter an entity name.");
    const { error } = await supabase.from("intelligence_entities").insert({
      entity_type: type, canonical_name: name.trim(), normalized_name: name.trim().toLowerCase(),
      aliases: aliases.split(",").map(x => x.trim()).filter(Boolean), description: description.trim() || null,
      verification_status: "needs_review", created_by: session?.userId,
    });
    if (error) return toast.error(error.message);
    toast.success("Entity added to the knowledge graph for review.");
    setName(""); setDescription(""); setAliases(""); void load();
  }

  async function setStatus(id: string, status: string) {
    const patch: Record<string, unknown> = { verification_status: status };
    if (["verified","rejected","disputed","corroborated"].includes(status)) { patch.reviewed_by = session?.userId; patch.reviewed_at = new Date().toISOString(); }
    const { error } = await supabase.from("intelligence_entities").update(patch).eq("id", id);
    if (error) return toast.error(error.message);
    toast.success("Knowledge status updated."); void load();
  }

  const visible = entities.filter(e => filter === "all" || e.verification_status === filter);
  const verified = entities.filter(e => e.verification_status === "verified").length;
  const review = entities.filter(e => ["needs_review","unverified"].includes(e.verification_status)).length;
  if (!canView) return <AppShell><PageHeader title="Knowledge Graph"/><NoAccess module="Research Intelligence"/></AppShell>;

  return <AppShell><div className="space-y-6">
    <PageHeader title="Kalexi Knowledge Graph" description="A persistent, reviewable memory of entities, relationships and investigation findings." actions={<Button variant="outline" onClick={() => void load()}><RefreshCw size={15} className="mr-2"/>Refresh</Button>}/>
    <div className="rounded-3xl bg-gradient-to-br from-[#081b34] via-[#123b67] to-[#1767a5] p-6 text-white"><div className="flex items-center gap-2 text-xs font-semibold tracking-[.2em] text-cyan-200"><BrainCircuit size={18}/> INSTITUTIONAL MEMORY</div><h2 className="mt-3 text-2xl font-bold">Knowledge that compounds.</h2><p className="mt-2 max-w-2xl text-sm leading-6 text-blue-100">Kalexi can retain verified entities, investigator corrections and sourced findings so future property and due-diligence work can reuse relevant knowledge. Unverified entries remain clearly marked and never become facts automatically.</p></div>
    <div className="grid gap-3 sm:grid-cols-3"><Card className="p-4"><Database className="mb-2 text-primary"/><p className="text-2xl font-bold">{entities.length}</p><p className="text-xs text-muted-foreground">Knowledge entities</p></Card><Card className="p-4"><ShieldCheck className="mb-2 text-emerald-600"/><p className="text-2xl font-bold">{verified}</p><p className="text-xs text-muted-foreground">Verified entities</p></Card><Card className="p-4"><GitBranch className="mb-2 text-amber-600"/><p className="text-2xl font-bold">{review}</p><p className="text-xs text-muted-foreground">Awaiting review</p></Card></div>
    {canCreate && <Card className="p-5"><div className="mb-4 flex items-center gap-2 font-semibold"><Plus size={18}/> Add knowledge entity</div><form onSubmit={addEntity} className="grid gap-3 sm:grid-cols-2"><Input value={name} onChange={e=>setName(e.target.value)} placeholder="Entity name" required/><Select value={type} onValueChange={setType}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent>{["person","company","property","location","transaction","document","other"].map(x=><SelectItem key={x} value={x}>{x.replace("_"," ")}</SelectItem>)}</SelectContent></Select><Input value={aliases} onChange={e=>setAliases(e.target.value)} placeholder="Aliases, separated by commas"/><Input value={description} onChange={e=>setDescription(e.target.value)} placeholder="Short description"/><div className="sm:col-span-2"><Button type="submit">Add to knowledge graph</Button></div></form></Card>}
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">Entities and verification</h2><Select value={filter} onValueChange={setFilter}><SelectTrigger className="w-48"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="all">All statuses</SelectItem>{["needs_review","unverified","corroborated","verified","disputed","rejected"].map(x=><SelectItem key={x} value={x}>{x.replace("_"," ")}</SelectItem>)}</SelectContent></Select></div>
    <div className="grid gap-3 lg:grid-cols-2">{visible.map(e=><Card key={e.id} className="p-4"><div className="flex flex-wrap items-start justify-between gap-2"><div><div className="font-semibold">{e.canonical_name}</div><div className="mt-1 text-xs text-muted-foreground">{e.entity_type} · {e.aliases?.join(", ") || "No aliases"}</div></div><Badge variant={e.verification_status==="verified"?"default":"outline"}>{e.verification_status.replace("_"," ")}</Badge></div>{e.description && <p className="mt-3 text-sm text-muted-foreground">{e.description}</p>}{canReview && <div className="mt-3 flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={()=>void setStatus(e.id,"verified")}>Verify</Button><Button size="sm" variant="outline" onClick={()=>void setStatus(e.id,"disputed")}>Dispute</Button><Button size="sm" variant="ghost" onClick={()=>void setStatus(e.id,"rejected")}>Reject</Button></div>}</Card>)}</div>
    {!loading && visible.length===0 && <Card className="p-8 text-center text-sm text-muted-foreground">No matching entities yet. Add entities from reviewed research and property records.</Card>}
    <Card className="p-5"><h2 className="mb-3 font-semibold">Research memory</h2><p className="mb-4 text-xs text-muted-foreground">Existing persistent memory records. Their verification status is retained separately from AI-generated analysis.</p><div className="space-y-3">{memories.map(m=><div key={m.id} className="border-b pb-3 last:border-0"><div className="flex flex-wrap justify-between gap-2"><strong className="text-sm">{m.subject}</strong><Badge variant="outline">{m.verification_status}</Badge></div><p className="mt-1 text-sm text-muted-foreground">{m.content}</p><p className="mt-1 text-[11px] text-muted-foreground">{m.memory_type} · {new Date(m.created_at).toLocaleString()}</p></div>)}{!loading && memories.length===0 && <p className="text-sm text-muted-foreground">No research memory records found.</p>}</div></Card>
    <p className="text-xs text-muted-foreground">Knowledge graph entities and links are suggestions until reviewed. This page does not automatically assert identity or ownership based on name similarity.</p>
  </div></AppShell>;
}
