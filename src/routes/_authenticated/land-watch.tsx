import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CalendarClock, Camera, ClipboardCheck, FileCheck2, LocateFixed, MapPin, Plus, RefreshCw, ShieldCheck, Siren } from "lucide-react";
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
  district: string | null; county: string | null; subcounty: string | null; parish: string | null; village: string | null; address: string | null;
  title_reference: string | null; survey_plan_reference: string | null; tenure_type: string | null; block_number: string | null; plot_number: string | null;
  land_size: number | null; land_size_unit: string; monitoring_frequency: string; next_inspection_at: string | null; status: string;
  notes: string | null; boundary_description: string | null; title_verification_status: string; title_verified_at: string | null;
  registry_search_date: string | null; owner_identity_checked_at: string | null; owner_authorization_reference: string | null;
  alert_contacts: { name?: string; phone?: string; role?: string }[]; legal_contact_name: string | null; legal_contact_phone: string | null;
  last_owner_confirmation_at: string | null; next_owner_confirmation_at: string | null; access_control_notes: string | null; security_risk_level: string;
  latitude: number | null; longitude: number | null;
};
type Inspection = { id: string; inspection_ref: string; site_id: string; inspected_at: string; inspection_type: string; condition: string; summary: string; latitude: number | null; longitude: number | null; recommendations: string | null };
type Incident = { id: string; incident_ref: string; site_id: string; incident_type: string; severity: string; description: string; status: string; created_at: string };
type Evidence = { id: string; site_id: string; evidence_type: string; file_name: string; storage_path: string; mime_type: string | null; notes: string | null; created_at: string };

function LandWatchPage() {
  const { data: session } = useSession();
  const access = session?.access;
  const qc = useQueryClient();
  const [showSiteForm, setShowSiteForm] = useState(false);
  const [activeSite, setActiveSite] = useState<Site | null>(null);
  const [action, setAction] = useState<"inspection" | "incident" | "evidence" | null>(null);
  const [siteName, setSiteName] = useState(""); const [ownerName, setOwnerName] = useState(""); const [ownerContact, setOwnerContact] = useState("");
  const [district, setDistrict] = useState(""); const [location, setLocation] = useState(""); const [titleRef, setTitleRef] = useState("");
  const [surveyRef, setSurveyRef] = useState(""); const [tenure, setTenure] = useState("freehold"); const [block, setBlock] = useState(""); const [plot, setPlot] = useState("");
  const [boundary, setBoundary] = useState(""); const [frequency, setFrequency] = useState("monthly"); const [risk, setRisk] = useState("unassessed");
  const [legalName, setLegalName] = useState(""); const [legalPhone, setLegalPhone] = useState(""); const [alertName, setAlertName] = useState(""); const [alertPhone, setAlertPhone] = useState("");
  const [notes, setNotes] = useState(""); const [inspectionType, setInspectionType] = useState("routine"); const [condition, setCondition] = useState("satisfactory");
  const [summary, setSummary] = useState(""); const [recommendations, setRecommendations] = useState(""); const [gpsLat, setGpsLat] = useState(""); const [gpsLng, setGpsLng] = useState(""); const [gpsAccuracy, setGpsAccuracy] = useState("");
  const [incidentType, setIncidentType] = useState("encroachment"); const [severity, setSeverity] = useState("high"); const [incidentDescription, setIncidentDescription] = useState("");
  const [evidenceType, setEvidenceType] = useState("boundary_photo"); const [evidenceNotes, setEvidenceNotes] = useState(""); const [file, setFile] = useState<File | null>(null);
  const [search, setSearch] = useState("");

  const sites = useQuery({ queryKey: ["land-watch-sites"], enabled: allows(access,"land_watch.view"), queryFn: async () => {
    const {data,error}=await supabase.from("land_watch_sites").select("*").order("next_inspection_at",{ascending:true,nullsFirst:false}).limit(500); if(error) throw error; return (data??[]) as Site[];
  }});
  const inspections = useQuery({ queryKey:["land-watch-inspections"], enabled:allows(access,"land_watch.view"), queryFn:async()=>{const {data,error}=await supabase.from("land_watch_inspections").select("id,inspection_ref,site_id,inspected_at,inspection_type,condition,summary,latitude,longitude,recommendations").order("inspected_at",{ascending:false}).limit(150);if(error)throw error;return(data??[]) as Inspection[];}});
  const incidents = useQuery({ queryKey:["land-watch-incidents"], enabled:allows(access,"land_watch.view"), queryFn:async()=>{const {data,error}=await supabase.from("land_watch_incidents").select("id,incident_ref,site_id,incident_type,severity,description,status,created_at").order("created_at",{ascending:false}).limit(150);if(error)throw error;return(data??[]) as Incident[];}});
  const evidence = useQuery({ queryKey:["land-watch-evidence"], enabled:allows(access,"land_watch.view"), queryFn:async()=>{const {data,error}=await supabase.from("land_watch_evidence").select("id,site_id,evidence_type,file_name,storage_path,mime_type,notes,created_at").order("created_at",{ascending:false}).limit(300);if(error)throw error;return(data??[]) as Evidence[];}});
  const invalidate = async () => { await Promise.all([qc.invalidateQueries({queryKey:["land-watch-sites"]}),qc.invalidateQueries({queryKey:["land-watch-inspections"]}),qc.invalidateQueries({queryKey:["land-watch-incidents"]}),qc.invalidateQueries({queryKey:["land-watch-evidence"]})]); };

  const createSite=useMutation({mutationFn:async()=>{
    const now=new Date(); const next=new Date(now); next.setMonth(next.getMonth()+1);
    const {error}=await supabase.from("land_watch_sites").insert({
      site_name:siteName.trim(),owner_name:ownerName.trim(),owner_contact:ownerContact.trim()||null,district:district.trim()||null,address:location.trim()||null,
      title_reference:titleRef.trim()||null,survey_plan_reference:surveyRef.trim()||null,tenure_type:tenure,block_number:block.trim()||null,plot_number:plot.trim()||null,
      boundary_description:boundary.trim()||null,monitoring_frequency:frequency,next_inspection_at:next.toISOString(),security_risk_level:risk,
      legal_contact_name:legalName.trim()||null,legal_contact_phone:legalPhone.trim()||null,
      alert_contacts:alertName.trim()||alertPhone.trim()?[{name:alertName.trim(),phone:alertPhone.trim(),role:"Primary alert contact"}]:[],
      notes:notes.trim()||null,created_by:session?.userId
    }); if(error)throw error;
  },onSuccess:async()=>{await invalidate();setShowSiteForm(false);setSiteName("");setOwnerName("");setOwnerContact("");setDistrict("");setLocation("");setTitleRef("");setSurveyRef("");setBlock("");setPlot("");setBoundary("");setNotes("");}});
  const recordInspection=useMutation({mutationFn:async()=>{
    if(!activeSite)throw new Error("Select a monitored site");
    const {error}=await supabase.from("land_watch_inspections").insert({
      site_id:activeSite.id,inspection_type:inspectionType,condition,summary:summary.trim(),boundary_notes:boundary.trim()||null,
      latitude:gpsLat?Number(gpsLat):null,longitude:gpsLng?Number(gpsLng):null,gps_accuracy_m:gpsAccuracy?Number(gpsAccuracy):null,
      recommendations:recommendations.trim()||null,created_by:session?.userId
    });if(error)throw error;
    const days=frequencyDays(activeSite.monitoring_frequency); const next=new Date();next.setDate(next.getDate()+days);
    const {error:updateError}=await supabase.from("land_watch_sites").update({next_inspection_at:next.toISOString()}).eq("id",activeSite.id);if(updateError)throw updateError;
  },onSuccess:async()=>{await invalidate();closeAction();}});
  const reportIncident=useMutation({mutationFn:async()=>{
    if(!activeSite)throw new Error("Select a monitored site");
    const {error}=await supabase.from("land_watch_incidents").insert({site_id:activeSite.id,incident_type:incidentType,severity,description:incidentDescription.trim(),reported_by:session?.userId});if(error)throw error;
    if(["high","critical"].includes(severity)){const {error:updateError}=await supabase.from("land_watch_sites").update({status:"attention_required",security_risk_level:severity}).eq("id",activeSite.id);if(updateError)throw updateError;}
  },onSuccess:async()=>{await invalidate();closeAction();}});
  const uploadEvidence=useMutation({mutationFn:async()=>{
    if(!activeSite||!file)throw new Error("Choose an evidence file");
    if(file.size>25*1024*1024)throw new Error("File exceeds the 25 MB limit");
    const safeName=file.name.replace(/[^a-zA-Z0-9._-]/g,"_");const path=`${activeSite.id}/${Date.now()}-${safeName}`;
    const {error:uploadError}=await supabase.storage.from("land-watch-evidence").upload(path,file,{contentType:file.type,upsert:false});if(uploadError)throw uploadError;
    const {error}=await supabase.from("land_watch_evidence").insert({site_id:activeSite.id,evidence_type:evidenceType,file_name:file.name,storage_path:path,mime_type:file.type||null,file_size_bytes:file.size,notes:evidenceNotes.trim()||null,uploaded_by:session?.userId});
    if(error){await supabase.storage.from("land-watch-evidence").remove([path]);throw error;}
  },onSuccess:async()=>{await invalidate();closeAction();}});
  const updateSite=useMutation({mutationFn:async({id,patch}:{id:string;patch:Record<string,unknown>})=>{const {error}=await supabase.from("land_watch_sites").update(patch).eq("id",id);if(error)throw error;},onSuccess:invalidate});

  function closeAction(){setAction(null);setActiveSite(null);setSummary("");setRecommendations("");setIncidentDescription("");setEvidenceNotes("");setFile(null);setGpsLat("");setGpsLng("");setGpsAccuracy("");}
  function openAction(site:Site,kind:"inspection"|"incident"|"evidence"){setActiveSite(site);setAction(kind);}
  function captureLocation(){if(!navigator.geolocation){return;}navigator.geolocation.getCurrentPosition((pos)=>{setGpsLat(String(pos.coords.latitude));setGpsLng(String(pos.coords.longitude));setGpsAccuracy(String(Math.round(pos.coords.accuracy)));},()=>{}, {enableHighAccuracy:true,timeout:12000});}

  const bySite=useMemo(()=>new Map((sites.data??[]).map(s=>[s.id,s.site_name])),[sites.data]);
  const filtered=(sites.data??[]).filter(s=>[s.site_ref,s.site_name,s.owner_name,s.district??"",s.address??""].join(" ").toLowerCase().includes(search.toLowerCase()));
  const due=(sites.data??[]).filter(s=>s.status==="active"&&s.next_inspection_at&&new Date(s.next_inspection_at)<=new Date()).length;
  const openIncidents=(incidents.data??[]).filter(i=>!["resolved","closed"].includes(i.status)).length;
  const titleGaps=(sites.data??[]).filter(s=>s.title_verification_status!=="verified").length;
  const ownerChecksDue=(sites.data??[]).filter(s=>!s.next_owner_confirmation_at||new Date(s.next_owner_confirmation_at)<=new Date()).length;

  if(!allows(access,"land_watch.view"))return <AppShell><PageHeader title="Kalexi Land Watch"/><NoAccess module="Kalexi Land Watch"/></AppShell>;

  return <AppShell>
    <PageHeader title="Kalexi Land Watch" description="Property identity, title-check tracking, scheduled inspections, evidence custody and early-warning incident management." actions={<div className="flex flex-wrap gap-2"><Button variant="outline" onClick={()=>{void sites.refetch();void inspections.refetch();void incidents.refetch();void evidence.refetch();}}><RefreshCw className="mr-2 h-4 w-4"/>Refresh</Button>{allows(access,"land_watch.create")?<Button onClick={()=>setShowSiteForm(v=>!v)}><Plus className="mr-2 h-4 w-4"/>Register protected property</Button>:null}</div>}/>
    <div className="mb-5 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-sm leading-6"><strong>Protection protocol:</strong> Land Watch helps detect and document suspicious activity. It cannot guarantee that land theft or title fraud will be prevented. Independent searches at the relevant land registry, licensed survey work and prompt legal action remain essential. Never rely on a photocopy of a title or an unverified contact supplied by a claimant.</div>
    <section className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
      <Metric icon={LocateFixed} label="Protected properties" value={sites.data?.length??0}/>
      <Metric icon={CalendarClock} label="Inspections overdue" value={due}/>
      <Metric icon={Siren} label="Open incidents" value={openIncidents}/>
      <Metric icon={FileCheck2} label="Title checks incomplete" value={titleGaps}/>
      <Metric icon={ShieldCheck} label="Owner confirmations due" value={ownerChecksDue}/>
    </section>

    {showSiteForm?<Card className="mb-6"><CardContent className="p-5"><h2 className="mb-4 text-lg font-semibold">Register a protected property</h2><form className="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-3" onSubmit={e=>{e.preventDefault();createSite.mutate();}}>
      <Field label="Property / site name"><Input required value={siteName} onChange={e=>setSiteName(e.target.value)} maxLength={160}/></Field>
      <Field label="Registered owner name"><Input required value={ownerName} onChange={e=>setOwnerName(e.target.value)} maxLength={160}/></Field>
      <Field label="Owner phone"><Input value={ownerContact} onChange={e=>setOwnerContact(e.target.value)} maxLength={80}/></Field>
      <Field label="District"><Input value={district} onChange={e=>setDistrict(e.target.value)} maxLength={100}/></Field>
      <Field label="Village / location"><Input value={location} onChange={e=>setLocation(e.target.value)} maxLength={240}/></Field>
      <Field label="Title / certificate number"><Input value={titleRef} onChange={e=>setTitleRef(e.target.value)} maxLength={120}/></Field>
      <Field label="Survey plan reference"><Input value={surveyRef} onChange={e=>setSurveyRef(e.target.value)} maxLength={120}/></Field>
      <Field label="Tenure type"><select className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={tenure} onChange={e=>setTenure(e.target.value)}>{["freehold","leasehold","mailo","customary","other"].map(x=><option key={x} value={x}>{x}</option>)}</select></Field>
      <Field label="Block number"><Input value={block} onChange={e=>setBlock(e.target.value)}/></Field><Field label="Plot number"><Input value={plot} onChange={e=>setPlot(e.target.value)}/></Field>
      <Field label="Inspection cycle"><select className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={frequency} onChange={e=>setFrequency(e.target.value)}>{["weekly","fortnightly","monthly","quarterly","custom"].map(x=><option key={x} value={x}>{x}</option>)}</select></Field>
      <Field label="Initial risk rating"><select className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={risk} onChange={e=>setRisk(e.target.value)}>{["unassessed","low","medium","high","critical"].map(x=><option key={x} value={x}>{x}</option>)}</select></Field>
      <Field label="Owner's legal representative"><Input value={legalName} onChange={e=>setLegalName(e.target.value)} maxLength={160}/></Field>
      <Field label="Legal representative phone"><Input value={legalPhone} onChange={e=>setLegalPhone(e.target.value)} maxLength={80}/></Field>
      <Field label="Emergency alert contact name"><Input value={alertName} onChange={e=>setAlertName(e.target.value)} maxLength={160}/></Field>
      <Field label="Emergency alert contact phone"><Input value={alertPhone} onChange={e=>setAlertPhone(e.target.value)} maxLength={80}/></Field>
      <div className="space-y-1.5 sm:col-span-2 xl:col-span-3"><Label>Boundary markers / known beacons</Label><Input value={boundary} onChange={e=>setBoundary(e.target.value)} placeholder="Describe corner markers, access roads and neighbouring plots" maxLength={1000}/></div>
      <div className="space-y-1.5 sm:col-span-2 xl:col-span-3"><Label>Access instructions and security notes</Label><Textarea value={notes} onChange={e=>setNotes(e.target.value)} rows={2} maxLength={2000}/></div>
      {createSite.isError?<p className="text-sm text-destructive sm:col-span-2 xl:col-span-3">{createSite.error.message}</p>:null}
      <div className="flex gap-2 sm:col-span-2 xl:col-span-3"><Button type="submit" disabled={createSite.isPending}>{createSite.isPending?"Saving...":"Save protected property"}</Button><Button type="button" variant="outline" onClick={()=>setShowSiteForm(false)}>Cancel</Button></div>
    </form></CardContent></Card>:null}

    <div className="mb-4 flex flex-wrap items-center gap-3"><Input className="max-w-md" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search property, owner, site reference or district"/><p className="text-xs text-muted-foreground">{filtered.length} property records</p></div>
    {sites.isLoading?<div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{[1,2,3].map(n=><Card key={n} className="h-48 animate-pulse bg-muted/40"/>)}</div>:sites.isError?<ErrorState title="Land Watch records could not be loaded" description="Check the connection and permissions, then retry." onRetry={()=>void sites.refetch()}/>:filtered.length?<section className="grid min-w-0 items-start gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {filtered.map(site=><Card key={site.id} className="min-w-0 overflow-hidden"><CardContent className="space-y-3 p-4 sm:p-5">
        <div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="text-[10px] font-semibold tracking-wider text-muted-foreground">{site.site_ref}</p><h2 className="mt-1 break-words font-semibold">{site.site_name}</h2></div><StatusPill value={site.status}/></div>
        <p className="text-sm text-muted-foreground">{site.owner_name}{site.owner_contact?` · ${site.owner_contact}`:""}</p>
        <p className="flex items-start gap-2 text-sm text-muted-foreground"><MapPin className="mt-0.5 h-4 w-4 shrink-0"/>{[site.village,site.parish,site.subcounty,site.county,site.district,site.address].filter(Boolean).join(", ")||"Location not recorded"}</p>
        <div className="grid grid-cols-2 gap-3 border-y py-3 text-xs"><Info label="Title reference" value={site.title_reference}/><Info label="Survey plan" value={site.survey_plan_reference}/><Info label="Block / Plot" value={[site.block_number,site.plot_number].filter(Boolean).join(" / ")}/><Info label="Tenure" value={site.tenure_type}/><Info label="Next site visit" value={site.next_inspection_at?new Date(site.next_inspection_at).toLocaleDateString():"Not scheduled"}/><Info label="Security risk" value={site.security_risk_level}/></div>
        <div className="rounded-lg border p-3"><div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs font-semibold">Title / registry check</span><StatusPill value={site.title_verification_status}/></div><p className="mt-1 text-xs text-muted-foreground">Registry search: {site.registry_search_date?new Date(site.registry_search_date).toLocaleDateString():"Not recorded"}</p><p className="text-xs text-muted-foreground">Owner identity: {site.owner_identity_checked_at?new Date(site.owner_identity_checked_at).toLocaleDateString():"Not recorded"}</p>{allows(access,"land_watch.edit")?<div className="mt-2 flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={()=>updateSite.mutate({id:site.id,patch:{title_verification_status:"pending",registry_search_date:new Date().toISOString().slice(0,10)}})}>Record registry search</Button><Button size="sm" variant="outline" onClick={()=>updateSite.mutate({id:site.id,patch:{last_owner_confirmation_at:new Date().toISOString(),next_owner_confirmation_at:new Date(Date.now()+90*86400000).toISOString()}})}>Log owner confirmation</Button></div>:null}</div>
        {allows(access,"land_watch.create")?<div className="flex flex-wrap gap-2"><Button size="sm" onClick={()=>openAction(site,"inspection")}><ClipboardCheck className="mr-1 h-3.5 w-3.5"/>Inspection</Button><Button size="sm" variant="outline" onClick={()=>openAction(site,"incident")}><Siren className="mr-1 h-3.5 w-3.5"/>Report incident</Button><Button size="sm" variant="outline" onClick={()=>openAction(site,"evidence")}><Camera className="mr-1 h-3.5 w-3.5"/>Add evidence</Button></div>:null}{allows(access,"land_watch.edit")&&(evidence.data??[]).some(e=>e.site_id===site.id&&e.evidence_type==="title_document")&&(evidence.data??[]).some(e=>e.site_id===site.id&&e.evidence_type==="registry_search")&&site.title_verification_status!=="verified"?<Button size="sm" variant="outline" onClick={()=>updateSite.mutate({id:site.id,patch:{title_verification_status:"verified",title_verified_at:new Date().toISOString(),title_verified_by:session?.userId}})}>Approve documented title check</Button>:null}
        <div className="flex justify-between border-t pt-2 text-xs text-muted-foreground"><span>{(inspections.data??[]).filter(i=>i.site_id===site.id).length} visits</span><span>{(incidents.data??[]).filter(i=>i.site_id===site.id).length} incidents</span><span>{(evidence.data??[]).filter(e=>e.site_id===site.id).length} evidence files</span></div>
        {site.legal_contact_name?<p className="text-xs text-muted-foreground">Legal contact: {site.legal_contact_name} {site.legal_contact_phone??""}</p>:null}
      </CardContent></Card>)}
    </section>:<DataEmptyState title="No protected properties found" description="Register a property to begin monitoring its ownership records, boundaries and site condition."/>}

    {action&&activeSite?<Card className="mt-6 border-primary/30"><CardContent className="p-5"><div className="mb-4 flex items-center justify-between gap-3"><div><p className="text-xs text-muted-foreground">{activeSite.site_ref}</p><h2 className="font-semibold">{action==="inspection"?"Record site inspection":action==="incident"?"Report suspicious activity":"Upload supporting evidence"} · {activeSite.site_name}</h2></div><Button size="sm" variant="ghost" onClick={closeAction}>Close</Button></div>
      {action==="inspection"?<form className="grid gap-3 sm:grid-cols-2" onSubmit={e=>{e.preventDefault();recordInspection.mutate();}}><Field label="Inspection type"><select className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={inspectionType} onChange={e=>setInspectionType(e.target.value)}>{["routine","boundary","incident_follow_up","client_requested"].map(x=><option key={x} value={x}>{x.replaceAll("_"," ")}</option>)}</select></Field><Field label="Site condition"><select className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={condition} onChange={e=>setCondition(e.target.value)}>{["satisfactory","attention_required","incident_reported"].map(x=><option key={x} value={x}>{x.replaceAll("_"," ")}</option>)}</select></Field><div className="space-y-1.5 sm:col-span-2"><Label>Observations and boundary notes *</Label><Textarea required value={summary} onChange={e=>setSummary(e.target.value)} rows={3}/></div><div className="space-y-1.5 sm:col-span-2"><Label>Recommended action</Label><Textarea value={recommendations} onChange={e=>setRecommendations(e.target.value)} rows={2}/></div><div className="flex flex-wrap items-end gap-2 sm:col-span-2"><Button type="button" variant="outline" onClick={captureLocation}>Capture GPS location</Button><span className="text-xs text-muted-foreground">{gpsLat&&gpsLng?`GPS: ${gpsLat}, ${gpsLng} (±${gpsAccuracy}m)`:"GPS not captured"}</span></div>{recordInspection.isError?<p className="text-sm text-destructive sm:col-span-2">{recordInspection.error.message}</p>:null}<Button type="submit" disabled={recordInspection.isPending} className="sm:col-span-2">{recordInspection.isPending?"Saving...":"Save inspection record"}</Button></form>:null}
      {action==="incident"?<form className="grid gap-3 sm:grid-cols-2" onSubmit={e=>{e.preventDefault();reportIncident.mutate();}}><Field label="Incident category"><select className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={incidentType} onChange={e=>setIncidentType(e.target.value)}>{["encroachment","boundary_disturbance","trespass","unauthorized_activity","dispute","damage","other"].map(x=><option key={x} value={x}>{x.replaceAll("_"," ")}</option>)}</select></Field><Field label="Severity"><select className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={severity} onChange={e=>setSeverity(e.target.value)}>{["low","medium","high","critical"].map(x=><option key={x} value={x}>{x}</option>)}</select></Field><div className="space-y-1.5 sm:col-span-2"><Label>What happened? Include date, people involved if known and evidence observed *</Label><Textarea required value={incidentDescription} onChange={e=>setIncidentDescription(e.target.value)} rows={4}/></div>{reportIncident.isError?<p className="text-sm text-destructive sm:col-span-2">{reportIncident.error.message}</p>:null}<Button type="submit" disabled={reportIncident.isPending} className="sm:col-span-2">{reportIncident.isPending?"Submitting...":"Create incident alert"}</Button></form>:null}
      {action==="evidence"?<form className="grid gap-3 sm:grid-cols-2" onSubmit={e=>{e.preventDefault();uploadEvidence.mutate();}}><Field label="Evidence category"><select className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={evidenceType} onChange={e=>setEvidenceType(e.target.value)}>{["title_document","survey_plan","identity_document","boundary_photo","site_photo","video","letter","registry_search","other"].map(x=><option key={x} value={x}>{x.replaceAll("_"," ")}</option>)}</select></Field><Field label="Evidence file (max 25 MB)"><Input required type="file" accept="image/jpeg,image/png,image/webp,video/mp4,application/pdf" onChange={e=>setFile(e.target.files?.[0]??null)}/></Field><div className="space-y-1.5 sm:col-span-2"><Label>Evidence notes / source</Label><Textarea value={evidenceNotes} onChange={e=>setEvidenceNotes(e.target.value)} rows={2}/></div>{uploadEvidence.isError?<p className="text-sm text-destructive sm:col-span-2">{uploadEvidence.error.message}</p>:null}<Button type="submit" disabled={uploadEvidence.isPending||!file} className="sm:col-span-2">{uploadEvidence.isPending?"Uploading securely...":"Upload evidence to private vault"}</Button></form>:null}
    </CardContent></Card>:null}

    <section className="mt-8 grid min-w-0 gap-5 2xl:grid-cols-2"><Card><CardContent className="p-5"><h2 className="mb-4 flex items-center gap-2 font-semibold"><ClipboardCheck className="h-5 w-5 text-primary"/>Recent site inspections</h2>{inspections.isError?<p className="text-sm text-destructive">Inspection records unavailable.</p>:inspections.data?.length?<div className="space-y-3">{inspections.data.slice(0,10).map(i=><div key={i.id} className="flex min-w-0 justify-between gap-3 border-b pb-3 text-sm last:border-0"><div className="min-w-0"><p className="text-xs text-muted-foreground">{i.inspection_ref} · {new Date(i.inspected_at).toLocaleString()}</p><p className="font-medium">{bySite.get(i.site_id)??"Property"}</p><p className="text-xs text-muted-foreground">{i.summary}</p>{i.recommendations?<p className="text-xs text-muted-foreground">Action: {i.recommendations}</p>:null}</div><StatusPill value={i.condition}/></div>)}</div>:<DataEmptyState title="No inspection history" description="Record physical site visits and boundary checks here."/>}</CardContent></Card>
    <Card><CardContent className="p-5"><h2 className="mb-4 flex items-center gap-2 font-semibold"><AlertTriangle className="h-5 w-5 text-amber-600"/>Incident register</h2>{incidents.isError?<p className="text-sm text-destructive">Incident records unavailable.</p>:incidents.data?.length?<div className="space-y-3">{incidents.data.slice(0,10).map(i=><div key={i.id} className="flex min-w-0 justify-between gap-3 border-b pb-3 text-sm last:border-0"><div className="min-w-0"><p className="text-xs text-muted-foreground">{i.incident_ref} · {new Date(i.created_at).toLocaleString()}</p><p className="font-medium">{bySite.get(i.site_id)??"Property"} · {i.incident_type.replaceAll("_"," ")}</p><p className="text-xs text-muted-foreground">{i.description}</p></div><div className="shrink-0 text-right"><StatusPill value={i.severity}/><p className="text-[10px] capitalize text-muted-foreground">{i.status}</p></div></div>)}</div>:<DataEmptyState title="No incidents recorded" description="Encroachment, tampering, trespass and other concerns appear here."/>}</CardContent></Card></section>
    <Card className="mt-6"><CardContent className="p-5"><h2 className="mb-3 font-semibold">Evidence register</h2>{evidence.isError?<p className="text-sm text-destructive">Evidence metadata unavailable.</p>:evidence.data?.length?<div className="space-y-2">{evidence.data.slice(0,20).map(ev=><div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 border-b pb-2 text-sm"><div><p className="font-medium">{ev.file_name}</p><p className="text-xs text-muted-foreground">{bySite.get(ev.site_id)??"Property"} · {ev.evidence_type.replaceAll("_"," ")} · {new Date(ev.created_at).toLocaleString()}</p></div><Button size="sm" variant="outline" onClick={async()=>{const {data,error}=await supabase.storage.from("land-watch-evidence").createSignedUrl(ev.storage_path,300);if(!error&&data?.signedUrl)window.open(data.signedUrl,"_blank","noopener,noreferrer");}} >Open secure file</Button></div>)}</div>:<DataEmptyState title="No evidence files uploaded" description="Store title records, survey plans, dated site photos and registry-search documents in the private evidence vault."/>}</CardContent></Card>
    <p className="mt-5 rounded-lg border bg-muted/30 p-3 text-xs leading-5 text-muted-foreground">Evidence files are stored in a private bucket and served through short-lived signed links. This system creates an operational record, not a legal title guarantee. Registry checks must be completed independently and repeated when circumstances warrant.</p>
  </AppShell>;
}
function frequencyDays(value:string){return value==="weekly"?7:value==="fortnightly"?14:value==="quarterly"?90:value==="custom"?30:30;}
function Field({label,children}:{label:string;children:React.ReactNode}){return <div className="min-w-0 space-y-1.5"><Label>{label}</Label>{children}</div>}
function Info({label,value}:{label:string;value:string|null|undefined}){return <div className="min-w-0"><p className="text-[10px] text-muted-foreground">{label}</p><p className="mt-1 break-words font-medium">{value||"Not recorded"}</p></div>}
function Metric({icon:Icon,label,value}:{icon:React.ComponentType<{className?:string}>;label:string;value:number}){return <Card><CardContent className="flex min-w-0 items-center gap-3 p-4"><span className="rounded-xl bg-primary/10 p-2 text-primary"><Icon className="h-5 w-5"/></span><div className="min-w-0"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{value.toLocaleString()}</p></div></CardContent></Card>}
