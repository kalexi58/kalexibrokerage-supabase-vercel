import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlignCenter, AlignLeft, AlignRight, Bold, ChevronDown,
  FilePlus2, FileText, Heading1, Heading2, ImagePlus, Italic, List,
  ListOrdered, MessageSquare, MoreHorizontal, Redo2, Save,
  Search, Share2, Sparkles, Underline, Undo2, WandSparkles,
} from "lucide-react";
import { AppShell, PageHeader } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { useSession, logAudit } from "@/hooks/useSession";
import { supabase } from "@/integrations/supabase/client";
import { allows } from "@/lib/rbac";
import { toast } from "sonner";
import { DocumentExportToolbar } from "@/components/DocumentExportToolbar";
import { getCompanyBranding, getCompanyDocumentSignature } from "@/lib/brand.functions";

export const Route = createFileRoute("/_authenticated/document-studio")({
  head: () => ({ meta: [{ title: "Document Studio — Kalexi System" }, { name: "robots", content: "noindex" }] }),
  component: DocumentStudioPage,
});

const templates = [
  { name: "Service Agreement", type: "Legal", detail: "Formal agreement with parties, terms and signatures", icon: "§" },
  { name: "Client Onboarding Form", type: "Client", detail: "Capture client details and declarations", icon: "◎" },
  { name: "Property Inspection Report", type: "Property", detail: "Site condition, boundaries and observations", icon: "⌂" },
  { name: "Due Diligence Report", type: "Compliance", detail: "Verification findings and recommendations", icon: "✓" },
  { name: "Business Proposal", type: "Business", detail: "Structured proposal with scope and commercial terms", icon: "↗" },
  { name: "Official Letter", type: "Correspondence", detail: "Company letter with reference and sign-off", icon: "✉" },
];

function DocumentStudioPage() {
  const { data: session } = useSession();
  const companyBranding = useQuery({ queryKey: ["company-branding"], queryFn: () => getCompanyBranding({ data: undefined }), staleTime: 60_000 });
  const companySignature = useQuery({ queryKey: ["company-document-signature"], queryFn: () => getCompanyDocumentSignature({ data: undefined }), staleTime: 60_000 });
  const editor = useRef<HTMLDivElement>(null);
  const [title, setTitle] = useState("Untitled document");
  const [activeTemplate, setActiveTemplate] = useState("Blank document");
  const [showTemplates, setShowTemplates] = useState(true);
  const [saved, setSaved] = useState(false);
  const [savedRef, setSavedRef] = useState<string | null>(null);
  const [savedVersion, setSavedVersion] = useState(0);
  const [savingDraft, setSavingDraft] = useState(false);
  const [fontSize, setFontSize] = useState("12");
  const [fontFamily, setFontFamily] = useState("Arial");
  const [pageSize, setPageSize] = useState("A4");
  const [search, setSearch] = useState("");
  const [showComments, setShowComments] = useState(false);
  const canCreate = allows(session?.access, "documents.create");

  const filtered = useMemo(() => templates.filter(t => (t.name + t.type).toLowerCase().includes(search.toLowerCase())), [search]);

  function command(name: string, value?: string) {
    editor.current?.focus();
    document.execCommand(name, false, value);
    setSaved(false);
  }
  function insertTemplate(name: string) {
    setTitle(name);
    setActiveTemplate(name);
    setShowTemplates(false);
    if (editor.current) {
      const body = name === "Service Agreement"
        ? "<h1>SERVICE AGREEMENT</h1><p><b>Agreement reference:</b> KBL-________</p><p>This Agreement is made between:</p><p><b>PARTY A:</b> [Full legal name and address]</p><p><b>PARTY B:</b> [Full legal name and address]</p><h2>1. PURPOSE AND SCOPE</h2><p>Describe the purpose, scope and responsibilities of the parties.</p><h2>2. TERMS AND CONDITIONS</h2><p>Set out the agreed terms, obligations and applicable conditions.</p><h2>3. EXECUTION</h2><p>Signed by the authorised parties on the date indicated below.</p><br/><table><tbody><tr><td><b>PARTY A</b><br/><br/>Name: __________________<br/>Signature: ______________<br/>Date: ___________________</td><td><b>PARTY B</b><br/><br/>Name: __________________<br/>Signature: ______________<br/>Date: ___________________</td></tr></tbody></table>"
        : "<h1>" + name.toUpperCase() + "</h1><p><b>Document reference:</b> KBL-________</p><p><b>Date:</b> " + new Date().toLocaleDateString() + "</p><p><b>Prepared by:</b> " + (session?.profile?.full_name || "Kalexi Brokerage Ltd") + "</p><hr/><h2>1. INTRODUCTION</h2><p>Enter the purpose and background of this document.</p><h2>2. DETAILS</h2><p>Add the relevant information here. Use the formatting toolbar to structure your document professionally.</p><h2>3. CONCLUSION / NEXT STEPS</h2><p>Record decisions, responsibilities and next steps.</p><br/><p>Prepared by: __________________________</p><p>Approved by: __________________________</p>";
      editor.current.innerHTML = body;
    }
    setSaved(false);
  }

  function insertTable() {
    command("insertHTML", '<table style="width:100%;border-collapse:collapse;margin:16px 0" border="1"><tbody><tr><td style="padding:8px">Header 1</td><td style="padding:8px">Header 2</td><td style="padding:8px">Header 3</td></tr><tr><td style="padding:8px">Detail</td><td style="padding:8px">Detail</td><td style="padding:8px">Detail</td></tr><tr><td style="padding:8px">Detail</td><td style="padding:8px">Detail</td><td style="padding:8px">Detail</td></tr></tbody></table><p><br/></p>');
  }

  async function saveDraft() {
    if (!editor.current || !session?.userId) {
      toast.error("Your authenticated staff session is required to save this document.");
      return;
    }
    if (!title.trim()) {
      toast.error("Enter a document title before saving.");
      return;
    }
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${title.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] ?? c))}</title><style>body{font-family:Arial,sans-serif;color:#1e293b;line-height:1.7;max-width:850px;margin:36px auto;padding:0 32px}table{width:100%;border-collapse:collapse}td,th{border:1px solid #cbd5e1;padding:8px}h1{font-size:26px}h2{font-size:19px;margin-top:28px}@media print{body{margin:0}}</style></head><body><header style="border-bottom:1px solid #e2e8f0;padding-bottom:14px;margin-bottom:36px;font-size:11px;letter-spacing:3px;color:#64748b">KALEXI BROKERAGE LTD · OFFICIAL DOCUMENT</header><h1>${title}</h1>${editor.current.innerHTML}<footer style="border-top:1px solid #e2e8f0;margin-top:48px;padding-top:12px;text-align:center;font-size:10px;color:#94a3b8">CONFIDENTIAL · KALEXI BROKERAGE LTD</footer></body></html>`;
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const path = `${session.userId}/document-studio/${crypto.randomUUID()}.html`;
    setSavingDraft(true);
    try {
      const { error: uploadError } = await supabase.storage.from("kalexi-vault").upload(path, blob, {
        contentType: "text/html",
        upsert: false,
      });
      if (uploadError) throw uploadError;
      const nextVersion = savedVersion + 1;
      const { data: row, error: insertError } = await supabase.from("documents").insert({
        title: title.trim(),
        document_type: "report",
        storage_path: path,
        mime_type: "text/html",
        size_bytes: blob.size,
        parent_type: savedRef ? "document_version" : "general",
        parent_id: savedRef ?? "00000000-0000-0000-0000-000000000000",
        verification_status: "unverified",
        confidential: true,
        version: nextVersion,
        status: "active",
        created_by: session.userId,
      }).select("id, document_ref").single();
      if (insertError) {
        await supabase.storage.from("kalexi-vault").remove([path]);
        throw insertError;
      }
      if (!savedRef) setSavedRef(row.id);
      setSavedVersion(nextVersion);
      setSaved(true);
      await logAudit({
        actorId: session.userId,
        actorEmail: session.email,
        action: savedRef ? "document.studio_updated" : "document.studio_created",
        entityType: "documents",
        entityId: savedRef,
        newValue: { title: title.trim(), storage_path: path, mime_type: "text/html" },
      });
      toast.success("Document saved securely to the Document Vault.");
    } catch (error) {
      console.error("[document-studio] Save failed.", error);
      toast.error(error instanceof Error ? error.message : "The document could not be saved.");
    } finally {
      setSavingDraft(false);
    }
  }

  if (!canCreate) return <AppShell><PageHeader title="Document Studio" /><div className="rounded-xl border bg-card p-8 text-sm text-muted-foreground">You do not have permission to create documents.</div></AppShell>;

  return (
    <AppShell>
      <div className="no-print">
        <PageHeader title="Document Studio" description="Create polished company documents, structure pages and prepare files for review." actions={<div className="flex gap-2"><Button variant="outline" onClick={() => setShowTemplates(v => !v)}><FilePlus2 className="mr-2 h-4 w-4"/>New document</Button><Button onClick={() => void saveDraft()} disabled={savingDraft}><Save className="mr-2 h-4 w-4"/>{savingDraft ? "Saving…" : savedRef ? "Save changes" : "Save draft"}</Button></div>} />
      </div>

      <div className="mb-5 grid gap-3 md:grid-cols-3">
        <div className="rounded-xl border bg-card p-4 shadow-sm"><div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground"><FileText className="h-4 w-4 text-primary"/>Document workspace</div><p className="mt-2 text-lg font-semibold">Create with structure</p><p className="mt-1 text-xs text-muted-foreground">Professional layouts for letters, reports, agreements and forms.</p></div>
        <div className="rounded-xl border bg-card p-4 shadow-sm"><div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground"><WandSparkles className="h-4 w-4 text-primary"/>Design controls</div><p className="mt-2 text-lg font-semibold">Fine document control</p><p className="mt-1 text-xs text-muted-foreground">Typography, headings, tables, alignment and page setup.</p></div>
        <div className="rounded-xl border bg-card p-4 shadow-sm"><div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground"><Share2 className="h-4 w-4 text-primary"/>Ready for workflow</div><p className="mt-2 text-lg font-semibold">Prepare for review</p><p className="mt-1 text-xs text-muted-foreground">Print or create a PDF for circulation and approval.</p></div>
      </div>

      <div className="grid min-w-0 gap-4 xl:grid-cols-[270px_minmax(0,1fr)]">
        {showTemplates && <aside className="no-print rounded-xl border bg-card p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between"><div><p className="text-sm font-semibold">Start a document</p><p className="text-xs text-muted-foreground">Choose a professional layout</p></div><Badge variant="secondary">6 templates</Badge></div>
          <div className="relative mb-3"><Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground"/><Input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Find a template" className="pl-9"/></div>
          <button onClick={()=>insertTemplate("Blank document")} className="mb-2 flex w-full items-center gap-3 rounded-lg border border-primary/30 bg-primary/5 p-3 text-left hover:bg-primary/10"><span className="grid h-9 w-9 place-items-center rounded-lg bg-primary text-primary-foreground"><FilePlus2 className="h-4 w-4"/></span><span><span className="block text-sm font-semibold">Blank document</span><span className="block text-xs text-muted-foreground">Start from a clean page</span></span></button>
          <div className="space-y-2">{filtered.map(t=><button key={t.name} onClick={()=>insertTemplate(t.name)} className="flex w-full items-center gap-3 rounded-lg border border-transparent p-3 text-left transition hover:border-border hover:bg-muted/60"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-muted font-semibold text-primary">{t.icon}</span><span className="min-w-0"><span className="block text-sm font-medium">{t.name}</span><span className="block text-xs text-muted-foreground">{t.detail}</span><span className="mt-1 block text-[10px] font-semibold uppercase tracking-wider text-primary">{t.type}</span></span></button>)}</div>
        </aside>}

        <section className="min-w-0 overflow-hidden rounded-xl border bg-card shadow-sm">
          <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b bg-muted/30 px-4 py-3">
            <div className="min-w-0 flex-1"><Input aria-label="Document title" value={title} onChange={e=>setTitle(e.target.value)} className="h-9 max-w-md border-transparent bg-transparent text-base font-semibold shadow-none focus-visible:bg-background"/><div className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground"><span className="h-1.5 w-1.5 rounded-full bg-amber-500"/>{saved ? `Saved · v${savedVersion}` : "Unsaved changes"} · {activeTemplate}</div></div>
            <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={()=>setShowComments(v=>!v)}><MessageSquare className="mr-1.5 h-4 w-4"/>Review</Button><DocumentExportToolbar /></div>
          </div>
          <div className="no-print flex flex-wrap items-center gap-1 border-b px-3 py-2">
            <ToolButton label="Undo" onClick={()=>command("undo")}><Undo2/></ToolButton><ToolButton label="Redo" onClick={()=>command("redo")}><Redo2/></ToolButton><Separator orientation="vertical" className="mx-1 h-7"/>
            <select aria-label="Font family" value={fontFamily} onChange={e=>{setFontFamily(e.target.value);command("fontName",e.target.value)}} className="h-8 rounded-md border bg-background px-2 text-xs"><option>Arial</option><option>Georgia</option><option>Times New Roman</option><option>Calibri</option><option>Verdana</option></select>
            <select aria-label="Font size" value={fontSize} onChange={e=>{setFontSize(e.target.value);command("fontSize",e.target.value==="10"?"2":e.target.value==="12"?"3":e.target.value==="14"?"4":e.target.value==="16"?"5":e.target.value==="18"?"6":"7")}} className="h-8 w-16 rounded-md border bg-background px-2 text-xs"><option value="10">10</option><option value="12">12</option><option value="14">14</option><option value="16">16</option><option value="18">18</option><option value="24">24</option></select>
            <Separator orientation="vertical" className="mx-1 h-7"/>
            <ToolButton label="Bold" onClick={()=>command("bold")}><Bold/></ToolButton><ToolButton label="Italic" onClick={()=>command("italic")}><Italic/></ToolButton><ToolButton label="Underline" onClick={()=>command("underline")}><Underline/></ToolButton>
            <Separator orientation="vertical" className="mx-1 h-7"/>
            <ToolButton label="Heading 1" onClick={()=>command("formatBlock","h1")}><Heading1/></ToolButton><ToolButton label="Heading 2" onClick={()=>command("formatBlock","h2")}><Heading2/></ToolButton><ToolButton label="Bulleted list" onClick={()=>command("insertUnorderedList")}><List/></ToolButton><ToolButton label="Numbered list" onClick={()=>command("insertOrderedList")}><ListOrdered/></ToolButton>
            <Separator orientation="vertical" className="mx-1 h-7"/>
            <ToolButton label="Align left" onClick={()=>command("justifyLeft")}><AlignLeft/></ToolButton><ToolButton label="Align centre" onClick={()=>command("justifyCenter")}><AlignCenter/></ToolButton><ToolButton label="Align right" onClick={()=>command("justifyRight")}><AlignRight/></ToolButton><ToolButton label="Insert table" onClick={insertTable}><span className="text-xs font-bold">▦</span></ToolButton>
            <ToolButton label="Insert image" onClick={()=>{const url=window.prompt("Paste an image URL");if(url)command("insertImage",url)}}><ImagePlus/></ToolButton>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/20 px-4 py-2 text-xs text-muted-foreground">
            <div className="flex items-center gap-2"><span>Page setup</span><select value={pageSize} onChange={e=>setPageSize(e.target.value)} className="h-7 rounded border bg-background px-2"><option>A4</option><option>Letter</option><option>Legal</option></select><span>· Portrait</span></div>
            <span>100% · {session?.profile?.full_name || "Kalexi workspace"}</span>
          </div>

          <div className="document-studio-stage overflow-auto bg-slate-100/80 p-4 md:p-8">
            <div className="document-print-root document-studio-page mx-auto min-h-[1056px] w-full max-w-[794px] bg-white px-8 py-10 text-slate-800 shadow-[0_8px_32px_rgba(15,23,42,.12)] md:px-[88px] md:py-[76px]" style={{fontFamily}}>
              <div className="mb-10 flex items-center justify-between border-b border-slate-200 pb-4 text-[10px] uppercase tracking-[.2em] text-slate-400"><div className="flex items-center gap-3"><img src={companyBranding.data?.logoUrl ?? "/favicon.png"} alt="Kalexi logo" className="h-10 w-10 object-contain"/><span>KALEXI BROKERAGE LTD</span></div><span>Official document</span></div>
              <div ref={editor} contentEditable suppressContentEditableWarning onInput={()=>setSaved(false)} spellCheck className="min-h-[760px] text-[14px] leading-[1.85] outline-none empty:before:text-slate-300 empty:before:content-['Start_writing_your_document_here…'] [&_h1]:mb-5 [&_h1]:text-2xl [&_h1]:font-bold [&_h1]:tracking-tight [&_h2]:mb-3 [&_h2]:mt-7 [&_h2]:text-lg [&_h2]:font-semibold [&_p]:mb-3 [&_table]:my-4 [&_table]:w-full [&_td]:border [&_td]:border-slate-300 [&_td]:p-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6" />
              <div className="mt-12 grid grid-cols-2 gap-8 border-t border-slate-200 pt-4 text-[9px] tracking-wider text-slate-500"><div>{companySignature.data?.signatureUrl ? <img src={companySignature.data.signatureUrl} alt="Company authorised signature" className="mb-1 h-12 max-w-44 object-contain object-left"/> : <div className="mb-1 h-12 w-44 border-b border-slate-400"/>}<p className="border-t pt-1">AUTHORISED SIGNATORY · KALEXI BROKERAGE LTD</p></div><div><div className="mb-1 h-12 w-44 border-b border-slate-400"/><p className="border-t pt-1">CLIENT / COUNTERPARTY SIGNATURE</p></div></div><p className="mt-6 text-center text-[9px] tracking-wider text-slate-400">CONFIDENTIAL · KALEXI BROKERAGE LTD · YOU GROW, WE GROW</p>
            </div>
          </div>
          {showComments && <div className="no-print border-t bg-amber-50/70 p-4"><p className="text-sm font-semibold text-amber-900">Review workspace</p><p className="mt-1 text-xs text-amber-800">Comments and collaborative review will be connected to shared document workflows in the next backend release.</p></div>}
          <div className="no-print flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3 text-xs text-muted-foreground"><span>Document Studio · {pageSize} page · Saved drafts are stored in the secure Document Vault</span><span className="flex items-center gap-1"><Sparkles className="h-3.5 w-3.5 text-primary"/>Kalexi professional layout</span></div>
        </section>
      </div>
      <style>{`
        @media print {
          @page { size: ${pageSize === "A4" ? "A4" : pageSize}; margin: 18mm; }
          body * { visibility: hidden !important; }
          .document-studio-page, .document-studio-page * { visibility: visible !important; }
          .document-studio-stage { position: absolute !important; inset: 0 !important; padding: 0 !important; background: white !important; overflow: visible !important; }
          .document-studio-page { width: 100% !important; max-width: none !important; min-height: 0 !important; padding: 0 !important; box-shadow: none !important; }
        }
      `}</style>
    </AppShell>
  );
}

function ToolButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return <Button type="button" variant="ghost" size="icon" title={label} aria-label={label} onClick={onClick} className="h-8 w-8 [&_svg]:h-4 [&_svg]:w-4">{children}</Button>;
}
