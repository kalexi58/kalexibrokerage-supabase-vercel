import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AppShell, PageHeader } from "@/components/AppShell";
import { useSession } from "@/hooks/useSession";
import { allows } from "@/lib/rbac";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const Route = createFileRoute("/_authenticated/founder-centre")({ component: FounderCentrePage });
const db = supabase as any;

function FounderCentrePage() {
  const { data: session } = useSession();
  const qc = useQueryClient();
  const access = session?.access;
  const canView = allows(access, "founder.view");
  const canCreate = allows(access, "founder.create");
  const canApprove = allows(access, "founder.approve");
  const [contributor,setContributor] = useState("");
  const [kind,setKind] = useState("cash");
  const [description,setDescription] = useState("");
  const [amount,setAmount] = useState("");
  const [currency,setCurrency] = useState("UGX");
  const [date,setDate] = useState(new Date().toISOString().slice(0,10));
  const [evidence,setEvidence] = useState("");
  const records = useQuery({queryKey:["founder-contributions"],enabled:canView,queryFn:async()=>{const {data,error}=await db.from("founder_contributions").select("*").is("archived_at",null).order("contribution_date",{ascending:false});if(error)throw error;return data??[];}});
  const create = useMutation({mutationFn:async()=>{if(!session?.userId)throw new Error("Sign in again.");const {error}=await db.from("founder_contributions").insert({contributor_name:contributor.trim(),contribution_type:kind,description:description.trim(),amount:amount?Number(amount):null,currency,contribution_date:date,evidence_url:evidence.trim()||null,created_by:session.userId});if(error)throw error;},onSuccess:async()=>{toast.success("Contribution recorded for verification.");setContributor("");setDescription("");setAmount("");setEvidence("");await qc.invalidateQueries({queryKey:["founder-contributions"]});},onError:(e:Error)=>toast.error(e.message)});
  const verify = useMutation({mutationFn:async({id,status}:{id:string;status:"verified"|"rejected"})=>{if(!session?.userId)throw new Error("Sign in again.");const {error}=await db.from("founder_contributions").update({verification_status:status,verified_by:session.userId,verified_at:new Date().toISOString()}).eq("id",id);if(error)throw error;},onSuccess:async()=>{toast.success("Verification updated.");await qc.invalidateQueries({queryKey:["founder-contributions"]});},onError:(e:Error)=>toast.error(e.message)});
  if(!canView)return <AppShell><PageHeader title="Founder Centre"/><p className="rounded-lg border p-4 text-sm">Your role does not have Founder Centre access.</p></AppShell>;
  const rows=records.data??[];
  const totals:Record<string,number>={};
  rows.filter((r:any)=>r.verification_status==="verified"&&r.amount!=null).forEach((r:any)=>{totals[r.currency]=(totals[r.currency]??0)+Number(r.amount);});
  return <AppShell>
    <PageHeader title="Founder & Co-founder Centre" description="Record contributions, attach evidence and verify each entry. This register does not create or alter legal shareholding."/>
    <div className="mb-5 grid gap-3 sm:grid-cols-3"><div className="rounded-xl border bg-card p-4"><p className="text-xs text-muted-foreground">Records</p><p className="text-2xl font-semibold">{rows.length}</p></div><div className="rounded-xl border bg-card p-4"><p className="text-xs text-muted-foreground">Pending verification</p><p className="text-2xl font-semibold">{rows.filter((r:any)=>r.verification_status==="pending").length}</p></div><div className="rounded-xl border bg-card p-4"><p className="text-xs text-muted-foreground">Verified entries</p><p className="text-2xl font-semibold">{rows.filter((r:any)=>r.verification_status==="verified").length}</p></div>{Object.entries(totals).map(([code,value])=><div key={code} className="rounded-xl border bg-card p-4"><p className="text-xs text-muted-foreground">Verified value · {code}</p><p className="text-2xl font-semibold">{Number(value).toLocaleString()}</p></div>)}</div>
    {canCreate?<form className="mb-5 grid gap-3 rounded-xl border bg-card p-4 md:grid-cols-2" onSubmit={e=>{e.preventDefault();create.mutate();}}><h2 className="font-semibold md:col-span-2">Record contribution</h2><Input required value={contributor} onChange={e=>setContributor(e.target.value)} placeholder="Contributor name"/><select className="h-10 rounded-md border bg-background px-3 text-sm" value={kind} onChange={e=>setKind(e.target.value)}>{["cash","asset","service","time","expense","other"].map(v=><option key={v} value={v}>{v}</option>)}</select><Input required value={description} onChange={e=>setDescription(e.target.value)} placeholder="Contribution description"/><div className="flex gap-2"><Input type="number" min="0" step="0.01" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="Amount (optional)"/><select className="h-10 rounded-md border bg-background px-3 text-sm" value={currency} onChange={e=>setCurrency(e.target.value)}>{["UGX","USD","EUR","GBP"].map(v=><option key={v}>{v}</option>)}</select></div><Input type="date" value={date} onChange={e=>setDate(e.target.value)}/><Input value={evidence} onChange={e=>setEvidence(e.target.value)} placeholder="Evidence URL (optional)"/><Button type="submit" disabled={create.isPending||!contributor.trim()||!description.trim()} className="md:col-span-2">{create.isPending?"Saving…":"Record contribution"}</Button></form>:null}
    <section className="overflow-x-auto rounded-xl border bg-card"><div className="border-b p-4 font-semibold">Contribution register</div>{records.isLoading?<p className="p-5 text-sm">Loading…</p>:records.isError?<p className="p-5 text-sm text-destructive">Could not load contributions.</p>:rows.length?<table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-muted/50 text-xs"><tr>{["Reference","Contributor","Type / description","Date","Amount","Evidence","Verification","Action"].map(v=><th key={v} className="px-3 py-3">{v}</th>)}</tr></thead><tbody>{rows.map((r:any)=><tr key={r.id} className="border-t"><td className="px-3 py-3 font-mono text-xs">{r.contribution_ref}</td><td className="px-3 py-3">{r.contributor_name}</td><td className="px-3 py-3"><span className="capitalize">{r.contribution_type}</span><span className="block max-w-56 text-xs text-muted-foreground">{r.description}</span></td><td className="px-3 py-3">{r.contribution_date}</td><td className="px-3 py-3">{r.amount==null?"—":r.currency+" "+Number(r.amount).toLocaleString()}</td><td className="px-3 py-3">{r.evidence_url?<a className="text-primary underline" href={r.evidence_url} target="_blank" rel="noreferrer">Open</a>:"—"}</td><td className="px-3 py-3 capitalize">{r.verification_status}</td><td className="px-3 py-3">{r.verification_status==="pending"&&canApprove?<div className="flex gap-2"><Button size="sm" onClick={()=>verify.mutate({id:r.id,status:"verified"})}>Verify</Button><Button size="sm" variant="outline" onClick={()=>verify.mutate({id:r.id,status:"rejected"})}>Reject</Button></div>:"—"}</td></tr>)}</tbody></table>:<p className="p-6 text-sm text-muted-foreground">No contributions recorded.</p>}</section>
  </AppShell>;
}
