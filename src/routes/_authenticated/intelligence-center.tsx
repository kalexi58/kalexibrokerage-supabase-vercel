import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Activity, AlertCircle, ArrowRight, BrainCircuit, Building2, CheckCircle2, Clock3, Database, FileText, Globe2, Loader2, Search, ShieldCheck, Sparkles, Share2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { AppShell, PageHeader } from "@/components/AppShell";
import { useSession } from "@/hooks/useSession";
import { allows } from "@/lib/rbac";
import { NoAccess } from "@/components/records";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { jsPDF } from "jspdf";

export const Route = createFileRoute("/_authenticated/intelligence-center")({
  head: () => ({ meta: [{ title: "Kalexi Intelligence — Kalexi Brokerage" }, { name: "robots", content: "noindex" }] }),
  component: IntelligenceCenter,
});

type Finding = { id?: string; title: string; type: string; detail: string; source_url?: string; verification_status?: string; raw?: unknown };
type Report = { id: string; report_ref: string; subject: string; executive_summary: string; report_body: Record<string, unknown>; created_at: string; status: string };

const internalSources = [
  { table: "properties", label: "Properties", columns: ["property_ref", "name", "location", "category", "description"], select: "id,property_ref,name,location,category,description,status,verification_status" },
  { table: "land_watch_sites", label: "Land Watch sites", columns: ["site_ref", "owner_name", "site_name", "district", "county", "village"], select: "id,site_ref,owner_name,site_name,district,county,village,status,next_inspection_at" },
  { table: "land_watch_inspections", label: "Land Watch inspections", columns: ["inspection_ref", "summary", "boundary_notes", "recommendations"], select: "id,inspection_ref,site_id,inspection_type,condition,summary,boundary_notes,recommendations,inspected_at,next_inspection_at" },
  { table: "land_watch_incidents", label: "Land Watch incidents", columns: ["incident_ref", "incident_type", "description", "resolution_notes"], select: "id,incident_ref,site_id,incident_type,severity,description,status,resolution_notes,created_at" },
  { table: "intelligence_relationships", label: "Knowledge relationships", columns: ["relationship_type", "description"], select: "id,from_entity_id,to_entity_id,relationship_type,description,verification_status" },
  { table: "intelligence_reports", label: "Saved intelligence reports", columns: ["report_ref", "subject", "research_question", "executive_summary"], select: "id,report_ref,subject,research_question,executive_summary,status,created_at" },
  { table: "intelligence_entities", label: "Knowledge graph", columns: ["canonical_name", "normalized_name", "description"], select: "id,entity_type,canonical_name,description,verification_status" },
  { table: "research_intelligence_memory", label: "Research memory", columns: ["subject", "content"], select: "id,memory_type,subject,content,verification_status" },
  { table: "clients", label: "Clients", columns: ["full_name", "company_name", "phone", "email", "client_ref"], select: "id,client_ref,full_name,company_name,phone,email" },
  { table: "companies", label: "Companies", columns: ["name", "registration_number", "country"], select: "id,name,registration_number,country,status" },
  { table: "contacts", label: "Contacts", columns: ["full_name", "role", "phone", "email"], select: "id,full_name,role,phone,email" },
  { table: "risk_cases", label: "Risk cases", columns: ["case_ref", "subject_name", "subject_company", "subject_phone", "subject_email"], select: "id,case_ref,subject_name,subject_company,subject_phone,subject_email,severity,status" },
  { table: "research_cases", label: "Research cases", columns: ["case_ref", "subject", "related_party", "research_question"], select: "id,case_ref,subject,related_party,research_question,status" },
  { table: "opportunities", label: "Opportunities", columns: ["opportunity_ref", "title", "owner_name", "owner_contact"], select: "id,opportunity_ref,title,owner_name,owner_contact" },
  { table: "documents", label: "Documents", columns: ["document_ref", "title", "document_type"], select: "id,document_ref,title,document_type,verification_status,status" },
] as const;

function IntelligenceCenter() {
  const { data: session } = useSession();
  const permitted = allows(session?.access, "research.view");
  const canCreate = allows(session?.access, "research.create");
  const [subject, setSubject] = useState("");
  const [question, setQuestion] = useState("Conduct a balanced due-diligence review. Identify relevant facts, relationships, inconsistencies and matters requiring verification.");
  const [busy, setBusy] = useState(false);
  const [aiProcessingConsent, setAiProcessingConsent] = useState(false);
  const [stage, setStage] = useState("");
  const [internal, setInternal] = useState<Finding[]>([]);
  const [external, setExternal] = useState<Finding[]>([]);
  const [report, setReport] = useState<Report | null>(null);
  const [recent, setRecent] = useState<Report[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [tab, setTab] = useState("workspace");

  const total = internal.length + external.length;
  const sources = useMemo(() => [...internal, ...external], [internal, external]);

  async function searchSubject() {
    const term = subject.trim();
    if (term.length < 2) return toast.error("Enter at least two characters.");
    setBusy(true); setErrors([]); setInternal([]); setExternal([]); setReport(null);
    const failures: string[] = [];
    try {
      setStage("Searching Kalexi's internal records");
      const safe = term.replace(/[%_,]/g, " ");
      const found: Finding[] = [];
      for (const source of internalSources) {
        const { data, error } = await supabase.from(source.table as any).select(source.select)
          .or(source.columns.map(c => `${c}.ilike.%${safe}%`).join(",")).limit(12);
        if (error) { failures.push(`${source.label}: ${error.message}`); continue; }
        for (const row of (data ?? []) as any[]) {
          found.push({ id: row.id, type: source.label, title: row.full_name || row.subject_name || row.subject || row.name || row.title || row.case_ref || row.client_ref || row.document_ref || "Internal record", detail: Object.entries(row).filter(([k,v]) => k !== "id" && v != null).map(([k,v]) => `${k.replaceAll("_"," ")}: ${v}`).slice(0,7).join(" · ").slice(0,3000), verification_status: row.verification_status || row.status || "internal record", raw: row });
        }
      }
      setInternal(found);
      setStage("Searching public web sources");
      const { data: webData, error: webError } = await supabase.functions.invoke("external-research-search", { body: { query: term, limit: 8 } });
      if (webError) failures.push(`Public search: ${webError.message}`);
      if (webData?.error) failures.push(`Public search: ${String(webData.error)}`);
      const webRows = Array.isArray(webData?.results) ? webData.results.slice(0, 8) : [];
      if (!webError && !webData?.error && webRows.length === 0) failures.push("Public search returned no indexed pages. Try a more specific name, company or topic.");
      setStage("Reading public source pages");
      const readRows = await Promise.all(webRows.map(async (r: any) => {
        const sourceUrl = r.source_url || r.url;
        if (!sourceUrl) return { ...r, extracted_content: "", extraction_status: "missing_url" };
        try {
          const { data: article, error: readError } = await supabase.functions.invoke("external-research-read", { body: { url: sourceUrl } });
          if (readError || !article?.success) return { ...r, extracted_content: "", extraction_status: "read_failed", read_error: readError?.message || article?.error || "Source text could not be extracted." };
          return { ...r, title: article.title || r.title, published_at: article.published_at || null, extracted_content: String(article.content || "").slice(0, 12000), extraction_status: "read" };
        } catch (readFailure: any) {
          return { ...r, extracted_content: "", extraction_status: "read_failed", read_error: readFailure?.message || "Source reader failed." };
        }
      }));
      setExternal(readRows.map((r: any) => ({ id: r.id, title: r.title || r.source_name || "Public source", type: "Public web", detail: r.extracted_content || r.snippet || r.description || r.read_error || "Page found; no article text was extracted.", source_url: r.source_url || r.url, verification_status: r.verification_status || "needs_review", raw: r })));
      setErrors(failures);
      setStage("");
      toast.success(`Research search completed. ${found.length + webRows.length} findings collected.`);
      await supabase.from("intelligence_activity").insert({ task_type: "combined_research", status: failures.length ? "needs_review" : "completed", title: `Combined research: ${term}`, details: `${found.length} internal records; ${webRows.length} public search results.${failures.length ? " " + failures.join(" | ") : ""}`, items_found: found.length + webRows.length, finished_at: new Date().toISOString() });
    } catch (e: any) {
      setErrors([e?.message || "Research could not be completed."]);
      toast.error(e?.message || "Research failed.");
      setStage("");
    } finally { setBusy(false); }
  }

  async function generateReport() {
    if (!canCreate) return toast.error("Your account does not have permission to create reports.");
    if (!aiProcessingConsent) return toast.error("Confirm that the selected research findings may be sent to the configured AI provider for report drafting.");
    if (!subject.trim() || !sources.length) return toast.error("Run a research search before generating a report.");
    setBusy(true); setStage("Preparing evidence and generating the structured report");
    try {
      const { data, error } = await supabase.functions.invoke("kalexi-intelligence-report", { body: { subject: subject.trim(), research_question: question, internal_findings: internal.map(x => ({ type: x.type, title: x.title, detail: x.detail.replace(/(?:phone|email):[^·]+/gi, "[redacted]"), verification_status: x.verification_status })), external_findings: external.map(x => ({ title: x.title, detail: x.detail, source_url: x.source_url, verification_status: x.verification_status })) } });
      if (error) throw error;
      if (!data?.report) throw new Error(data?.error || "The report service returned no report.");
      setReport(data.report as Report); setTab("report");
      toast.success("Kalexi due-diligence report generated and saved.");
    } catch (e: any) {
      toast.error(e?.message || "Report generation failed.");
      setErrors(prev => [...prev, e?.message || "AI report service unavailable."]);
    } finally { setBusy(false); setStage(""); }
  }

  async function loadRecent() {
    const { data, error } = await supabase.from("intelligence_reports").select("id,report_ref,subject,executive_summary,report_body,created_at,status").order("created_at", { ascending: false }).limit(20);
    if (error) { toast.error(error.message); return; }
    setRecent((data ?? []) as Report[]);
  }

  async function shareReport(r: Report) {
    const shareText = "KALEXI BROKERAGE | " + r.report_ref + "\nSubject: " + r.subject + "\n\n" + r.executive_summary + "\n\nPreliminary AI-assisted assessment. Verify material facts against original evidence.";
    try {
      if (navigator.share) await navigator.share({ title: "Kalexi report " + r.report_ref, text: shareText });
      else { await navigator.clipboard.writeText(shareText); toast.success("Report summary copied for sharing."); }
    } catch (error: any) { if (error?.name !== "AbortError") toast.error("Sharing is unavailable on this device."); }
  }

  async function approveReport(r: Report) {
    if (!allows(session?.access, "research.edit")) return toast.error("Research edit permission is required to approve reports.");
    const { error } = await supabase.from("intelligence_reports").update({ status: "approved", reviewed_by: session?.userId, reviewed_at: new Date().toISOString() }).eq("id", r.id);
    if (error) return toast.error(error.message);
    setReport({ ...r, status: "approved" });
    toast.success("Report marked as reviewed and approved.");
  }

  function downloadReport(r: Report) {
    const doc = new jsPDF({ unit: "mm", format: "a4" });
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 18;
    const contentWidth = pageWidth - margin * 2;
    const sections = Array.isArray(r.report_body?.sections) ? r.report_body.sections as any[] : [];
    let y = 58;
    const addHeader = () => {
      doc.setFillColor(7, 26, 51); doc.rect(0, 0, pageWidth, 34, "F");
      doc.setTextColor(255,255,255); doc.setFont("helvetica","bold"); doc.setFontSize(10);
      doc.text("KALEXI BROKERAGE", margin, 13);
      doc.setFont("helvetica","normal"); doc.setFontSize(8); doc.setTextColor(185,220,245);
      doc.text("DUE DILIGENCE & INTELLIGENCE", margin, 20);
      doc.setDrawColor(40,130,190); doc.line(margin, 26, pageWidth-margin, 26);
    };
    const addFooter = () => {
      const pages = doc.getNumberOfPages();
      for (let i=1;i<=pages;i++) {
        doc.setPage(i); doc.setDrawColor(210,220,230); doc.line(margin,pageHeight-14,pageWidth-margin,pageHeight-14);
        doc.setFontSize(8); doc.setTextColor(110,125,140);
        doc.text("CONFIDENTIAL - PRELIMINARY AI-ASSISTED ASSESSMENT", margin, pageHeight-8);
        doc.text("Page " + i + " of " + pages, pageWidth-margin, pageHeight-8, {align:"right"});
      }
    };
    const ensureSpace = (height:number) => { if (y+height > pageHeight-22) { doc.addPage(); addHeader(); y=46; } };
    const addText = (value:string, size=10, bold=false) => {
      doc.setFont("helvetica", bold ? "bold" : "normal"); doc.setFontSize(size); doc.setTextColor(38,52,68);
      const lines = doc.splitTextToSize(value || "Not established from the available evidence.", contentWidth);
      const lineHeight = size * 0.48;
      for (const line of lines) { ensureSpace(lineHeight+1); doc.text(line, margin, y); y += lineHeight; }
      y += 3;
    };
    addHeader();
    doc.setTextColor(7,26,51); doc.setFont("helvetica","bold"); doc.setFontSize(22);
    doc.text("Due Diligence &", margin, y); y += 10; doc.text("Intelligence Report", margin, y); y += 12;
    doc.setFont("helvetica","normal"); doc.setFontSize(10); doc.setTextColor(90,110,130);
    doc.text("REPORT REFERENCE  " + r.report_ref, margin, y); y += 7;
    doc.text("SUBJECT  " + r.subject, margin, y); y += 7;
    doc.text("GENERATED  " + new Date(r.created_at).toLocaleString(), margin, y); y += 13;
    doc.setDrawColor(25,105,165); doc.line(margin,y,pageWidth-margin,y); y += 9;
    addText("EXECUTIVE SUMMARY",12,true); addText(r.executive_summary,10,false);
    for (const section of sections) { ensureSpace(14); addText(String(section.heading || "Section").toUpperCase(),12,true); addText(String(section.content || ""),10,false); }
    const limitations = Array.isArray(r.report_body?.limitations) ? r.report_body.limitations as string[] : [];
    const actions = Array.isArray(r.report_body?.verification_actions) ? r.report_body.verification_actions as string[] : [];
    if (limitations.length) { addText("LIMITATIONS",12,true); limitations.forEach(x=>addText("- "+x,9)); }
    if (actions.length) { addText("VERIFICATION ACTIONS",12,true); actions.forEach(x=>addText("- "+x,9)); }
    const evidence = Array.isArray(r.report_body?.evidence_register) ? r.report_body.evidence_register as any[] : [];
    if (evidence.length) { addText("EVIDENCE REGISTER",12,true); evidence.forEach((item:any)=>addText(String(item.category || "Evidence") + " | " + String(item.title || "Untitled") + " | " + String(item.status || "needs review") + (item.source_url ? " | " + String(item.source_url) : ""),8)); }
    ensureSpace(26); doc.setFillColor(255,248,230); doc.roundedRect(margin,y,contentWidth,20,2,2,"F");
    doc.setFontSize(8); doc.setTextColor(110,80,30);
    doc.text(doc.splitTextToSize("IMPORTANT: This is an AI-assisted preliminary assessment, not a legal opinion or official registry search. Verify material claims against original evidence before relying on this report.",contentWidth-8),margin+4,y+7);
    addFooter();
    doc.save("Kalexi-" + r.report_ref + ".pdf");
  }

  if (!permitted) return <AppShell><PageHeader title="Kalexi Intelligence" /><NoAccess module="Research Intelligence" /></AppShell>;

  return <AppShell>
    <div className="space-y-6">
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#071a33] via-[#123b67] to-[#1767a5] p-6 text-white shadow-xl sm:p-8">
        <div className="pointer-events-none absolute -right-16 -top-20 h-72 w-72 rounded-full bg-cyan-300/10 blur-3xl" />
        <div className="relative flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <div className="max-w-2xl">
            <div className="mb-3 flex items-center gap-2 text-xs font-semibold tracking-[.22em] text-cyan-200"><BrainCircuit size={17}/> KALEXI INTELLIGENCE</div>
            <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Research beyond records.</h1>
            <p className="mt-3 max-w-xl text-sm leading-6 text-blue-100">A unified workspace for public-source research, internal intelligence, due diligence and evidence-led decision support.</p>
            <div className="mt-5 flex flex-wrap gap-2 text-xs"><span className="rounded-full border border-white/20 bg-white/10 px-3 py-1.5">External intelligence</span><span className="rounded-full border border-white/20 bg-white/10 px-3 py-1.5">Internal knowledge</span><span className="rounded-full border border-white/20 bg-white/10 px-3 py-1.5">Human verification</span></div>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:min-w-[260px]">
            <div className="rounded-2xl border border-white/15 bg-white/10 p-4 backdrop-blur"><Globe2 className="mb-3 text-cyan-200" size={20}/><div className="text-2xl font-bold">{external.length}</div><div className="text-xs text-blue-100">Public findings</div></div>
            <div className="rounded-2xl border border-white/15 bg-white/10 p-4 backdrop-blur"><Database className="mb-3 text-cyan-200" size={20}/><div className="text-2xl font-bold">{internal.length}</div><div className="text-xs text-blue-100">Internal records</div></div>
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[{icon:Search,label:"Unified research",desc:"Search inside and outside Kalexi."},{icon:BrainCircuit,label:"AI-assisted analysis",desc:"Convert evidence into structured findings."},{icon:ShieldCheck,label:"Evidence controls",desc:"Keep verification status visible."},{icon:FileText,label:"Executive reports",desc:"Save and export branded assessments."}].map((x) => <Card key={x.label} className="flex items-start gap-3 p-4"><div className="rounded-xl bg-primary/10 p-2.5 text-primary"><x.icon size={19}/></div><div><div className="text-sm font-semibold">{x.label}</div><p className="mt-1 text-xs text-muted-foreground">{x.desc}</p></div></Card>)}
      </div>

      <Tabs value={tab} onValueChange={v => { setTab(v); if (v === "history") void loadRecent(); }}>
        <TabsList><TabsTrigger value="workspace">Research workspace</TabsTrigger><TabsTrigger value="report" disabled={!report}>Report preview</TabsTrigger><TabsTrigger value="history">Saved reports</TabsTrigger></TabsList>
        <TabsContent value="workspace" className="mt-4 space-y-4">
          <Card className="p-5 sm:p-6">
            <div className="mb-4 flex items-center gap-2"><Sparkles className="text-primary" size={19}/><h2 className="font-semibold">Start an investigation</h2></div>
            <form className="space-y-4" onSubmit={e => { e.preventDefault(); void searchSubject(); }}>
              <div><label className="mb-1.5 block text-sm font-medium">Subject, person, company or property</label><div className="flex flex-col gap-2 sm:flex-row"><Input value={subject} onChange={e => setSubject(e.target.value)} placeholder="e.g. company name, person or property reference" className="h-11"/><Button type="submit" disabled={busy} className="h-11 sm:min-w-36"><Search size={16} className="mr-2"/>{busy ? "Researching…" : "Research subject"}</Button></div></div>
              <div><label className="mb-1.5 block text-sm font-medium">Investigation objective</label><Textarea rows={2} value={question} onChange={e => setQuestion(e.target.value)}/></div>
            </form>
            {stage && <div className="mt-4 flex items-center gap-2 rounded-xl bg-primary/5 p-3 text-sm text-primary"><Loader2 size={16} className="animate-spin"/>{stage}</div>}
            {errors.length > 0 && <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-sm"><div className="mb-1 flex items-center gap-2 font-semibold"><AlertCircle size={16}/> Some research providers or tables were unavailable</div>{errors.map((x,i)=><p key={i} className="text-muted-foreground">{x}</p>)}</div>}
          </Card>
          <div className="grid gap-4 xl:grid-cols-2">
            <Card className="p-5"><div className="mb-3 flex items-center justify-between"><div className="flex items-center gap-2 font-semibold"><Database size={18} className="text-primary"/> Internal intelligence</div><Badge variant="secondary">{internal.length} records</Badge></div>{internal.length ? <div className="max-h-[420px] space-y-3 overflow-auto">{internal.map((f,i)=><div key={f.id || i} className="rounded-xl border p-3"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold">{f.title}</p><Badge variant="outline">{f.type}</Badge></div><p className="mt-2 text-xs leading-5 text-muted-foreground">{f.detail}</p></div>)}</div> : <p className="py-8 text-center text-sm text-muted-foreground">Internal records will appear here after research.</p>}</Card>
            <Card className="p-5"><div className="mb-3 flex items-center justify-between"><div className="flex items-center gap-2 font-semibold"><Globe2 size={18} className="text-primary"/> External intelligence</div><Badge variant="secondary">{external.length} results</Badge></div>{external.length ? <div className="max-h-[420px] space-y-3 overflow-auto">{external.map((f,i)=><div key={f.id || i} className="rounded-xl border p-3"><p className="text-sm font-semibold">{f.title}</p><p className="mt-2 text-xs leading-5 text-muted-foreground">{f.detail}</p>{f.source_url && <a href={f.source_url} target="_blank" rel="noreferrer" className="mt-2 inline-block break-all text-xs text-primary underline">Open source page</a>}<div className="mt-2 text-[11px] text-muted-foreground">Evidence status: {f.verification_status}</div></div>)}</div> : <p className="py-8 text-center text-sm text-muted-foreground">Public findings will appear here after research.</p>}</Card>
          </div>
          <div className="flex flex-col gap-3 rounded-2xl border bg-card p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="font-semibold">Generate a structured due-diligence report</p><p className="text-xs text-muted-foreground">Uses the findings collected above. AI output remains preliminary until reviewed.</p></div><Button disabled={!canCreate || busy || total === 0} onClick={() => void generateReport()}><Sparkles size={16} className="mr-2"/>Generate Kalexi report<ArrowRight size={16} className="ml-2"/></Button></div><label className="flex items-start gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={aiProcessingConsent} onChange={e => setAiProcessingConsent(e.target.checked)} className="mt-0.5"/>I authorize the selected, minimized research findings to be sent to the configured external AI provider to draft this report. Google Gemini free-tier content may be used to improve Google products. Do not submit highly sensitive, privileged or unnecessary personal data. The report requires human review.</label></div>
        </TabsContent>
        <TabsContent value="report" className="mt-4">{report && <ReportPreview report={report} onDownload={() => downloadReport(report)} onShare={() => void shareReport(report)} canApprove={allows(session?.access, "research.edit")} onApprove={() => void approveReport(report)}/>}</TabsContent>
        <TabsContent value="history" className="mt-4"><Card className="divide-y">{recent.length ? recent.map(r=><div key={r.id} className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"><div><div className="font-semibold">{r.subject}</div><div className="mt-1 text-xs text-muted-foreground">{r.report_ref} · {new Date(r.created_at).toLocaleString()} · {r.status}</div><p className="mt-2 line-clamp-2 text-sm text-muted-foreground">{r.executive_summary}</p></div><Button variant="outline" size="sm" onClick={() => { setReport(r); setTab("report"); }}>Open report</Button></div>) : <div className="p-8 text-center text-sm text-muted-foreground">No saved reports loaded. Open this tab again to refresh.</div>}</Card></TabsContent>
      </Tabs>
      <div className="flex items-start gap-3 rounded-xl border border-amber-500/25 bg-amber-500/5 p-4 text-xs leading-5 text-muted-foreground"><ShieldCheck size={17} className="mt-0.5 shrink-0 text-amber-600"/><p><strong className="text-foreground">Investigator responsibility:</strong> Search results and AI-generated analysis are not proof of identity, ownership, misconduct or legal status. Confirm material claims against original records and keep the evidence trail. Similar names must never be treated as the same person without corroboration.</p></div>
    </div>
  </AppShell>;
}

function ReportPreview({ report, onDownload, onShare, canApprove, onApprove }: { report: Report; onDownload: () => void; onShare: () => void; canApprove: boolean; onApprove: () => void }) {
  const body = report.report_body || {};
  const sections = Array.isArray(body.sections) ? body.sections as any[] : [];
  return <Card className="mx-auto max-w-4xl overflow-hidden">
    <div className="bg-gradient-to-r from-[#071a33] to-[#1767a5] p-7 text-white"><div className="text-xs font-semibold tracking-[.2em] text-cyan-200">KALEXI BROKERAGE</div><h2 className="mt-4 text-2xl font-bold">Due Diligence & Intelligence Report</h2><p className="mt-2 text-sm text-blue-100">{report.report_ref} · {new Date(report.created_at).toLocaleDateString()}</p><p className="mt-4 text-lg font-semibold">{report.subject}</p><Badge className="mt-3 bg-white/15 text-white hover:bg-white/15">{report.status}</Badge></div>
    <div className="space-y-6 p-6 sm:p-8"><section><h3 className="mb-2 text-lg font-bold">Executive summary</h3><p className="whitespace-pre-wrap text-sm leading-7 text-muted-foreground">{report.executive_summary}</p></section>{sections.map((s,i)=><section key={i} className="border-t pt-5"><h3 className="mb-2 font-bold">{s.heading}</h3><p className="whitespace-pre-wrap text-sm leading-7 text-muted-foreground">{s.content}</p></section>)}{Array.isArray(body.evidence_register) && body.evidence_register.length > 0 && <section className="border-t pt-5"><h3 className="mb-3 font-bold">Evidence register</h3><div className="space-y-2">{(body.evidence_register as any[]).map((item,i)=><div key={i} className="rounded-lg border p-3 text-xs"><div className="font-semibold">{item.title}</div><div className="mt-1 text-muted-foreground">{item.category} · {item.status}</div>{item.source_url && <a className="mt-1 block break-all text-primary underline" href={item.source_url} target="_blank" rel="noreferrer">{item.source_url}</a>}</div>)}</div></section>}<div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-xs leading-5 text-muted-foreground">Preliminary AI-assisted analysis. Not a legal opinion or official registry search. Validate all material claims against primary evidence.</div><div className="flex flex-wrap gap-2"><Button onClick={onDownload}>Download branded PDF</Button><Button variant="outline" onClick={onShare}><Share2 size={15} className="mr-2"/>Share summary</Button><Button variant="outline" onClick={() => window.print()}>Print / Save PDF</Button>{canApprove && report.status !== "approved" && <Button variant="secondary" onClick={onApprove}><ShieldCheck size={15} className="mr-2"/>Approve reviewed report</Button>}</div></div>
  </Card>;
}
