import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CalendarClock, ClipboardCheck, LocateFixed, MapPin, Plus, RefreshCw, ShieldCheck } from "lucide-react";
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

export const Route = createFileRoute("/_authenticated/land-watch")({
  head: () => ({ meta: [{ title: "Kalexi Land Watch — Kalexi Brokerage" }, { name: "robots", content: "noindex" }] }),
  component: LandWatchPage,
});

type Site = {
  id: string; site_ref: string; site_name: string; owner_name: string; owner_contact: string | null;
  district: string | null; county: string | null; subcounty: string | null; parish: string | null;
  village: string | null; address: string | null; title_reference: string | null; tenure_type: string | null;
  block_number: string | null; plot_number: string | null; land_size: number | null; land_size_unit: string;
  monitoring_frequency: string; next_inspection_at: string | null; status: string; notes: string | null;
  boundary_description: string | null;
};
type Inspection = { id: string; inspection_ref: string; site_id: string; inspected_at: string; inspection_type: string; condition: string; summary: string };
type Incident = { id: string; incident_ref: string; site_id: string; incident_type: string; severity: string; description: string; status: string; created_at: string };

function LandWatchPage() {
  const { data: session } = useSession();
  const access = session?.access;
  const qc = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [siteName, setSiteName] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [ownerContact, setOwnerContact] = useState("");
  const [district, setDistrict] = useState("");
  const [location, setLocation] = useState("");
  const [titleRef, setTitleRef] = useState("");
  const [boundary, setBoundary] = useState("");
  const [frequency, setFrequency] = useState("monthly");
  const [notes, setNotes] = useState("");

  const sites = useQuery({
    queryKey: ["land-watch-sites"], enabled: allows(access, "land_watch.view"),
    queryFn: async () => { const { data, error } = await supabase.from("land_watch_sites").select("*").order("next_inspection_at", { ascending: true, nullsFirst: false }).limit(500); if (error) throw error; return (data ?? []) as Site[]; },
  });
  const inspections = useQuery({
    queryKey: ["land-watch-inspections"], enabled: allows(access, "land_watch.view"),
    queryFn: async () => { const { data, error } = await supabase.from("land_watch_inspections").select("id, inspection_ref, site_id, inspected_at, inspection_type, condition, summary").order("inspected_at", { ascending: false }).limit(100); if (error) throw error; return (data ?? []) as Inspection[]; },
  });
  const incidents = useQuery({
    queryKey: ["land-watch-incidents"], enabled: allows(access, "land_watch.view"),
    queryFn: async () => { const { data, error } = await supabase.from("land_watch_incidents").select("id, incident_ref, site_id, incident_type, severity, description, status, created_at").order("created_at", { ascending: false }).limit(100); if (error) throw error; return (data ?? []) as Incident[]; },
  });
  const createSite = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("land_watch_sites").insert({
        site_name: siteName.trim(), owner_name: ownerName.trim(), owner_contact: ownerContact.trim() || null,
        district: district.trim() || null, address: location.trim() || null, title_reference: titleRef.trim() || null,
        boundary_description: boundary.trim() || null, monitoring_frequency: frequency, notes: notes.trim() || null,
        created_by: session?.userId,
      });
      if (error) throw error;
    },
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ["land-watch-sites"] }); setShowForm(false); setSiteName(""); setOwnerName(""); setOwnerContact(""); setDistrict(""); setLocation(""); setTitleRef(""); setBoundary(""); setNotes(""); },
  });

  const bySite = useMemo(() => new Map((sites.data ?? []).map((site) => [site.id, site.site_name])), [sites.data]);
  const due = (sites.data ?? []).filter((s) => s.status === "active" && s.next_inspection_at && new Date(s.next_inspection_at) <= new Date()).length;
  const attention = (sites.data ?? []).filter((s) => s.status === "attention_required").length;
  const openIncidents = (incidents.data ?? []).filter((i) => !["resolved", "closed"].includes(i.status)).length;

  if (!allows(access, "land_watch.view")) return <AppShell><PageHeader title="Kalexi Land Watch" /><NoAccess module="Kalexi Land Watch" /></AppShell>;

  return <AppShell>
    <PageHeader title="Kalexi Land Watch" description="Scheduled land inspections, boundary observation, site evidence and incident monitoring." actions={<div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => { void sites.refetch(); void inspections.refetch(); void incidents.refetch(); }}><RefreshCw className="mr-2 h-4 w-4" />Refresh</Button>{allows(access, "land_watch.create") ? <Button onClick={() => setShowForm((v) => !v)}><Plus className="mr-2 h-4 w-4" />Register monitored land</Button> : null}</div>} />

    {showForm ? <Card className="mb-6 border-primary/20"><CardContent className="p-5"><h2 className="mb-4 text-lg font-semibold">Register a Land Watch site</h2><form className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" onSubmit={(e) => { e.preventDefault(); createSite.mutate(); }}>
      <div className="space-y-1.5"><Label>Site / property name *</Label><Input required value={siteName} onChange={(e) => setSiteName(e.target.value)} maxLength={160} /></div>
      <div className="space-y-1.5"><Label>Owner name *</Label><Input required value={ownerName} onChange={(e) => setOwnerName(e.target.value)} maxLength={160} /></div>
      <div className="space-y-1.5"><Label>Owner contact</Label><Input value={ownerContact} onChange={(e) => setOwnerContact(e.target.value)} maxLength={80} /></div>
      <div className="space-y-1.5"><Label>District</Label><Input value={district} onChange={(e) => setDistrict(e.target.value)} maxLength={100} /></div>
      <div className="space-y-1.5"><Label>Location / address</Label><Input value={location} onChange={(e) => setLocation(e.target.value)} maxLength={240} /></div>
      <div className="space-y-1.5"><Label>Title / certificate reference</Label><Input value={titleRef} onChange={(e) => setTitleRef(e.target.value)} maxLength={120} /></div>
      <div className="space-y-1.5"><Label>Inspection frequency</Label><select className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={frequency} onChange={(e) => setFrequency(e.target.value)}><option value="weekly">Weekly</option><option value="fortnightly">Fortnightly</option><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="custom">Custom</option></select></div>
      <div className="space-y-1.5 sm:col-span-2"><Label>Boundary description / markers</Label><Input value={boundary} onChange={(e) => setBoundary(e.target.value)} maxLength={500} /></div>
      <div className="space-y-1.5 sm:col-span-2 xl:col-span-3"><Label>Monitoring notes</Label><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={2000} /></div>
      {createSite.isError ? <p className="text-sm text-destructive sm:col-span-2 xl:col-span-3">{createSite.error.message}</p> : null}
      <div className="flex gap-2 sm:col-span-2 xl:col-span-3"><Button type="submit" disabled={createSite.isPending}>{createSite.isPending ? "Saving..." : "Save monitored site"}</Button><Button type="button" variant="outline" onClick={() => setShowForm(false)}>Cancel</Button></div>
    </form></CardContent></Card> : null}

    <section className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Metric icon={LocateFixed} label="Monitored sites" value={sites.data?.length ?? 0} />
      <Metric icon={CalendarClock} label="Inspections overdue" value={due} />
      <Metric icon={AlertTriangle} label="Open incidents" value={openIncidents} />
      <Metric icon={ShieldCheck} label="Sites needing attention" value={attention} />
    </section>

    {sites.isLoading ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{[1,2,3].map((n) => <Card key={n} className="h-44 animate-pulse bg-muted/50" />)}</div> : sites.isError ? <ErrorState title="Land Watch records could not be loaded" description="Check the connection and Land Watch permissions, then retry." onRetry={() => void sites.refetch()} /> : sites.data?.length ? <section className="grid items-start gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {sites.data.map((site) => <Card key={site.id} className="min-w-0 overflow-hidden"><CardContent className="space-y-3 p-5">
        <div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="text-[10px] font-semibold tracking-wider text-muted-foreground">{site.site_ref}</p><h2 className="mt-1 break-words text-base font-semibold">{site.site_name}</h2></div><StatusPill value={site.status} /></div>
        <p className="text-sm text-muted-foreground">{site.owner_name}{site.owner_contact ? ` · ${site.owner_contact}` : ""}</p>
        <p className="flex items-start gap-2 text-sm text-muted-foreground"><MapPin className="mt-0.5 h-4 w-4 shrink-0" />{[site.village, site.parish, site.subcounty, site.county, site.district, site.address].filter(Boolean).join(", ") || "Location not recorded"}</p>
        <div className="grid grid-cols-2 gap-3 border-y py-3 text-sm"><div><p className="text-xs text-muted-foreground">Title / tenure</p><p className="mt-1 font-medium">{site.title_reference || site.tenure_type || "Not recorded"}</p></div><div><p className="text-xs text-muted-foreground">Land size</p><p className="mt-1 font-medium">{site.land_size ? `${site.land_size} ${site.land_size_unit}` : "Not recorded"}</p></div><div><p className="text-xs text-muted-foreground">Monitoring cycle</p><p className="mt-1 font-medium capitalize">{site.monitoring_frequency}</p></div><div><p className="text-xs text-muted-foreground">Next inspection</p><p className="mt-1 font-medium">{site.next_inspection_at ? new Date(site.next_inspection_at).toLocaleDateString() : "Not scheduled"}</p></div></div>
        {site.boundary_description ? <p className="text-xs text-muted-foreground"><strong>Boundary:</strong> {site.boundary_description}</p> : null}
        {site.notes ? <p className="text-xs text-muted-foreground">{site.notes}</p> : null}
        <div className="flex justify-between border-t pt-2 text-xs text-muted-foreground"><span>{(inspections.data ?? []).filter((i) => i.site_id === site.id).length} inspections</span><span>{(incidents.data ?? []).filter((i) => i.site_id === site.id).length} incidents</span></div>
      </CardContent></Card>)}
    </section> : <DataEmptyState title="No land is enrolled in Land Watch" description="Register a site to begin tracking inspections, boundary observations and reported activity." />}

    <section className="mt-8 grid min-w-0 gap-5 2xl:grid-cols-2">
      <Card><CardContent className="p-5"><div className="mb-4 flex items-center gap-2"><ClipboardCheck className="h-5 w-5 text-primary" /><h2 className="font-semibold">Recent inspections</h2></div>{inspections.isError ? <p className="text-sm text-destructive">Inspection history could not be loaded.</p> : inspections.data?.length ? <div className="space-y-3">{inspections.data.slice(0,8).map((i) => <div key={i.id} className="flex min-w-0 items-start justify-between gap-3 border-b pb-3 last:border-0"><div className="min-w-0"><p className="text-xs text-muted-foreground">{i.inspection_ref} · {new Date(i.inspected_at).toLocaleDateString()}</p><p className="mt-1 text-sm font-medium">{bySite.get(i.site_id) ?? "Land Watch site"}</p><p className="mt-1 text-xs text-muted-foreground">{i.summary}</p></div><StatusPill value={i.condition} /></div>)}</div> : <DataEmptyState title="No inspections recorded" description="Completed site visits and boundary checks will appear here." />}</CardContent></Card>
      <Card><CardContent className="p-5"><div className="mb-4 flex items-center gap-2"><AlertTriangle className="h-5 w-5 text-amber-600" /><h2 className="font-semibold">Incidents and alerts</h2></div>{incidents.isError ? <p className="text-sm text-destructive">Incident history could not be loaded.</p> : incidents.data?.length ? <div className="space-y-3">{incidents.data.slice(0,8).map((i) => <div key={i.id} className="flex min-w-0 items-start justify-between gap-3 border-b pb-3 last:border-0"><div className="min-w-0"><p className="text-xs text-muted-foreground">{i.incident_ref} · {new Date(i.created_at).toLocaleDateString()}</p><p className="mt-1 text-sm font-medium">{bySite.get(i.site_id) ?? "Land Watch site"} · {i.incident_type.replaceAll("_"," ")}</p><p className="mt-1 text-xs text-muted-foreground">{i.description}</p></div><div className="shrink-0 text-right"><StatusPill value={i.severity} /><p className="mt-1 text-[10px] capitalize text-muted-foreground">{i.status}</p></div></div>)}</div> : <DataEmptyState title="No incidents recorded" description="Reported encroachment, boundary disturbance or unusual activity will appear here." />}</CardContent></Card>
    </section>
    <p className="mt-5 rounded-lg border bg-muted/30 p-3 text-xs leading-5 text-muted-foreground">Land Watch records inspections and observed indicators to help owners stay informed. Monitoring does not guarantee prevention of encroachment or replace legal advice, surveying or formal boundary resolution.</p>
  </AppShell>;
}

function Metric({ icon: Icon, label, value }: { icon: React.ComponentType<{ className?: string }>; label: string; value: number }) {
  return <Card><CardContent className="flex items-center gap-3 p-4"><span className="rounded-xl bg-primary/10 p-2 text-primary"><Icon className="h-5 w-5" /></span><div className="min-w-0"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{value.toLocaleString()}</p></div></CardContent></Card>;
}
