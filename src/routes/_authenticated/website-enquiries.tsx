import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search, Phone, Mail, MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageHeader } from "@/components/AppShell";
import { NoAccess } from "@/components/records";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";
import { allows } from "@/lib/rbac";

export const Route = createFileRoute("/_authenticated/website-enquiries")({ component: WebsiteEnquiries });

const STATUSES = ["new", "contacted", "in_progress", "closed", "spam"] as const;

function WebsiteEnquiries() {
  const { data: session } = useSession();
  const queryClient = useQueryClient();
  const canView = allows(session?.access, "website_enquiries.view");
  const canEdit = allows(session?.access, "website_enquiries.edit");
  const canConvert = canEdit && allows(session?.access, "clients.create");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [service, setService] = useState("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notes, setNotes] = useState("");

  const enquiries = useQuery({
    queryKey: ["website-enquiries"],
    enabled: canView,
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("website_enquiries")
        .select("*, properties(id,property_ref,name)")
        .order("received_at", { ascending: false }).limit(500);
      if (error) throw error;
      return data ?? [];
    },
  });
  const staff = useQuery({
    queryKey: ["website-enquiry-staff"],
    enabled: canView,
    queryFn: async () => {
      const { data, error } = await supabase.from("profiles")
        .select("id,full_name,department").eq("status", "active").order("full_name");
      if (error) throw error;
      return data ?? [];
    },
  });

  const integrationAction = useMutation({
    mutationFn: async (action: "test_connection" | "sync_all") => {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error("Your session has expired. Sign in again.");
      const response = await fetch("/api/website-properties", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || `Request failed (${response.status}).`);
      return { action, payload };
    },
    onSuccess: async ({ action, payload }) => {
      if (action === "test_connection") toast.success("Public property feed is connected to the live database.");
      else toast.success(`Bulk sync completed: ${payload.total ?? 0} properties processed.`);
      await queryClient.invalidateQueries({ queryKey: ["website-enquiries"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const filtered = useMemo(() => (enquiries.data ?? []).filter((item: any) => {
    const q = search.toLowerCase();
    const match = !q || [item.reference,item.name,item.email,item.phone,item.message,item.property_ref]
      .filter(Boolean).some((v: string) => String(v).toLowerCase().includes(q));
    return match && (status === "all" || item.status === status) &&
      (service === "all" || item.service === service);
  }), [enquiries.data, search, status, service]);
  const selected = filtered.find((item: any) => item.id === selectedId) ??
    (enquiries.data ?? []).find((item: any) => item.id === selectedId);

  const convertToClient = useMutation({
    mutationFn: async (enquiryId: string) => {
      const { data, error } = await (supabase as any).rpc("convert_website_enquiry_to_client", { p_enquiry_id: enquiryId });
      if (error) throw error;
      if (!data) throw new Error("The client record was not returned.");
      return data as string;
    },
    onSuccess: async (clientId) => {
      toast.success("Enquiry linked to the Client Register. Its initial requirement has been created where a new client was registered.");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["website-enquiries"] }),
        queryClient.invalidateQueries({ queryKey: ["clients"] }),
        queryClient.invalidateQueries({ queryKey: ["client", clientId] }),
      ]);
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const update = useMutation({
    mutationFn: async (patch: Record<string, unknown>) => {
      if (!selectedId) throw new Error("Select an enquiry first.");
      const { error } = await (supabase as any).from("website_enquiries")
        .update({ ...patch, updated_at: new Date().toISOString() }).eq("id", selectedId);
      if (error) throw error;
    },
    onSuccess: async () => {
      toast.success("Enquiry updated.");
      await queryClient.invalidateQueries({ queryKey: ["website-enquiries"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  if (!canView) return <AppShell><NoAccess module="Website enquiries" /></AppShell>;

  return <AppShell>
    <PageHeader title="Website Enquiries" description="Review, assign and follow up enquiries received from kalexibrokerage.com." />
    {canEdit ? <div className="flex flex-wrap gap-2">
      <Button variant="outline" disabled={integrationAction.isPending} onClick={()=>integrationAction.mutate("test_connection")}>Test public property feed</Button>
      <Button disabled={integrationAction.isPending} onClick={()=>integrationAction.mutate("sync_all")}>{integrationAction.isPending ? "Working…" : "Sync all verified properties"}</Button>
    </div> : null}
    <div className="grid gap-5 xl:grid-cols-[minmax(320px,0.9fr)_minmax(0,1.1fr)]">
      <section className="space-y-3">
        <div className="grid gap-2 sm:grid-cols-3">
          <div className="relative sm:col-span-3"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input className="pl-9" placeholder="Search reference, name, phone or message" value={search} onChange={e=>setSearch(e.target.value)} />
          </div>
          <Select value={status} onValueChange={setStatus}><SelectTrigger><SelectValue placeholder="Status" /></SelectTrigger><SelectContent><SelectItem value="all">All statuses</SelectItem>{STATUSES.map(s=><SelectItem key={s} value={s}>{s.replace("_"," ")}</SelectItem>)}</SelectContent></Select>
          <Select value={service} onValueChange={setService}><SelectTrigger><SelectValue placeholder="Service" /></SelectTrigger><SelectContent><SelectItem value="all">All services</SelectItem>{["petroleum","real-estate","property-watch","due-diligence","coordination","investment","insurance","other"].map(s=><SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent></Select>
          <div className="flex items-center text-xs text-muted-foreground">{filtered.filter((x:any)=>x.status==="new").length} new / unread</div>
        </div>
        {enquiries.isLoading ? <p className="text-sm text-muted-foreground">Loading enquiries…</p> : null}
        {enquiries.isError ? <p className="text-sm text-destructive">{(enquiries.error as Error).message}</p> : null}
        <div className="space-y-2">
          {filtered.map((item:any)=><button key={item.id} type="button" onClick={()=>{setSelectedId(item.id);setNotes(item.notes??"");}} className={`w-full rounded-lg border p-3 text-left transition hover:bg-muted/40 ${selectedId===item.id?"border-primary bg-muted/30":""}`}>
            <div className="flex justify-between gap-2"><span className="font-medium">{item.name}</span><span className={`text-xs font-semibold uppercase ${item.status==="new"?"text-primary":"text-muted-foreground"}`}>{item.status}</span></div>
            <p className="mt-1 text-xs text-muted-foreground">{item.reference || "Legacy enquiry"} · {item.service || item.interest || "General enquiry"}</p>
            <p className="mt-1 line-clamp-2 text-sm">{item.message}</p>
            <p className="mt-1 text-xs text-muted-foreground">{new Date(item.received_at || item.created_at).toLocaleString()}</p>
          </button>)}
          {!filtered.length && !enquiries.isLoading ? <p className="rounded-lg border border-dashed p-5 text-sm text-muted-foreground">No enquiries match these filters.</p> : null}
        </div>
      </section>
      <section>
        {selected ? <Card><CardContent className="space-y-4 p-5">
          <div><p className="text-xs uppercase tracking-wide text-muted-foreground">{selected.reference || "Legacy enquiry"}</p><h2 className="text-xl font-semibold">{selected.name}</h2><p className="text-sm text-muted-foreground">{selected.inquiry_type || selected.interest || "Website enquiry"} · {selected.form || "Website form"}</p></div>
          <div className="flex flex-wrap gap-2">
            {selected.phone ? <><a className="inline-flex items-center gap-1 text-sm text-primary hover:underline" href={`tel:${selected.phone}`}><Phone className="h-4 w-4" />Call</a><a className="inline-flex items-center gap-1 text-sm text-primary hover:underline" target="_blank" rel="noreferrer" href={`https://wa.me/${String(selected.phone).replace(/\D/g,"").replace(/^0/,"256")}`}><MessageCircle className="h-4 w-4" />WhatsApp</a></> : null}
            {selected.email ? <a className="inline-flex items-center gap-1 text-sm text-primary hover:underline" href={`mailto:${selected.email}`}><Mail className="h-4 w-4" />Email</a> : null}
          </div>
          <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/20 p-3">
            {selected.client_id ? (
              <Button asChild size="sm"><Link to="/clients/$clientId" params={{ clientId: selected.client_id }}>Open linked client record</Link></Button>
            ) : canConvert ? (
              <Button size="sm" disabled={convertToClient.isPending || !selected.phone} onClick={() => convertToClient.mutate(selected.id)}>
                {convertToClient.isPending ? "Creating client record…" : "Convert to client record"}
              </Button>
            ) : null}
            <span className="text-xs text-muted-foreground">
              {selected.client_id ? "This enquiry is now connected to the Client Register." : !selected.phone ? "A valid phone number is required before conversion." : canConvert ? "Creates or links a client record and carries the enquiry into the client workflow." : "You need client creation permission to convert this enquiry."}
            </span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 text-sm">
            <div><Label>Email</Label><p>{selected.email || "Not supplied"}</p></div><div><Label>Phone</Label><p>{selected.phone || "Not supplied"}</p></div>
            <div><Label>Service</Label><p>{selected.service || "Not specified"}</p></div><div><Label>Source</Label><p>{selected.source || "Legacy website"}</p></div>
            <div><Label>Property</Label><p>{selected.properties?.property_ref || selected.property_ref || "Not linked"}</p></div><div><Label>Source page</Label><p className="break-all">{selected.source_page || "Not supplied"}</p></div>
            <div><Label>Received in System</Label><p>{new Date(selected.received_at || selected.created_at).toLocaleString()}</p></div><div><Label>Website submitted at</Label><p>{selected.website_created_at || "Not supplied"}</p></div><div><Label>Website time zone</Label><p>{selected.timezone || "Not supplied"}</p></div><div><Label>Event</Label><p>{selected.event || "inquiry.created"}</p></div>
          </div>
          <div><Label>Message</Label><p className="mt-1 whitespace-pre-wrap rounded-md bg-muted/40 p-3 text-sm">{selected.message}</p></div>
          <div><Label>Additional details</Label><pre className="mt-1 max-h-48 overflow-auto rounded-md bg-muted/40 p-3 text-xs whitespace-pre-wrap">{JSON.stringify(selected.details ?? {}, null, 2)}</pre></div>
          {canEdit ? <div className="grid gap-3 sm:grid-cols-2">
            <div><Label>Status</Label><Select value={selected.status} onValueChange={value=>update.mutate({status:value})}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{STATUSES.map(s=><SelectItem key={s} value={s}>{s.replace("_"," ")}</SelectItem>)}</SelectContent></Select></div>
            <div><Label>Assign to</Label><Select value={selected.assigned_to || "unassigned"} onValueChange={value=>update.mutate({assigned_to:value==="unassigned"?null:value})}><SelectTrigger><SelectValue placeholder="Unassigned" /></SelectTrigger><SelectContent><SelectItem value="unassigned">Unassigned</SelectItem>{(staff.data??[]).map((person:any)=><SelectItem key={person.id} value={person.id}>{person.full_name}{person.department? ` · ${person.department}`:""}</SelectItem>)}</SelectContent></Select></div>
            <div className="sm:col-span-2"><Label>Internal follow-up notes</Label><Textarea rows={4} value={notes} onChange={e=>setNotes(e.target.value)} maxLength={5000} /></div>
            <div className="sm:col-span-2"><Button disabled={update.isPending} onClick={()=>update.mutate({notes})}>Save notes</Button></div>
          </div> : null}
        </CardContent></Card> : <div className="rounded-lg border border-dashed p-10 text-center text-sm text-muted-foreground">Select an enquiry to view its details and follow-up actions.</div>}
      </section>
    </div>
  </AppShell>;
}
