import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, TrendingUp } from "lucide-react";
import { AppShell, PageHeader } from "@/components/AppShell";
import { useSession, logAudit } from "@/hooks/useSession";
import { allows } from "@/lib/rbac";
import { EmptyState, NoAccess, Panel, StatusPill } from "@/components/records";
import { formatMoney, formatDate } from "@/lib/records";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated/investments/")({ head: () => ({ meta: [{ title: "Company Investments — Kalexi" }, { name: "robots", content: "noindex" }] }), component: InvestmentsPage });
type Investment = { id:string; investment_ref:string; title:string; investment_type:string; description:string|null; strategic_objective:string|null; counterparty:string|null; location:string|null; currency:string; proposed_amount:number; approved_amount:number; amount_invested:number; realized_return:number; expected_return:number|null; expected_return_date:string|null; proposed_on:string; status:string; risk_level:string };
const types = ["property","equipment","technology","agriculture","business","financial","research_development","strategic_partnership","other"];
const statuses = ["proposed","under_review","approved","active","paused","completed","rejected","written_off"];
const blank = { title:"", investment_type:"business", description:"", strategic_objective:"", counterparty:"", location:"", currency:"UGX", proposed_amount:"", approved_amount:"", amount_invested:"", realized_return:"0", expected_return:"", expected_return_date:"", review_date:"", risk_level:"medium", status:"proposed" };

function InvestmentsPage() {
  const { data: session } = useSession(); const access=session?.access; const qc=useQueryClient();
  const canView=allows(access,"finance.view"); const canCreate=allows(access,"finance.create"); const canEdit=allows(access,"finance.edit");
  const [open,setOpen]=useState(false); const [filter,setFilter]=useState("all"); const [form,setForm]=useState(blank); const [editingId,setEditingId]=useState<string|null>(null);
  const investments=useQuery({queryKey:["company-investments",filter],enabled:canView,refetchInterval:60000,refetchOnWindowFocus:true,queryFn:async()=>{
    let q=(supabase as any).from("company_investments").select("*").is("archived_at",null).order("created_at",{ascending:false}).limit(300);
    if(filter!=="all") q=q.eq("status",filter); const {data,error}=await q; if(error) throw error; return (data??[]) as Investment[];
  }});
  const create=useMutation({mutationFn:async()=>{
    if(!session) throw new Error("Your session has expired."); if(form.title.trim().length<3) throw new Error("Enter an investment name.");
    const proposed=Number(form.proposed_amount||0),approved=Number(form.approved_amount||0),invested=Number(form.amount_invested||0);
    if([proposed,approved,invested].some(v=>!Number.isFinite(v)||v<0)) throw new Error("Investment amounts must be zero or positive.");
    if(approved>proposed&&proposed!==0) throw new Error("Approved amount cannot exceed the proposed amount.");
    if(invested>approved&&approved!==0) throw new Error("Amount invested cannot exceed the approved amount.");
    const payload={...form,title:form.title.trim(),description:form.description.trim()||null,strategic_objective:form.strategic_objective.trim()||null,counterparty:form.counterparty.trim()||null,location:form.location.trim()||null,proposed_amount:proposed,approved_amount:approved,amount_invested:invested,realized_return:Number(form.realized_return||0),expected_return:form.expected_return?Number(form.expected_return):null,expected_return_date:form.expected_return_date||null,review_date:form.review_date||null,created_by:session.userId,updated_by:session.userId,owner_id:session.userId};
    const {data,error}=await (supabase as any).from("company_investments").insert(payload).select("id,investment_ref").single(); if(error) throw error;
    await logAudit({actorId:session.userId,actorEmail:session.email,action:"company.investment.created",entityType:"company_investments",entityId:data.id,newValue:payload});
  },onSuccess:()=>{toast.success("Investment proposal recorded.");setOpen(false);setForm(blank);qc.invalidateQueries({queryKey:["company-investments"]});},onError:(e:Error)=>toast.error(e.message)});
  const updateDetails=useMutation({mutationFn:async()=>{
    if(!session||!editingId) throw new Error("Choose an investment to update.");
    const proposed=Number(form.proposed_amount||0),approved=Number(form.approved_amount||0),invested=Number(form.amount_invested||0),realized=Number(form.realized_return||0);
    if([proposed,approved,invested,realized].some(v=>!Number.isFinite(v)||v<0)) throw new Error("Investment amounts must be zero or positive.");
    if(approved>proposed&&proposed!==0) throw new Error("Approved amount cannot exceed the proposed amount.");
    if(invested>approved&&approved!==0) throw new Error("Amount invested cannot exceed the approved amount.");
    const patch={title:form.title.trim(),investment_type:form.investment_type,description:form.description.trim()||null,strategic_objective:form.strategic_objective.trim()||null,counterparty:form.counterparty.trim()||null,location:form.location.trim()||null,currency:form.currency.toUpperCase(),proposed_amount:proposed,approved_amount:approved,amount_invested:invested,realized_return:realized,expected_return:form.expected_return?Number(form.expected_return):null,expected_return_date:form.expected_return_date||null,review_date:form.review_date||null,risk_level:form.risk_level,updated_by:session.userId,updated_at:new Date().toISOString()};
    const {error}=await (supabase as any).from("company_investments").update(patch).eq("id",editingId); if(error) throw error;
    await logAudit({actorId:session.userId,actorEmail:session.email,action:"company.investment.updated",entityType:"company_investments",entityId:editingId,newValue:patch});
  },onSuccess:()=>{toast.success("Investment details updated.");setOpen(false);setEditingId(null);setForm(blank);qc.invalidateQueries({queryKey:["company-investments"]});},onError:(e:Error)=>toast.error(e.message)});
  const updateStatus=useMutation({mutationFn:async({row,status}:{row:Investment;status:string})=>{
    if(!session) throw new Error("Your session has expired."); const patch:any={status,updated_by:session.userId,updated_at:new Date().toISOString()};
    if(status==="approved") patch.approved_on=new Date().toISOString().slice(0,10);
    if(status==="active"&&row.amount_invested>0) patch.invested_on=new Date().toISOString().slice(0,10);
    const {error}=await (supabase as any).from("company_investments").update(patch).eq("id",row.id); if(error) throw error;
    await logAudit({actorId:session.userId,actorEmail:session.email,action:"company.investment.status_changed",entityType:"company_investments",entityId:row.id,newValue:patch});
  },onSuccess:()=>{toast.success("Investment status updated.");qc.invalidateQueries({queryKey:["company-investments"]});},onError:(e:Error)=>toast.error(e.message)});
  if(!canView) return <AppShell><PageHeader title="Company investments"/><NoAccess module="Finance"/></AppShell>;
  const rows=investments.data??[]; const totals=["proposed_amount","approved_amount","amount_invested","realized_return"].map(field=>{const sums=new Map<string,number>();rows.forEach(row=>sums.set(row.currency,(sums.get(row.currency)??0)+Number((row as any)[field]??0)));return Array.from(sums.entries()).map(([currency,value])=>formatMoney(value,currency)).join(" · ")||formatMoney(0,"UGX")});
  return <AppShell>
    <PageHeader title="Company investments" description="Official register of proposed, approved, active and completed company investments." actions={canCreate?<Button onClick={()=>{setEditingId(null);setForm(blank);setOpen(true)}}><Plus className="mr-2 h-4 w-4"/>Record investment</Button>:undefined}/>
    <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{["Proposed","Approved","Invested","Realised returns"].map((label,i)=><div key={label} className="rounded-xl border bg-card p-4"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-xl font-semibold tabular-nums">{totals[i]}</p></div>)}</div>
    <div className="mb-4 flex flex-wrap items-center gap-2"><Select value={filter} onValueChange={setFilter}><SelectTrigger className="w-52"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="all">All investments</SelectItem>{statuses.map(s=><SelectItem key={s} value={s}>{s.replaceAll("_"," ")}</SelectItem>)}</SelectContent></Select><span className="text-xs text-muted-foreground">{rows.length} records</span></div>
    {investments.isLoading?<p className="text-sm text-muted-foreground">Loading investments…</p>:rows.length===0?<EmptyState title="No investments recorded" hint={canCreate?"Record the company's first proposed investment.":"No investment records are available."}/>:<div className="grid gap-4 xl:grid-cols-2">{rows.map(row=><Panel key={row.id} title={row.title}><div className="space-y-3"><div className="flex flex-wrap items-center gap-2"><span className="ref-mono text-xs">{row.investment_ref}</span><StatusPill value={row.status}/><StatusPill value={row.risk_level}/><span className="text-xs text-muted-foreground">{row.investment_type.replaceAll("_"," ")}</span></div>{row.description?<p className="text-sm text-muted-foreground">{row.description}</p>:null}<div className="grid grid-cols-2 gap-3 text-sm">{[["Proposed",row.proposed_amount],["Approved",row.approved_amount],["Invested",row.amount_invested],["Realised return",row.realized_return]].map(([label,value])=><div key={String(label)}><p className="text-xs text-muted-foreground">{label}</p><p className="font-semibold">{formatMoney(Number(value),row.currency)}</p></div>)}</div>{row.strategic_objective?<p className="text-xs text-muted-foreground">Objective: {row.strategic_objective}</p>:null}<p className="text-xs text-muted-foreground">Proposed {formatDate(row.proposed_on)}{row.expected_return_date?" · Expected return "+formatDate(row.expected_return_date):""}</p>{canEdit?<div className="flex flex-wrap items-center gap-2"><Button size="sm" variant="outline" onClick={()=>{setEditingId(row.id);setForm({title:row.title,investment_type:row.investment_type,description:row.description??"",strategic_objective:row.strategic_objective??"",counterparty:row.counterparty??"",location:row.location??"",currency:row.currency,proposed_amount:String(row.proposed_amount),approved_amount:String(row.approved_amount),amount_invested:String(row.amount_invested),realized_return:String(row.realized_return),expected_return:row.expected_return===null?"":String(row.expected_return),expected_return_date:row.expected_return_date??"",review_date:"",risk_level:row.risk_level,status:row.status});setOpen(true)}}>Edit details</Button><span className="text-xs text-muted-foreground">Status</span><Select value={row.status} onValueChange={status=>updateStatus.mutate({row,status})}><SelectTrigger className="w-44"><SelectValue/></SelectTrigger><SelectContent>{statuses.map(s=><SelectItem key={s} value={s}>{s.replaceAll("_"," ")}</SelectItem>)}</SelectContent></Select></div>:null}</div></Panel>)}</div>}
    <Dialog open={open} onOpenChange={setOpen}><DialogContent className="max-h-[88dvh] overflow-y-auto sm:max-w-2xl"><DialogHeader><DialogTitle>{editingId ? "Update company investment" : "Record company investment"}</DialogTitle></DialogHeader><div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1 sm:col-span-2"><Label>Investment name *</Label><Input value={form.title} onChange={e=>setForm({...form,title:e.target.value})}/></div>
      <div className="space-y-1"><Label>Type</Label><Select value={form.investment_type} onValueChange={v=>setForm({...form,investment_type:v})}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent>{types.map(t=><SelectItem key={t} value={t}>{t.replaceAll("_"," ")}</SelectItem>)}</SelectContent></Select></div>
      <div className="space-y-1"><Label>Risk level</Label><Select value={form.risk_level} onValueChange={v=>setForm({...form,risk_level:v})}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent>{["low","medium","high","critical"].map(t=><SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent></Select></div>
      <div className="space-y-1"><Label>Proposed amount</Label><Input type="number" min="0" value={form.proposed_amount} onChange={e=>setForm({...form,proposed_amount:e.target.value})}/></div>
      <div className="space-y-1"><Label>Currency</Label><Input maxLength={3} value={form.currency} onChange={e=>setForm({...form,currency:e.target.value.toUpperCase()})}/></div>
      <div className="space-y-1"><Label>Approved amount</Label><Input type="number" min="0" value={form.approved_amount} onChange={e=>setForm({...form,approved_amount:e.target.value})}/></div>
      <div className="space-y-1"><Label>Already invested</Label><Input type="number" min="0" value={form.amount_invested} onChange={e=>setForm({...form,amount_invested:e.target.value})}/></div>
      <div className="space-y-1"><Label>Realised return to date</Label><Input type="number" min="0" value={form.realized_return} onChange={e=>setForm({...form,realized_return:e.target.value})}/></div>
      <div className="space-y-1"><Label>Expected return</Label><Input type="number" min="0" value={form.expected_return} onChange={e=>setForm({...form,expected_return:e.target.value})}/></div>
      <div className="space-y-1"><Label>Expected return date</Label><Input type="date" value={form.expected_return_date} onChange={e=>setForm({...form,expected_return_date:e.target.value})}/></div>
      <div className="space-y-1"><Label>Review date</Label><Input type="date" value={form.review_date} onChange={e=>setForm({...form,review_date:e.target.value})}/></div>
      <div className="space-y-1"><Label>Counterparty / investee</Label><Input value={form.counterparty} onChange={e=>setForm({...form,counterparty:e.target.value})}/></div>
      <div className="space-y-1"><Label>Location</Label><Input value={form.location} onChange={e=>setForm({...form,location:e.target.value})}/></div>
      <div className="space-y-1 sm:col-span-2"><Label>Strategic objective supported</Label><Input value={form.strategic_objective} onChange={e=>setForm({...form,strategic_objective:e.target.value})}/></div>
      <div className="space-y-1 sm:col-span-2"><Label>Description and business case</Label><Textarea rows={3} value={form.description} onChange={e=>setForm({...form,description:e.target.value})}/></div>
      <div className="flex justify-end gap-2 sm:col-span-2"><Button variant="outline" onClick={()=>setOpen(false)}>Cancel</Button><Button disabled={create.isPending||updateDetails.isPending} onClick={()=>editingId?updateDetails.mutate():create.mutate()}><TrendingUp className="mr-2 h-4 w-4"/>{editingId?"Save changes":"Save proposal"}</Button></div>
    </div></DialogContent></Dialog>
  </AppShell>;
}
