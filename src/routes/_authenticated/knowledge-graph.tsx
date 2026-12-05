import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Network, Plus, RefreshCw, Search, Share2 } from "lucide-react";
import { AppShell, PageHeader } from "@/components/AppShell";
import { DataEmptyState, ErrorState } from "@/components/LoadingStates";
import { NoAccess, StatusPill } from "@/components/records";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";
import { allows } from "@/lib/rbac";

export const Route = createFileRoute("/_authenticated/knowledge-graph")({
  head: () => ({ meta: [{ title: "Knowledge Graph — Kalexi Brokerage" }, { name: "robots", content: "noindex" }] }),
  component: KnowledgeGraphPage,
});

type Entity = { id: string; entity_type: string; canonical_name: string; aliases: string[]; description: string | null; verification_status: string; created_at: string };
type Relationship = { id: string; from_entity_id: string; to_entity_id: string; relationship_type: string; description: string | null; verification_status: string; created_at: string };

function KnowledgeGraphPage() {
  const { data: session } = useSession();
  const access = session?.access;
  const qc = useQueryClient();
  const [term, setTerm] = useState("");
  const [showEntity, setShowEntity] = useState(false);
  const [showLink, setShowLink] = useState(false);
  const [name, setName] = useState("");
  const [kind, setKind] = useState("person");
  const [description, setDescription] = useState("");
  const [fromId, setFromId] = useState("");
  const [toId, setToId] = useState("");
  const [relationshipType, setRelationshipType] = useState("");
  const [relationshipDescription, setRelationshipDescription] = useState("");

  const entities = useQuery({
    queryKey: ["knowledge-graph-entities"],
    enabled: allows(access, "research.view"),
    queryFn: async () => { const { data, error } = await supabase.from("intelligence_entities").select("id, entity_type, canonical_name, aliases, description, verification_status, created_at").order("updated_at", { ascending: false }).limit(500); if (error) throw error; return (data ?? []) as Entity[]; },
  });
  const relationships = useQuery({
    queryKey: ["knowledge-graph-relationships"],
    enabled: allows(access, "research.view"),
    queryFn: async () => { const { data, error } = await supabase.from("intelligence_relationships").select("id, from_entity_id, to_entity_id, relationship_type, description, verification_status, created_at").order("created_at", { ascending: false }).limit(1000); if (error) throw error; return (data ?? []) as Relationship[]; },
  });
  const createEntity = useMutation({
    mutationFn: async () => { const canonical = name.trim(); const { error } = await supabase.from("intelligence_entities").insert({ entity_type: kind, canonical_name: canonical, normalized_name: canonical.toLocaleLowerCase(), description: description.trim() || null, created_by: session?.userId }); if (error) throw error; },
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ["knowledge-graph-entities"] }); setName(""); setDescription(""); setShowEntity(false); },
  });
  const createRelationship = useMutation({
    mutationFn: async () => { const { error } = await supabase.from("intelligence_relationships").insert({ from_entity_id: fromId, to_entity_id: toId, relationship_type: relationshipType.trim(), description: relationshipDescription.trim() || null, created_by: session?.userId }); if (error) throw error; },
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ["knowledge-graph-relationships"] }); setFromId(""); setToId(""); setRelationshipType(""); setRelationshipDescription(""); setShowLink(false); },
  });

  const filtered = useMemo(() => (entities.data ?? []).filter((e) => [e.canonical_name, e.entity_type, e.description ?? "", ...(e.aliases ?? [])].join(" ").toLowerCase().includes(term.toLowerCase())), [entities.data, term]);
  const names = useMemo(() => new Map((entities.data ?? []).map((e) => [e.id, e.canonical_name])), [entities.data]);

  if (!allows(access, "research.view")) return <AppShell><PageHeader title="Knowledge Graph" /><NoAccess module="Research & Intelligence" /></AppShell>;

  return <AppShell>
    <PageHeader title="Knowledge Graph" description="A searchable map of people, companies, properties, locations and their recorded relationships." actions={<Button variant="outline" onClick={() => { void entities.refetch(); void relationships.refetch(); }}><RefreshCw className="mr-2 h-4 w-4" />Refresh</Button>} />
    <section className="mb-5 grid gap-4 sm:grid-cols-3"><Metric label="Recorded entities" value={entities.data?.length ?? 0} /><Metric label="Recorded relationships" value={relationships.data?.length ?? 0} /><Metric label="Needs review" value={(entities.data ?? []).filter((e) => ["unverified","needs_review","disputed"].includes(e.verification_status)).length} /></section>
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3"><div className="relative min-w-[220px] flex-1"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input className="pl-9" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search names, aliases, types or descriptions" /></div><div className="flex flex-wrap gap-2">{allows(access,"research.create") ? <><Button variant="outline" onClick={() => setShowLink((v) => !v)}><Share2 className="mr-2 h-4 w-4" />Connect entities</Button><Button onClick={() => setShowEntity((v) => !v)}><Plus className="mr-2 h-4 w-4" />Add entity</Button></> : null}</div></div>
    {showEntity ? <Card className="mb-5"><CardContent className="p-5"><h2 className="mb-4 font-semibold">Add a knowledge entity</h2><form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); createEntity.mutate(); }}><div className="space-y-1"><Label>Entity name *</Label><Input required value={name} onChange={(e) => setName(e.target.value)} maxLength={180} /></div><div className="space-y-1"><Label>Entity type</Label><select className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={kind} onChange={(e) => setKind(e.target.value)}>{["person","company","property","location","transaction","document","other"].map((x) => <option key={x} value={x}>{x}</option>)}</select></div><div className="space-y-1 sm:col-span-2"><Label>Description / context</Label><Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} maxLength={2000} /></div>{createEntity.isError ? <p className="text-sm text-destructive sm:col-span-2">{createEntity.error.message}</p> : null}<div className="flex gap-2 sm:col-span-2"><Button type="submit" disabled={createEntity.isPending}>{createEntity.isPending ? "Saving..." : "Save entity"}</Button><Button type="button" variant="outline" onClick={() => setShowEntity(false)}>Cancel</Button></div></form></CardContent></Card> : null}
    {showLink ? <Card className="mb-5"><CardContent className="p-5"><h2 className="mb-4 font-semibold">Record a relationship</h2><form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); createRelationship.mutate(); }}><div className="space-y-1"><Label>From entity *</Label><select required className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={fromId} onChange={(e) => setFromId(e.target.value)}><option value="">Select entity</option>{(entities.data ?? []).map((x) => <option key={x.id} value={x.id}>{x.canonical_name}</option>)}</select></div><div className="space-y-1"><Label>To entity *</Label><select required className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={toId} onChange={(e) => setToId(e.target.value)}><option value="">Select entity</option>{(entities.data ?? []).filter((x) => x.id !== fromId).map((x) => <option key={x.id} value={x.id}>{x.canonical_name}</option>)}</select></div><div className="space-y-1"><Label>Relationship type *</Label><Input required value={relationshipType} onChange={(e) => setRelationshipType(e.target.value)} placeholder="e.g. owns, represents, located in" maxLength={100} /></div><div className="space-y-1"><Label>Evidence / notes</Label><Input value={relationshipDescription} onChange={(e) => setRelationshipDescription(e.target.value)} maxLength={500} /></div>{createRelationship.isError ? <p className="text-sm text-destructive sm:col-span-2">{createRelationship.error.message}</p> : null}<div className="flex gap-2 sm:col-span-2"><Button type="submit" disabled={createRelationship.isPending || !fromId || !toId}>{createRelationship.isPending ? "Saving..." : "Save relationship"}</Button><Button type="button" variant="outline" onClick={() => setShowLink(false)}>Cancel</Button></div></form></CardContent></Card> : null}
    {entities.isLoading ? <Card className="h-40 animate-pulse bg-muted/40" /> : entities.isError ? <ErrorState title="Knowledge entities could not be loaded" description="Check research permissions and database access." onRetry={() => void entities.refetch()} /> : filtered.length ? <div className="grid items-start gap-4 sm:grid-cols-2 xl:grid-cols-3">{filtered.map((e) => <Card key={e.id}><CardContent className="space-y-2 p-4"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="text-[10px] uppercase tracking-wider text-muted-foreground">{e.entity_type}</p><h2 className="break-words font-semibold">{e.canonical_name}</h2></div><StatusPill value={e.verification_status} /></div><p className="text-sm text-muted-foreground">{e.description || "No description recorded."}</p>{e.aliases?.length ? <p className="text-xs text-muted-foreground">Aliases: {e.aliases.join(", ")}</p> : null}<p className="border-t pt-2 text-xs text-muted-foreground">{(relationships.data ?? []).filter((r) => r.from_entity_id === e.id || r.to_entity_id === e.id).length} linked relationships</p></CardContent></Card>)}</div> : <DataEmptyState title="No matching knowledge entities" description={term ? "Try a different search term." : "Add entities to begin building the company knowledge graph."} />}
    <Card className="mt-7"><CardContent className="p-5"><div className="mb-4 flex items-center gap-2"><Network className="h-5 w-5 text-primary" /><h2 className="font-semibold">Recorded relationships</h2></div>{relationships.isError ? <p className="text-sm text-destructive">Relationships could not be loaded.</p> : relationships.data?.length ? <div className="space-y-3">{relationships.data.slice(0,100).map((r) => <div key={r.id} className="flex flex-wrap items-center gap-2 border-b pb-3 text-sm last:border-0"><span className="font-medium">{names.get(r.from_entity_id) ?? "Unknown entity"}</span><span className="rounded-full bg-primary/10 px-2 py-1 text-xs text-primary">{r.relationship_type}</span><span className="font-medium">{names.get(r.to_entity_id) ?? "Unknown entity"}</span><span className="ml-auto"><StatusPill value={r.verification_status} /></span>{r.description ? <p className="w-full text-xs text-muted-foreground">{r.description}</p> : null}</div>)}</div> : <DataEmptyState title="No relationships recorded" description="Connect two entities to document how they are related." />}</CardContent></Card>
  </AppShell>;
}
function Metric({ label, value }: { label: string; value: number }) { return <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{value.toLocaleString()}</p></CardContent></Card>; }
