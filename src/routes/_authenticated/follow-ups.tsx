import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AppShell, PageHeader } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useSession, logAudit } from "@/hooks/useSession";
import { allows } from "@/lib/rbac";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/follow-ups")({
  head: () => ({ meta: [{ title: "Follow-up & Responsibility Centre — Kalexi" }, { name: "robots", content: "noindex" }] }),
  component: FollowUpsPage,
});

type Task = {
  id: string; title: string; detail: string | null; assigned_to: string | null; due_date: string | null;
  status: string; stage: string; next_action: string | null; next_follow_up_at: string | null;
  last_follow_up_at: string | null; follow_up_notes: string | null; charge_amount: number | null;
  charge_currency: string; payment_status: string; evidence_url: string | null;
  requires_verification: boolean; verification_complete: boolean; risk_clearance_required: boolean;
  risk_clearance_complete: boolean; invoice_required: boolean; invoice_complete: boolean;
};
type Staff = { id: string; full_name: string };
const inputClass="h-10 w-full rounded-md border bg-background px-3 text-sm";

function FollowUpsPage() {
  const { data: session } = useSession();
  const access=session?.access;
  const qc=useQueryClient();
  const canView=allows(access,"tasks.view"), canCreate=allows(access,"tasks.create"), canEdit=allows(access,"tasks.edit");
  const [form,setForm]=useState({title:"",detail:"",assigned_to:"",due_date:"",stage:"intake",next_action:"",next_follow_up_at:"",charge_amount:"",charge_currency:"UGX",payment_status:"not_required",evidence_url:"",requires_verification:false,risk_clearance_required:false,invoice_required:false});
  const tasks=useQuery({queryKey:["follow-up-centre"],enabled:canView,refetchInterval:60000,queryFn:async()=>{
    const {data,error}=await (supabase as any).from("tasks").select("*").is("archived_at",null).order("due_date",{ascending:true,nullsFirst:false});
    if(error)throw error; return (data??[]) as Task[];
  }});
  const staff=useQuery({queryKey:["follow-up-staff"],enabled:canView,queryFn:async()=>{
    const {data,error}=await (supabase as any).from("profiles").select("id,full_name").eq("status","active").order("full_name");
    if(error)throw error; return (data??[]) as Staff[];
  }});
  const update=useMutation({mutationFn:async({id,patch}:{id:string;patch:Record<string,unknown>})=>{
    if(!session)throw new Error("Your session has expired.");
    const {error}=await (supabase as any).from("tasks").update({...patch,updated_at:new Date().toISOString()}).eq("id",id);
    if(error)throw error;
    await logAudit({actorId:session.userId,actorEmail:session.email,action:"task.follow_up_updated",entityType:"tasks",entityId:id,newValue:patch});
  },onSuccess:()=>{toast.success("Follow-up updated.");qc.invalidateQueries({queryKey:["follow-up-centre"]});},onError:(e:Error)=>toast.error(e.message)});
  const create=useMutation({mutationFn:async()=>{
    if(!session)throw new Error("Your session has expired.");
    if(!form.title.trim())throw new Error("Enter a task or follow-up title.");
    const amount=form.charge_amount.trim()?Number(form.charge_amount):null;
    if(amount!==null&&(!Number.isFinite(amount)||amount<0))throw new Error("Enter a valid charge amount.");
    const payload={...form,title:form.title.trim(),detail:form.detail.trim()||null,assigned_to:form.assigned_to||null,due_date:form.due_date||null,next_action:form.next_action.trim()||null,next_follow_up_at:form.next_follow_up_at?new Date(form.next_follow_up_at).toISOString():null,charge_amount:amount,evidence_url:form.evidence_url.trim()||null,status:"open",created_by:session.userId};
    const {data,error}=await (supabase as any).from("tasks").insert(payload).select("id").single();
    if(error)throw error;
    await logAudit({actorId:session.userId,actorEmail:session.email,action:"task.follow_up_created",entityType:"tasks",entityId:data.id,newValue:{title:payload.title,assigned_to:payload.assigned_to}});
  },onSuccess:()=>{toast.success("Follow-up task created.");setForm({title:"",detail:"",assigned_to:"",due_date:"",stage:"intake",next_action:"",next_follow_up_at:"",charge_amount:"",charge_currency:"UGX",payment_status:"not_required",evidence_url:"",requires_verification:false,risk_clearance_required:false,invoice_required:false});qc.invalidateQueries({queryKey:["follow-up-centre"]});},onError:(e:Error)=>toast.error(e.message)});

  if(!canView)return <AppShell><PageHeader title="Follow-up & Responsibility Centre"/><p className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">Your role does not have access to operational follow-ups.</p></AppShell>;
  const list=tasks.data??[];
  const open=list.filter(t=>t.status!=="completed").length;
  const overdue=list.filter(t=>t.status!=="completed"&&t.due_date&&t.due_date<new Date().toISOString().slice(0,10)).length;
  const blocked=(t:Task)=> (t.requires_verification&&!t.verification_complete)||(t.risk_clearance_required&&!t.risk_clearance_complete)||(t.invoice_required&&!t.invoice_complete);
  const money=(t:Task)=>t.charge_amount===null?"No charge":new Intl.NumberFormat("en",{style:"currency",currency:t.charge_currency,maximumFractionDigits:2}).format(Number(t.charge_amount));

  return <AppShell>
    <PageHeader title="Follow-up & Responsibility Centre" description="Assigned officers, next actions, deadlines, charges, evidence and completion controls."/>
    <div className="mb-5 grid gap-3 sm:grid-cols-3"><div className="rounded-xl border bg-card p-4"><p className="text-xs text-muted-foreground">Open responsibilities</p><p className="mt-1 text-2xl font-semibold">{open}</p></div><div className="rounded-xl border bg-card p-4"><p className="text-xs text-muted-foreground">Overdue</p><p className="mt-1 text-2xl font-semibold">{overdue}</p></div><div className="rounded-xl border bg-card p-4"><p className="text-xs text-muted-foreground">Awaiting checks</p><p className="mt-1 text-2xl font-semibold">{list.filter(t=>t.status!=="completed"&&blocked(t)).length}</p></div></div>
    {canCreate&&<section className="mb-6 rounded-xl border bg-card p-4"><h2 className="mb-3 font-semibold">Create responsibility / follow-up</h2><div className="grid gap-3 sm:grid-cols-2">
      <Input placeholder="Task or follow-up title" value={form.title} onChange={e=>setForm({...form,title:e.target.value})}/>
      <select className={inputClass} value={form.assigned_to} onChange={e=>setForm({...form,assigned_to:e.target.value})}><option value="">Assign officer</option>{(staff.data??[]).map(s=><option key={s.id} value={s.id}>{s.full_name}</option>)}</select>
      <Input type="date" value={form.due_date} onChange={e=>setForm({...form,due_date:e.target.value})}/>
      <Input type="datetime-local" value={form.next_follow_up_at} onChange={e=>setForm({...form,next_follow_up_at:e.target.value})}/>
      <Input placeholder="Stage (e.g. verification, inspection)" value={form.stage} onChange={e=>setForm({...form,stage:e.target.value})}/>
      <Input placeholder="Next required action" value={form.next_action} onChange={e=>setForm({...form,next_action:e.target.value})}/>
      <Input placeholder="Charge amount (optional)" inputMode="decimal" value={form.charge_amount} onChange={e=>setForm({...form,charge_amount:e.target.value})}/>
      <select className={inputClass} value={form.charge_currency} onChange={e=>setForm({...form,charge_currency:e.target.value})}>{["UGX","USD","EUR","GBP","KES","TZS"].map(c=><option key={c}>{c}</option>)}</select>
      <select className={inputClass} value={form.payment_status} onChange={e=>setForm({...form,payment_status:e.target.value})}>{["not_required","unpaid","part_paid","paid","waived"].map(s=><option key={s}>{s}</option>)}</select>
      <Input placeholder="Evidence or invoice URL" value={form.evidence_url} onChange={e=>setForm({...form,evidence_url:e.target.value})}/>
      <div className="sm:col-span-2"><Textarea placeholder="Details, client/transaction reference, and instructions" value={form.detail} onChange={e=>setForm({...form,detail:e.target.value})}/></div>
    </div><div className="mt-3 flex flex-wrap gap-4 text-sm">{([["requires_verification","Verification required"],["risk_clearance_required","Risk clearance required"],["invoice_required","Invoice required"]] as const).map(([key,label])=><label key={key} className="flex items-center gap-2"><input type="checkbox" checked={form[key]} onChange={e=>setForm({...form,[key]:e.target.checked})}/>{label}</label>)}</div><Button className="mt-4" disabled={create.isPending} onClick={()=>create.mutate()}>{create.isPending?"Saving…":"Create follow-up"}</Button></section>}
    {tasks.isLoading?<p className="text-sm text-muted-foreground">Loading responsibilities…</p>:tasks.isError?<p role="alert" className="text-sm text-destructive">Tasks could not be loaded. Check task permissions and database migration.</p>:<div className="space-y-3">{list.map(t=><article key={t.id} className="rounded-xl border bg-card p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h3 className="font-semibold">{t.title}</h3><p className="mt-1 text-xs text-muted-foreground">{staff.data?.find(s=>s.id===t.assigned_to)?.full_name??"Unassigned"} · {t.stage||"General"} · Due {t.due_date??"not set"}</p></div><span className="rounded-full border px-2.5 py-1 text-xs capitalize">{t.status.replaceAll("_"," ")}</span></div>{t.detail&&<p className="mt-3 whitespace-pre-wrap text-sm text-muted-foreground">{t.detail}</p>}<div className="mt-3 grid gap-2 text-sm sm:grid-cols-3"><p><span className="text-muted-foreground">Next action:</span> {t.next_action||"Not set"}</p><p><span className="text-muted-foreground">Charge:</span> {money(t)} · {t.payment_status.replaceAll("_"," ")}</p><p><span className="text-muted-foreground">Next follow-up:</span> {t.next_follow_up_at?new Date(t.next_follow_up_at).toLocaleString():"Not scheduled"}</p></div>
      <div className="mt-3 flex flex-wrap gap-4 text-xs">{t.requires_verification&&<label className="flex items-center gap-2"><input type="checkbox" checked={t.verification_complete} disabled={!canEdit} onChange={e=>update.mutate({id:t.id,patch:{verification_complete:e.target.checked}})}/>Verification complete</label>}{t.risk_clearance_required&&<label className="flex items-center gap-2"><input type="checkbox" checked={t.risk_clearance_complete} disabled={!canEdit} onChange={e=>update.mutate({id:t.id,patch:{risk_clearance_complete:e.target.checked}})}/>Risk cleared</label>}{t.invoice_required&&<label className="flex items-center gap-2"><input type="checkbox" checked={t.invoice_complete} disabled={!canEdit} onChange={e=>update.mutate({id:t.id,patch:{invoice_complete:e.target.checked}})}/>Invoice completed</label>}</div>
      {t.evidence_url&&<a className="mt-3 inline-block text-sm text-primary underline" href={t.evidence_url} target="_blank" rel="noreferrer">Open evidence</a>}
      <div className="mt-4 flex flex-wrap gap-2">{canEdit&&<Button size="sm" variant="outline" onClick={()=>{const note=window.prompt("Record the follow-up outcome:");if(note?.trim())update.mutate({id:t.id,patch:{last_follow_up_at:new Date().toISOString(),follow_up_notes:[t.follow_up_notes,note.trim()].filter(Boolean).join("\n")}});}}>Log follow-up</Button>}{canEdit&&t.status!=="completed"&&<Button size="sm" disabled={blocked(t)} onClick={()=>update.mutate({id:t.id,patch:{status:"completed",completed_at:new Date().toISOString()}})}>{blocked(t)?"Complete required checks first":"Mark complete"}</Button>}</div>
    </article>)}</div>}
  </AppShell>;
}
