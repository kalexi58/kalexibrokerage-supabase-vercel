import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, CalendarClock, ClipboardCheck, MapPin, Plus, RefreshCw, Shield, Camera } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { AppShell, PageHeader } from "@/components/AppShell";
import { useSession } from "@/hooks/useSession";
import { allows } from "@/lib/rbac";
import { NoAccess } from "@/components/records";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/land-watch")({
  head: () => ({ meta: [{ title: "Kalexi Land Watch — Kalexi Brokerage" }, { name: "robots", content: "noindex" }] }),
  component: LandWatchPage,
});

type Site = { id: string; property_id?: string | null; site_ref: string; owner_name: string; owner_contact: string | null; site_name: string; district: string | null; county: string | null; subcounty: string | null; village: string | null; land_size: number | null; land_size_unit: string | null; monitoring_frequency: string; next_inspection_at: string | null; status: string; boundary_description: string | null; title_reference?: string | null; tenure_type?: string | null; block_number?: string | null; plot_number?: string | null; survey_plan_reference?: string | null; access_notes?: string | null; notes?: string | null; risk_indicators?: string[] };
type Inspection = { id: string; inspection_ref: string; inspected_at: string; condition: string; summary: string; recommendations?: string | null; latitude: number | null; longitude: number | null; next_inspection_at: string | null; photographs: any[]; documents: any[] };

function LandWatchPage() {
  const { data: session } = useSession();
  const canView = allows(session?.access, "land_watch.view");
  const canCreate = allows(session?.access, "land_watch.create");
  const canEdit = allows(session?.access, "land_watch.edit");
  const [sites, setSites] = useState<Site[]>([]);
  const [properties, setProperties] = useState<any[]>([]);
  const [propertyId, setPropertyId] = useState("");
  const [incidents, setIncidents] = useState<any[]>([]);
  const [inspections, setInspections] = useState<Inspection[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Site | null>(null);
  const [showSiteForm, setShowSiteForm] = useState(false);
  const [editingSiteId, setEditingSiteId] = useState<string | null>(null);
  const [showInspectionForm, setShowInspectionForm] = useState(false);
  const [owner, setOwner] = useState("");
  const [contact, setContact] = useState("");
  const [siteName, setSiteName] = useState("");
  const [district, setDistrict] = useState("");
  const [county, setCounty] = useState("");
  const [village, setVillage] = useState("");
  const [size, setSize] = useState("");
  const [frequency, setFrequency] = useState("monthly");
  const [boundary, setBoundary] = useState("");
  const [titleReference, setTitleReference] = useState("");
  const [tenureType, setTenureType] = useState("freehold");
  const [blockNumber, setBlockNumber] = useState("");
  const [plotNumber, setPlotNumber] = useState("");
  const [surveyPlanReference, setSurveyPlanReference] = useState("");
  const [accessNotes, setAccessNotes] = useState("");
  const [siteNotes, setSiteNotes] = useState("");
  const [riskIndicators, setRiskIndicators] = useState("");
  const [inspectionSummary, setInspectionSummary] = useState("");
  const [inspectionRecommendations, setInspectionRecommendations] = useState("");
  const [condition, setCondition] = useState("satisfactory");
  const [inspectionType, setInspectionType] = useState("routine");
  const [gps, setGps] = useState<{latitude:number;longitude:number;accuracy:number}|null>(null);
  const [evidenceFiles, setEvidenceFiles] = useState<File[]>([]);
  const [incidentType, setIncidentType] = useState("encroachment");
  const [incidentSeverity, setIncidentSeverity] = useState("medium");
  const [incidentDescription, setIncidentDescription] = useState("");

  async function load() {
    setLoading(true);
    const [s, i, p] = await Promise.all([
      supabase.from("land_watch_sites").select("*").order("created_at", { ascending: false }).limit(300),
      supabase.from("land_watch_incidents").select("id,incident_ref,site_id,incident_type,severity,description,status,created_at,occurred_at,resolution_notes").order("created_at", { ascending: false }).limit(100),
      allows(session?.access, "properties.view") ? supabase.from("properties").select("id,property_ref,name,location,client_id,description").order("created_at", { ascending: false }).limit(300) : Promise.resolve({ data: [], error: null }),
    ]);
    if (s.error) toast.error("Land Watch register: " + s.error.message);
    if (i.error) toast.error("Land Watch incidents: " + i.error.message);
    if (p.error) toast.error("Property register: " + p.error.message);
    setSites((s.data ?? []) as Site[]); setIncidents(i.data ?? []); setProperties(p.data ?? []); setLoading(false);
  }
  useEffect(() => { if (canView) void load(); }, [canView]);

  async function selectSite(site: Site) {
    setSelected(site); setShowInspectionForm(false);
    const { data, error } = await supabase.from("land_watch_inspections").select("id,inspection_ref,inspected_at,condition,summary,recommendations,latitude,longitude,next_inspection_at,photographs,documents").eq("site_id", site.id).order("inspected_at", { ascending: false }).limit(30);
    if (error) toast.error(error.message);
    setInspections((data ?? []) as Inspection[]);
  }

  async function chooseProperty(id: string) {
    setPropertyId(id);
    const property = properties.find(p => p.id === id);
    if (!property) return;
    setSiteName(property.name || "");
    setDistrict(property.location || "");
    setBoundary(property.description || "");
    if (property.client_id) {
      const { data } = await supabase.from("clients").select("full_name,phone").eq("id", property.client_id).maybeSingle();
      if (data) { setOwner(data.full_name || ""); setContact(data.phone || ""); }
    }
  }

  async function addSite(e: FormEvent) {
    e.preventDefault();
    if (!owner.trim() || !siteName.trim()) return toast.error("Owner and site name are required.");
    const sitePayload = {
      property_id: propertyId || null,
      owner_name: owner.trim(), owner_contact: contact.trim() || null, site_name: siteName.trim(),
      district: district.trim() || null, county: county.trim() || null, village: village.trim() || null,
      land_size: size ? Number(size) : null, land_size_unit: "acres", monitoring_frequency: frequency,
      boundary_description: boundary.trim() || null, title_reference: titleReference.trim() || null,
      tenure_type: tenureType, block_number: blockNumber.trim() || null, plot_number: plotNumber.trim() || null,
      survey_plan_reference: surveyPlanReference.trim() || null, access_notes: accessNotes.trim() || null,
      notes: siteNotes.trim() || null, risk_indicators: riskIndicators.split(",").map(x=>x.trim()).filter(Boolean),
      assigned_to: session?.userId,
      next_inspection_at: new Date(Date.now() + (frequency==="weekly"?7:frequency==="fortnightly"?14:frequency==="quarterly"?90:30)*86400000).toISOString(),
    };
    const result = editingSiteId
      ? await supabase.from("land_watch_sites").update(sitePayload).eq("id", editingSiteId)
      : await supabase.from("land_watch_sites").insert({ ...sitePayload, created_by: session?.userId });
    if (result.error) return toast.error(result.error.message);
    if (editingSiteId && selected?.id === editingSiteId) setSelected({ ...selected, ...sitePayload });
    toast.success(editingSiteId ? "Land Watch property updated." : "Property enrolled in Kalexi Land Watch.");
    setOwner(""); setContact(""); setSiteName(""); setDistrict(""); setCounty(""); setVillage(""); setSize(""); setBoundary(""); setTitleReference(""); setTenureType("freehold"); setBlockNumber(""); setPlotNumber(""); setSurveyPlanReference(""); setAccessNotes(""); setSiteNotes(""); setRiskIndicators(""); setEditingSiteId(null); setShowSiteForm(false); void load();
  }

  function editSite(site: Site) {
    if (!canEdit) return toast.error("Land Watch edit permission is required.");
    setEditingSiteId(site.id);
    setPropertyId(site.property_id || "");
    setOwner(site.owner_name || ""); setContact(site.owner_contact || ""); setSiteName(site.site_name || "");
    setDistrict(site.district || ""); setCounty(site.county || ""); setVillage(site.village || "");
    setSize(site.land_size == null ? "" : String(site.land_size)); setFrequency(site.monitoring_frequency || "monthly");
    setBoundary(site.boundary_description || ""); setTitleReference(site.title_reference || "");
    setTenureType(site.tenure_type || "unknown"); setBlockNumber(site.block_number || "");
    setPlotNumber(site.plot_number || ""); setSurveyPlanReference(site.survey_plan_reference || "");
    setAccessNotes(site.access_notes || ""); setSiteNotes(site.notes || "");
    setRiskIndicators((site.risk_indicators || []).join(", "));
    setShowSiteForm(true);
  }

  function captureGps() {
    if (!navigator.geolocation) return toast.error("GPS is not available on this device.");
    navigator.geolocation.getCurrentPosition(
      p => { setGps({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy }); toast.success("Inspection GPS captured."); },
      e => toast.error(e.message || "Could not capture GPS. Check device permissions."),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  }

  async function addInspection(e: FormEvent) {
    e.preventDefault();
    if (!selected || !inspectionSummary.trim()) return toast.error("Select a site and enter the inspection summary.");
    const next = new Date(Date.now() + (selected.monitoring_frequency==="weekly"?7:selected.monitoring_frequency==="fortnightly"?14:selected.monitoring_frequency==="quarterly"?90:30)*86400000).toISOString();
    const uploaded: any[] = [];
    for (const file of evidenceFiles) {
      if (file.size > 15 * 1024 * 1024) return toast.error(file.name + " exceeds the 15 MB upload limit.");
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const storagePath = selected.id + "/" + crypto.randomUUID() + "-" + safeName;
      const { error: uploadError } = await supabase.storage.from("land-watch-evidence").upload(storagePath, file, { contentType: file.type, upsert: false });
      if (uploadError) return toast.error("Evidence upload failed: " + uploadError.message);
      uploaded.push({ path: storagePath, name: file.name, mime_type: file.type, size_bytes: file.size });
    }
    const { error } = await supabase.from("land_watch_inspections").insert({
      site_id: selected.id, inspector_id: session?.userId, created_by: session?.userId,
      inspection_type: inspectionType, condition, summary: inspectionSummary.trim(),
      boundary_notes: selected.boundary_description, latitude: gps?.latitude ?? null,
      longitude: gps?.longitude ?? null, gps_accuracy_m: gps?.accuracy ?? null,
      next_inspection_at: next,
      photographs: uploaded.filter(x => x.mime_type.startsWith("image/")),
      documents: uploaded.filter(x => x.mime_type === "application/pdf"),
      recommendations: inspectionRecommendations.trim() || null,
    });
    if (error) return toast.error(error.message);
    const { error: updateError } = await supabase.from("land_watch_sites").update({ next_inspection_at: next, status: condition==="satisfactory" ? "active" : "attention_required" }).eq("id", selected.id);
    if (updateError) toast.error("Inspection saved, but site schedule update failed: " + updateError.message);
    toast.success("Land Watch inspection saved.");
    setInspectionSummary(""); setInspectionRecommendations(""); setGps(null); setEvidenceFiles([]); setShowInspectionForm(false); await selectSite(selected); void load();
  }

  async function openEvidence(path: string) {
    const { data, error } = await supabase.storage.from("land-watch-evidence").createSignedUrl(path, 3600);
    if (error || !data?.signedUrl) return toast.error(error?.message || "Could not open evidence file.");
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  }

  async function addIncident(e: FormEvent) {
    e.preventDefault();
    if (!selected || !incidentDescription.trim()) return toast.error("Select a site and describe the incident.");
    const { error } = await supabase.from("land_watch_incidents").insert({
      site_id: selected.id, incident_type: incidentType, description: incidentDescription.trim(),
      severity: incidentSeverity, occurred_at: new Date().toISOString(), reported_by: session?.userId,
    });
    if (error) return toast.error(error.message);
    await supabase.from("land_watch_sites").update({ status: "attention_required" }).eq("id", selected.id);
    toast.success("Incident recorded and site flagged for attention."); setIncidentDescription(""); setIncidentSeverity("medium"); void load();
  }

  async function updateIncidentStatus(id: string, status: string) {
    if (!canEdit) return toast.error("Land Watch edit permission is required.");
    const { error } = await supabase.from("land_watch_incidents").update({ status }).eq("id", id);
    if (error) return toast.error(error.message);
    toast.success("Incident status updated."); void load();
  }

  if (!canView) return <AppShell><PageHeader title="Kalexi Land Watch"/><NoAccess module="Land Watch"/></AppShell>;

  const active = sites.filter(s=>s.status==="active").length;
  const attention = sites.filter(s=>s.status==="attention_required").length;
  const due = sites.filter(s=>s.next_inspection_at && new Date(s.next_inspection_at) <= new Date()).length;

  return <AppShell><div className="space-y-6">
    <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#071a33] via-[#123b67] to-[#1767a5] p-6 text-white shadow-xl sm:p-8"><div className="absolute -right-12 -top-20 h-64 w-64 rounded-full bg-cyan-300/10 blur-3xl"/><div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-end"><div><div className="mb-3 flex items-center gap-2 text-xs font-semibold tracking-[.22em] text-cyan-200"><Shield size={17}/> KALEXI LAND WATCH</div><h1 className="text-3xl font-bold">Protecting land. Preserving ownership.</h1><p className="mt-3 max-w-2xl text-sm leading-6 text-blue-100">A managed land-monitoring service for owners who need regular site visits, boundary observations, evidence records and incident follow-up.</p></div>{canCreate && <Button onClick={()=>setShowSiteForm(v=>!v)} className="bg-white text-[#0b3158] hover:bg-blue-50"><Plus size={16} className="mr-2"/>Enroll a property</Button>}</div></div>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[{label:"Monitored properties",value:sites.length},{label:"Active monitoring",value:active},{label:"Attention required",value:attention},{label:"Inspections overdue",value:due}].map(x=><Card key={x.label} className="p-4"><p className="text-xs text-muted-foreground">{x.label}</p><p className="mt-2 text-2xl font-bold">{x.value}</p></Card>)}</div>
    {showSiteForm && canCreate && <Card className="p-5"><h2 className="mb-4 font-semibold">{editingSiteId ? "Update monitored property" : "Enroll property in Land Watch"}</h2><form onSubmit={addSite} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{properties.length > 0 && <Select value={propertyId || "standalone"} onValueChange={v=>void chooseProperty(v==="standalone"?"":v)}><SelectTrigger className="sm:col-span-2 xl:col-span-3"><SelectValue placeholder="Link an existing property (optional)"/></SelectTrigger><SelectContent><SelectItem value="standalone">Standalone Land Watch property</SelectItem>{properties.map(p=><SelectItem key={p.id} value={p.id}>{p.property_ref} · {p.name} · {p.location}</SelectItem>)}</SelectContent></Select>}<Input value={owner} onChange={e=>setOwner(e.target.value)} placeholder="Property owner / client" required/><Input value={contact} onChange={e=>setContact(e.target.value)} placeholder="Owner contact (optional)"/><Input value={siteName} onChange={e=>setSiteName(e.target.value)} placeholder="Property / site name" required/><Input value={district} onChange={e=>setDistrict(e.target.value)} placeholder="District"/><Input value={county} onChange={e=>setCounty(e.target.value)} placeholder="County / municipality"/><Input value={village} onChange={e=>setVillage(e.target.value)} placeholder="Village / locality"/><Input value={size} onChange={e=>setSize(e.target.value)} type="number" placeholder="Land size in acres"/><Select value={frequency} onValueChange={setFrequency}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="weekly">Weekly</SelectItem><SelectItem value="fortnightly">Fortnightly</SelectItem><SelectItem value="monthly">Monthly</SelectItem><SelectItem value="quarterly">Quarterly</SelectItem></SelectContent></Select><Input value={boundary} onChange={e=>setBoundary(e.target.value)} placeholder="Boundary description / neighbours"/><Input value={titleReference} onChange={e=>setTitleReference(e.target.value)} placeholder="Title / certificate reference"/><Select value={tenureType} onValueChange={setTenureType}><SelectTrigger><SelectValue placeholder="Tenure type"/></SelectTrigger><SelectContent>{["freehold","leasehold","mailo","customary","unknown"].map(x=><SelectItem key={x} value={x}>{x}</SelectItem>)}</SelectContent></Select><Input value={blockNumber} onChange={e=>setBlockNumber(e.target.value)} placeholder="Block number"/><Input value={plotNumber} onChange={e=>setPlotNumber(e.target.value)} placeholder="Plot number"/><Input value={surveyPlanReference} onChange={e=>setSurveyPlanReference(e.target.value)} placeholder="Survey plan reference"/><Input value={accessNotes} onChange={e=>setAccessNotes(e.target.value)} placeholder="Access / gate / caretaker notes"/><Input value={siteNotes} onChange={e=>setSiteNotes(e.target.value)} placeholder="Additional property notes"/><Input value={riskIndicators} onChange={e=>setRiskIndicators(e.target.value)} placeholder="Risk indicators, comma separated"/><div className="flex gap-2 sm:col-span-2 xl:col-span-3"><Button type="submit">{editingSiteId ? "Save property changes" : "Save monitored property"}</Button><Button type="button" variant="outline" onClick={()=>{setShowSiteForm(false);setEditingSiteId(null);}}>Cancel</Button></div></form></Card>}
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(340px,.9fr)]">
      <Card className="overflow-hidden"><div className="flex items-center justify-between border-b p-4"><div><h2 className="font-semibold">Land Watch register</h2><p className="text-xs text-muted-foreground">Select a property to view inspections and record activity.</p></div><Button size="icon" variant="ghost" onClick={()=>void load()}><RefreshCw size={16}/></Button></div><div className="divide-y">{sites.map(s=><button key={s.id} type="button" onClick={()=>void selectSite(s)} className={`w-full p-4 text-left transition hover:bg-muted/40 ${selected?.id===s.id?"bg-primary/5":""}`}><div className="flex flex-wrap items-center justify-between gap-2"><div className="font-semibold">{s.site_name}</div><Badge variant={s.status==="active"?"default":s.status==="attention_required"?"destructive":"outline"}>{s.status.replaceAll("_"," ")}</Badge></div><p className="mt-1 text-xs text-muted-foreground">{s.site_ref} · {s.owner_name} · {[s.village,s.district].filter(Boolean).join(", ") || "Location pending"}</p><p className="mt-2 text-xs text-muted-foreground">{s.land_size ? `${s.land_size} ${s.land_size_unit || "acres"} · ` : ""}{s.monitoring_frequency} monitoring · Next visit {s.next_inspection_at ? new Date(s.next_inspection_at).toLocaleDateString() : "not scheduled"}</p></button>)}{!loading && sites.length===0 && <div className="p-8 text-center text-sm text-muted-foreground">No monitored properties yet. Enroll the first property to begin.</div>}</div></Card>
      <div className="space-y-4">
        <Card className="p-5"><div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">Property activity</h2>{selected && <Badge variant="outline">{selected.site_ref}</Badge>}</div>{selected ? <><h3 className="text-lg font-bold">{selected.site_name}</h3><p className="mt-1 text-xs text-muted-foreground">{selected.owner_name} · {[selected.village,selected.subcounty,selected.county,selected.district].filter(Boolean).join(", ")}</p><div className="mt-3 grid grid-cols-2 gap-2 text-xs"><div className="rounded-lg bg-muted/50 p-3"><span className="text-muted-foreground">Next inspection</span><p className="mt-1 font-semibold">{selected.next_inspection_at ? new Date(selected.next_inspection_at).toLocaleDateString() : "Not scheduled"}</p></div><div className="rounded-lg bg-muted/50 p-3"><span className="text-muted-foreground">Open incidents</span><p className="mt-1 font-semibold">{incidents.filter(i=>i.site_id===selected.id && !["resolved","closed"].includes(i.status)).length}</p></div><div className="rounded-lg bg-muted/50 p-3"><span className="text-muted-foreground">Title reference</span><p className="mt-1 font-semibold">{selected.title_reference || "Not recorded"}</p></div><div className="rounded-lg bg-muted/50 p-3"><span className="text-muted-foreground">Tenure / plot</span><p className="mt-1 font-semibold">{[selected.tenure_type,selected.block_number && "Block "+selected.block_number,selected.plot_number && "Plot "+selected.plot_number].filter(Boolean).join(" · ") || "Not recorded"}</p></div></div>{selected.survey_plan_reference && <p className="mt-2 text-xs text-muted-foreground">Survey plan: {selected.survey_plan_reference}</p>}{selected.boundary_description && <p className="mt-2 text-xs text-muted-foreground">Boundary: {selected.boundary_description}</p>}{selected.access_notes && <p className="mt-2 text-xs text-muted-foreground">Access: {selected.access_notes}</p>}{selected.notes && <p className="mt-2 text-xs text-muted-foreground">Notes: {selected.notes}</p>}{selected.risk_indicators?.length ? <div className="mt-2 flex flex-wrap gap-1">{selected.risk_indicators.map((risk,i)=><Badge key={i} variant="destructive">{risk}</Badge>)}</div> : null}<div className="mt-4 flex flex-wrap gap-2">{canCreate && <Button size="sm" onClick={()=>setShowInspectionForm(v=>!v)}><ClipboardCheck size={15} className="mr-2"/>Record inspection</Button>}{canEdit && <Button size="sm" variant="outline" onClick={()=>editSite(selected)}><Plus size={15} className="mr-2"/>Edit property</Button>}</div>{showInspectionForm && <form onSubmit={addInspection} className="mt-4 space-y-3 border-t pt-4"><Select value={inspectionType} onValueChange={setInspectionType}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="routine">Routine visit</SelectItem><SelectItem value="boundary">Boundary check</SelectItem><SelectItem value="incident_follow_up">Incident follow-up</SelectItem><SelectItem value="client_requested">Client requested</SelectItem></SelectContent></Select><Select value={condition} onValueChange={setCondition}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="satisfactory">Satisfactory</SelectItem><SelectItem value="attention_required">Attention required</SelectItem><SelectItem value="incident_reported">Incident reported</SelectItem></SelectContent></Select><Textarea rows={3} value={inspectionSummary} onChange={e=>setInspectionSummary(e.target.value)} placeholder="Record site condition, boundary observations, activity and evidence..." required/><Textarea rows={2} value={inspectionRecommendations} onChange={e=>setInspectionRecommendations(e.target.value)} placeholder="Recommended action / follow-up (optional)"/><div className="space-y-1"><label className="text-xs font-medium">Inspection photographs and PDF evidence (15 MB per file)</label><input type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf" onChange={e=>setEvidenceFiles(Array.from(e.target.files || []))} className="block w-full text-xs text-muted-foreground file:mr-3 file:rounded-lg file:border file:bg-muted file:px-3 file:py-2"/>{evidenceFiles.length > 0 && <p className="text-xs text-muted-foreground">{evidenceFiles.length} file(s) selected</p>}</div><div className="flex flex-wrap items-center gap-2"><Button type="button" size="sm" variant="outline" onClick={captureGps}><MapPin size={14} className="mr-1"/>Capture GPS</Button>{gps && <span className="text-xs text-muted-foreground">{gps.latitude.toFixed(6)}, {gps.longitude.toFixed(6)} · ±{Math.round(gps.accuracy)}m</span>}</div><Button type="submit" size="sm">Save inspection</Button></form>}<div className="mt-5 border-t pt-4"><h4 className="mb-3 text-sm font-semibold">Inspection history</h4>{inspections.map(i=><div key={i.id} className="mb-3 rounded-xl border p-3"><div className="flex justify-between gap-2"><strong className="text-sm">{i.inspection_ref}</strong><Badge variant="outline">{i.condition.replaceAll("_"," ")}</Badge></div><p className="mt-1 text-xs text-muted-foreground">{new Date(i.inspected_at).toLocaleString()}</p><p className="mt-2 text-sm">{i.summary}</p>{i.recommendations && <p className="mt-2 text-xs text-muted-foreground">Follow-up: {i.recommendations}</p>}{i.latitude && i.longitude && <p className="mt-1 text-xs text-muted-foreground">GPS: {i.latitude}, {i.longitude}</p>}{[...(i.photographs || []), ...(i.documents || [])].map((file:any)=><button key={file.path} type="button" onClick={()=>void openEvidence(file.path)} className="mt-2 mr-2 text-xs text-primary underline">{file.name || "Open evidence"}</button>)}</div>)}{inspections.length===0 && <p className="text-xs text-muted-foreground">No inspections recorded for this property.</p>}</div><form onSubmit={addIncident} className="mt-4 space-y-2 border-t pt-4"><h4 className="text-sm font-semibold">Report an incident</h4><Select value={incidentType} onValueChange={setIncidentType}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent>{["encroachment","boundary_disturbance","trespass","unauthorized_activity","dispute","damage","other"].map(x=><SelectItem key={x} value={x}>{x.replaceAll("_"," ")}</SelectItem>)}</SelectContent></Select><Select value={incidentSeverity} onValueChange={setIncidentSeverity}><SelectTrigger><SelectValue placeholder="Severity"/></SelectTrigger><SelectContent>{["low","medium","high","critical"].map(x=><SelectItem key={x} value={x}>{x} severity</SelectItem>)}</SelectContent></Select><Textarea rows={2} value={incidentDescription} onChange={e=>setIncidentDescription(e.target.value)} placeholder="Describe the incident or concern..."/><Button size="sm" type="submit" variant="outline" disabled={!canCreate}>Log incident</Button></form></> : <div className="py-12 text-center"><MapPin size={28} className="mx-auto text-muted-foreground"/><p className="mt-3 text-sm text-muted-foreground">Select a property from the register to manage its inspections.</p></div>}</Card>
        <Card className="p-5"><div className="mb-3 flex items-center gap-2 font-semibold"><AlertTriangle size={17} className="text-amber-600"/>Recent incidents</div>{incidents.slice(0,8).map(i=><div key={i.id} className="border-b py-3 last:border-0"><div className="flex flex-wrap justify-between gap-2"><strong className="text-sm">{i.incident_type.replaceAll("_"," ")}</strong><Badge variant={i.severity==="critical"||i.severity==="high"?"destructive":"outline"}>{i.status}</Badge></div><p className="mt-1 text-xs text-muted-foreground">{i.incident_ref} · {new Date(i.created_at).toLocaleString()}</p><p className="mt-1 text-sm">{i.description}</p>{canEdit && <div className="mt-2 flex flex-wrap gap-2">{["investigating","referred","resolved","closed"].filter(s=>s!==i.status).map(s=><Button key={s} size="sm" variant="outline" onClick={()=>void updateIncidentStatus(i.id,s)}>{s.replaceAll("_"," ")}</Button>)}</div>}</div>)}{incidents.length===0 && <p className="text-xs text-muted-foreground">No incidents recorded.</p>}</Card>
      </div>
    </div>
    <div className="flex items-start gap-2 rounded-xl border bg-muted/30 p-4 text-xs leading-5 text-muted-foreground"><Camera size={16} className="mt-0.5 shrink-0"/><p>Land Watch stores title and tenure references, plot and block details, survey-plan references, boundary notes, GPS-tagged inspections, photographs, documents, incidents, schedules and follow-up recommendations. GPS observations are monitoring evidence, not a certified cadastral survey or proof of legal ownership.</p></div>
  </div></AppShell>;
}
