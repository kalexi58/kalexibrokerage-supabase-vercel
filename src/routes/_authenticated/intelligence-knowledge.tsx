import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { BrainCircuit, Database, GitBranch, Plus, RefreshCw, ShieldCheck, Network, BookOpen, Search } from "lucide-react";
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
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/intelligence-knowledge")({
  head: () => ({ meta: [{ title: "Knowledge Graph — Kalexi Brokerage" }, { name: "robots", content: "noindex" }] }),
  component: KnowledgeGraphPage,
});

type Entity = { id: string; entity_type: string; canonical_name: string; aliases: string[]; description: string | null; verification_status: string; created_at: string };
type Memory = { id: string; memory_type: string; subject: string; content: string; verification_status: string; source_url: string | null; source_title: string | null; created_at: string };
type Relationship = { id: string; from_entity_id: string; to_entity_id: string; relationship_type: string; description: string | null; verification_status: string; created_at: string };

function KnowledgeGraphPage() {
  const { data: session } = useSession();
  const canView = allows(session?.access, "research.view");
  const canCreate = allows(session?.access, "research.create");
  const canReview = allows(session?.access, "research.edit");
  const [entities, setEntities] = useState<Entity[]>([]);
  const [memories, setMemories] = useState<Memory[]>([]);
  const [relationships, setRelationships] = useState<Relationship[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [type, setType] = useState("property");
  const [description, setDescription] = useState("");
  const [aliases, setAliases] = useState("");
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [fromEntity, setFromEntity] = useState("");
  const [toEntity, setToEntity] = useState("");
  const [relationshipType, setRelationshipType] = useState("associated_with");
  const [relationshipDescription, setRelationshipDescription] = useState("");
  const [memorySubject, setMemorySubject] = useState("");
  const [memoryContent, setMemoryContent] = useState("");
  const [memorySource, setMemorySource] = useState("");

  async function load() {
    setLoading(true);
    const [e, m, r] = await Promise.all([
      supabase.from("intelligence_entities").select("id,entity_type,canonical_name,aliases,description,verification_status,created_at").order("created_at", { ascending: false }).limit(250),
      supabase.from("research_intelligence_memory").select("id,memory_type,subject,content,verification_status,source_url,source_title,created_at").order("created_at", { ascending: false }).limit(150),
      supabase.from("intelligence_relationships").select("id,from_entity_id,to_entity_id,relationship_type,description,verification_status,created_at").order("created_at", { ascending: false }).limit(250),
    ]);
    if (e.error) toast.error("Knowledge entities: " + e.error.message);
    if (m.error) toast.error("Research memory: " + m.error.message);
    if (r.error) toast.error("Knowledge relationships: " + r.error.message);
    const nextEntities = (e.data ?? []) as Entity[];
    setEntities(nextEntities);
    setMemories((m.data ?? []) as Memory[]);
    setRelationships((r.data ?? []) as Relationship[]);
    setFromEntity(current => current || nextEntities[0]?.id || "");
    setToEntity(current => current || nextEntities[1]?.id || "");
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

  async function addRelationship(event: React.FormEvent) {
    event.preventDefault();
    if (!fromEntity || !toEntity || fromEntity === toEntity) return toast.error("Choose two different entities.");
    const { error } = await supabase.from("intelligence_relationships").insert({
      from_entity_id: fromEntity, to_entity_id: toEntity, relationship_type: relationshipType.trim(),
      description: relationshipDescription.trim() || null, verification_status: "needs_review", created_by: session?.userId,
    });
    if (error) return toast.error(error.message);
    toast.success("Relationship saved for review.");
    setRelationshipDescription(""); void load();
  }

  async function addMemory(event: React.FormEvent) {
    event.preventDefault();
    if (!memorySubject.trim() || !memoryContent.trim()) return toast.error("Enter a subject and the research note.");
    const { error } = await supabase.from("research_intelligence_memory").insert({
      memory_type: "research_note", subject: memorySubject.trim(), content: memoryContent.trim(),
      source_url: memorySource.trim() || null, verification_status: "needs_review", created_by: session?.userId,
    });
    if (error) return toast.error(error.message);
    toast.success("Research note saved to institutional memory.");
    setMemorySubject(""); setMemoryContent(""); setMemorySource(""); void load();
  }

  async function setStatus(table: "intelligence_entities" | "intelligence_relationships" | "research_intelligence_memory", id: string, status: string) {
    const patch: Record<string, unknown> = { verification_status: status };
    if (["verified","rejected","disputed","corroborated"].includes(status)) { patch.reviewed_by = session?.userId; patch.reviewed_at = new Date().toISOString(); }
    const { error } = await supabase.from(table as any).update(patch).eq("id", id);
    if (error) return toast.error(error.message);
    toast.success("Verification status updated."); void load();
  }

  const visible = useMemo(() => entities.filter(e =>
    (filter === "all" || e.verification_status === filter) &&
    (!search.trim() || [e.canonical_name, e.entity_type, e.description || "", ...(e.aliases || [])].join(" ").toLowerCase().includes(search.toLowerCase()))
  ), [entities, filter, search]);
  const entityName = (id: string) => entities.find(e => e.id === id)?.canonical_name || "Unknown entity";
  const verified = entities.filter(e => e.verification_status === "verified").length;
  const review = entities.filter(e => ["needs_review","unverified"].includes(e.verification_status)).length;
  if (!canView) return <AppShell><PageHeader title="Knowledge Graph"/><NoAccess module="Research Intelligence"/></AppShell>;

  return <AppShell><div className="space-y-6">
    <PageHeader title="Kalexi Knowledge Graph" description="Create entities, connect relationships, preserve research notes and review evidence." actions={<Button variant="outline" onClick={() => void load()}><RefreshCw size={15} className="mr-2"/>Refresh</Button>}/>
    <div className="rounded-3xl bg-gradient-to-br from-[#081b34] via-[#123b67] to-[#1767a5] p-6 text-white"><div className="flex items-center gap-2 text-xs font-semibold tracking-[.2em] text-cyan-200"><BrainCircuit size={18}/> INSTITUTIONAL MEMORY</div><h2 className="mt-3 text-2xl font-bold">Knowledge that compounds.</h2><p className="mt-2 max-w-2xl text-sm leading-6 text-blue-100">Kalexi retains reviewable entities, relationships and sourced findings. Unverified entries remain clearly marked and never become facts automatically.</p></div>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Card className="p-4"><Database className="mb-2 text-primary"/><p className="text-2xl font-bold">{entities.length}</p><p className="text-xs text-muted-foreground">Knowledge entities</p></Card><Card className="p-4"><ShieldCheck className="mb-2 text-emerald-600"/><p className="text-2xl font-bold">{verified}</p><p className="text-xs text-muted-foreground">Verified entities</p></Card><Card className="p-4"><GitBranch className="mb-2 text-amber-600"/><p className="text-2xl font-bold">{review}</p><p className="text-xs text-muted-foreground">Awaiting review</p></Card><Card className="p-4"><Network className="mb-2 text-primary"/><p className="text-2xl font-bold">{relationships.length}</p><p className="text-xs text-muted-foreground">Recorded relationships</p></Card></div>
    {canCreate && <div className="grid gap-4 xl:grid-cols-2">
      <Card className="p-5"><div className="mb-4 flex items-center gap-2 font-semibold"><Plus size={18}/> Add knowledge entity</div><form onSubmit={addEntity} className="grid gap-3 sm:grid-cols-2"><Input value={name} onChange={e=>setName(e.target.value)} placeholder="Entity name" required/><Select value={type} onValueChange={setType}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent>{["person","company","property","location","transaction","document","other"].map(x=><SelectItem key={x} value={x}>{x.replace("_"," ")}</SelectItem>)}</SelectContent></Select><Input value={aliases} onChange={e=>setAliases(e.target.value)} placeholder="Aliases, separated by commas"/><Input value={description} onChange={e=>setDescription(e.target.value)} placeholder="Short description"/><div className="sm:col-span-2"><Button type="submit">Add to knowledge graph</Button></div></form></Card>
      <Card className="p-5"><div className="mb-4 flex items-center gap-2 font-semibold"><Network size={18}/> Connect two entities</div><form onSubmit={addRelationship} className="space-y-3"><Select value={fromEntity} onValueChange={setFromEntity}><SelectTrigger><SelectValue placeholder="First entity"/></SelectTrigger><SelectContent>{entities.map(e=><SelectItem key={e.id} value={e.id}>{e.canonical_name} · {e.entity_type}</SelectItem>)}</SelectContent></Select><Input value={relationshipType} onChange={e=>setRelationshipType(e.target.value)} placeholder="Relationship, e.g. owns / director_of" required/><Select value={toEntity} onValueChange={setToEntity}><SelectTrigger><SelectValue placeholder="Related entity"/></SelectTrigger><SelectContent>{entities.map(e=><SelectItem key={e.id} value={e.id}>{e.canonical_name} · {e.entity_type}</SelectItem>)}</SelectContent></Select><Input value={relationshipDescription} onChange={e=>setRelationshipDescription(e.target.value)} placeholder="Evidence / explanation (optional)"/><Button type="submit" disabled={entities.length<2}>Save relationship</Button></form></Card>
      <Card className="p-5 xl:col-span-2"><div className="mb-4 flex items-center gap-2 font-semibold"><BookOpen size={18}/> Save research memory</div><form onSubmit={addMemory} className="grid gap-3 sm:grid-cols-2"><Input value={memorySubject} onChange={e=>setMemorySubject(e.target.value)} placeholder="Subject or finding title" required/><Input value={memorySource} onChange={e=>setMemorySource(e.target.value)} placeholder="Source URL (optional)"/><Textarea className="sm:col-span-2" rows={3} value={memoryContent} onChange={e=>setMemoryContent(e.target.value)} placeholder="Record a finding, source context, investigator note or correction..." required/><div className="sm:col-span-2"><Button type="submit">Save to institutional memory</Button></div></form></Card>
    </div>}
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><h2 className="font-semibold">Entities and verification</h2><div className="flex flex-wrap gap-2"><div className="relative"><Search size={15} className="absolute left-3 top-3 text-muted-foreground"/><Input value={search} onChange={e=>setSearch(e.target.value)} className="pl-9 sm:w-64" placeholder="Search entities and aliases"/></div><Select value={filter} onValueChange={setFilter}><SelectTrigger className="w-48"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="all">All statuses</SelectItem>{["needs_review","unverified","corroborated","verified","disputed","rejected"].map(x=><SelectItem key={x} value={x}>{x.replace("_"," ")}</SelectItem>)}</SelectContent></Select></div></div>
    <div className="grid gap-3 lg:grid-cols-2">{visible.map(e=><Card key={e.id} className="p-4"><div className="flex flex-wrap items-start justify-between gap-2"><div><div className="font-semibold">{e.canonical_name}</div><div className="mt-1 text-xs text-muted-foreground">{e.entity_type} · {e.aliases?.join(", ") || "No aliases"}</div></div><Badge variant={e.verification_status==="verified"?"default":"outline"}>{e.verification_status.replace("_"," ")}</Badge></div>{e.description && <p className="mt-3 text-sm text-muted-foreground">{e.description}</p>}{canReview && <div className="mt-3 flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={()=>void setStatus("intelligence_entities",e.id,"verified")}>Verify</Button><Button size="sm" variant="outline" onClick={()=>void setStatus("intelligence_entities",e.id,"disputed")}>Dispute</Button><Button size="sm" variant="ghost" onClick={()=>void setStatus("intelligence_entities",e.id,"rejected")}>Reject</Button></div>}</Card>)}</div>
    {!loading && visible.length===0 && <Card className="p-8 text-center text-sm text-muted-foreground">No matching entities yet. Add entities or broaden the search.</Card>}
    <Card className="p-5"><h2 className="mb-3 font-semibold">Relationships</h2><div className="space-y-3">{relationships.map(r=><div key={r.id} className="rounded-xl border p-3"><div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm">{entityName(r.from_entity_id)} <span className="text-primary">→ {r.relationship_type.replaceAll("_"," ")} →</span> {entityName(r.to_entity_id)}</strong><Badge variant="outline">{r.verification_status}</Badge></div>{r.description && <p className="mt-2 text-sm text-muted-foreground">{r.description}</p>}{canReview && <div className="mt-2 flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={()=>void setStatus("intelligence_relationships",r.id,"verified")}>Verify</Button><Button size="sm" variant="outline" onClick={()=>void setStatus("intelligence_relationships",r.id,"disputed")}>Dispute</Button><Button size="sm" variant="ghost" onClick={()=>void setStatus("intelligence_relationships",r.id,"rejected")}>Reject</Button></div>}</div>)}{!loading && relationships.length===0 && <p className="text-sm text-muted-foreground">No relationships recorded yet.</p>}</div></Card>
    <Card className="p-5"><h2 className="mb-3 font-semibold">Research memory</h2><p className="mb-4 text-xs text-muted-foreground">Persistent investigator notes and source records. Verification status remains separate from AI-generated analysis.</p><div className="space-y-3">{memories.map(m=><div key={m.id} className="border-b pb-3 last:border-0"><div className="flex flex-wrap justify-between gap-2"><strong className="text-sm">{m.subject}</strong><Badge variant="outline">{m.verification_status}</Badge></div><p className="mt-1 text-sm text-muted-foreground">{m.content}</p>{m.source_url && <a href={m.source_url} target="_blank" rel="noreferrer" className="mt-1 inline-block break-all text-xs text-primary underline">{m.source_title || m.source_url}</a>}<p className="mt-1 text-[11px] text-muted-foreground">{m.memory_type} · {new Date(m.created_at).toLocaleString()}</p>{canReview && <div className="mt-2 flex gap-2"><Button size="sm" variant="outline" onClick={()=>void setStatus("research_intelligence_memory",m.id,"verified")}>Verify note</Button><Button size="sm" variant="ghost" onClick={()=>void setStatus("research_intelligence_memory",m.id,"disputed")}>Dispute</Button></div>}</div>)}{!loading && memories.length===0 && <p className="text-sm text-muted-foreground">No research memory records found.</p>}</div></Card>
    <p className="text-xs text-muted-foreground">Knowledge graph entities, links and notes remain suggestions until reviewed. Similar names do not establish identity, ownership or control.</p>
  </div></AppShell>;
}
