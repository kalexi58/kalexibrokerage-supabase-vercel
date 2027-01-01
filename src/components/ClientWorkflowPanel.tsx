import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";
import { allows } from "@/lib/rbac";

type ClientWorkflowRecord = {
  id: string;
  client_ref: string;
  full_name: string;
  registered_by: string | null;
  assigned_officer_id: string | null;
  status: string;
  kyc_status: string;
  closed_at: string | null;
};

type WorkflowTask = {
  id: string;
  title: string;
  detail: string | null;
  due_date: string | null;
  status: string;
  assigned_to: string | null;
  created_at: string;
};

function tomorrowDate() {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60_000).toISOString().slice(0, 10);
}

export function ClientWorkflowPanel({ client }: { client: ClientWorkflowRecord }) {
  const { data: session } = useSession();
  const access = session?.access;
  const queryClient = useQueryClient();
  const [ownerId, setOwnerId] = useState(client.assigned_officer_id ?? client.registered_by ?? "");
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDetail, setTaskDetail] = useState("");
  const [taskDue, setTaskDue] = useState(tomorrowDate());
  const [taskAssignee, setTaskAssignee] = useState(client.assigned_officer_id ?? client.registered_by ?? "");
  const [channel, setChannel] = useState("call");
  const [noteSubject, setNoteSubject] = useState("");
  const [noteBody, setNoteBody] = useState("");

  const officers = useQuery({
    queryKey: ["client-workflow-officers"],
    enabled: Boolean(access && (allows(access, "clients.edit") || allows(access, "tasks.create"))),
    queryFn: async () => {
      const { data, error } = await supabase.from("profiles")
        .select("id, full_name, job_title, department")
        .eq("status", "active")
        .order("full_name");
      if (error) throw error;
      return data ?? [];
    },
  });

  const tasks = useQuery({
    queryKey: ["client-workflow-tasks", client.id],
    enabled: Boolean(access && allows(access, "tasks.view")),
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("tasks")
        .select("id, title, detail, due_date, status, assigned_to, created_at")
        .eq("client_id", client.id)
        .is("archived_at", null)
        .order("due_date", { ascending: true, nullsFirst: false })
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as WorkflowTask[];
    },
  });

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["client-workflow-tasks", client.id] }),
      queryClient.invalidateQueries({ queryKey: ["client-tasks", client.id] }),
      queryClient.invalidateQueries({ queryKey: ["client", client.id] }),
      queryClient.invalidateQueries({ queryKey: ["clients"] }),
    ]);
  };

  const assignOwner = useMutation({
    mutationFn: async () => {
      const { error } = await (supabase as any).from("clients")
        .update({ assigned_officer_id: ownerId || null, updated_at: new Date().toISOString() })
        .eq("id", client.id);
      if (error) throw error;
    },
    onSuccess: async () => { toast.success("Responsible officer updated."); await refresh(); },
    onError: (error: Error) => toast.error(error.message),
  });

  const createTask = useMutation({
    mutationFn: async () => {
      if (!taskTitle.trim()) throw new Error("Enter a follow-up action.");
      if (!session?.userId) throw new Error("Your session has expired. Sign in again.");
      const { error } = await (supabase as any).from("tasks").insert({
        title: taskTitle.trim(),
        detail: taskDetail.trim() || null,
        client_id: client.id,
        assigned_to: taskAssignee || ownerId || null,
        due_date: taskDue || null,
        status: "open",
        created_by: session.userId,
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      setTaskTitle(""); setTaskDetail(""); setTaskDue(tomorrowDate());
      toast.success("Client follow-up task created."); await refresh();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const completeTask = useMutation({
    mutationFn: async (taskId: string) => {
      const { error } = await (supabase as any).from("tasks")
        .update({ status: "completed", updated_at: new Date().toISOString() })
        .eq("id", taskId);
      if (error) throw error;
    },
    onSuccess: async () => { toast.success("Task marked complete."); await refresh(); },
    onError: (error: Error) => toast.error(error.message),
  });

  const logInteraction = useMutation({
    mutationFn: async () => {
      if (!noteBody.trim()) throw new Error("Enter what happened during the interaction.");
      if (!session?.userId) throw new Error("Your session has expired. Sign in again.");
      const { error } = await (supabase as any).from("communications").insert({
        client_id: client.id,
        channel,
        subject: noteSubject.trim() || null,
        body: noteBody.trim(),
        occurred_at: new Date().toISOString(),
        status: "logged",
        created_by: session.userId,
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      setNoteSubject(""); setNoteBody("");
      toast.success("Client interaction added to the record.");
      await queryClient.invalidateQueries({ queryKey: ["client-communications", client.id] });
      await queryClient.invalidateQueries({ queryKey: ["client-audit", client.id] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const closeClient = useMutation({
    mutationFn: async (notes: string) => {
      const { error } = await (supabase as any).rpc("close_client_record", {
        p_client_id: client.id,
        p_closure_notes: notes,
      });
      if (error) throw error;
    },
    onSuccess: async () => { toast.success("Client file formally closed."); await refresh(); },
    onError: (error: Error) => toast.error(error.message),
  });

  const openTasks = (tasks.data ?? []).filter((task) => !["completed", "closed", "cancelled"].includes(task.status.toLowerCase()));
  const overdueTasks = openTasks.filter((task) => task.due_date && task.due_date < new Date().toISOString().slice(0, 10));
  const isClosed = Boolean(client.closed_at) || client.status.toLowerCase() === "closed";

  return (
    <Card className="mb-5 overflow-hidden border-primary/20 shadow-[var(--shadow-panel)]">
      <CardContent className="space-y-5 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold">Client operations</h2>
            <p className="mt-1 text-sm text-muted-foreground">Manage ownership, follow-ups and the full client relationship from this record.</p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            {allows(access, "tasks.view") ? <><span className="rounded-full border px-3 py-1.5">{openTasks.length} open follow-ups</span><span className={`rounded-full border px-3 py-1.5 ${overdueTasks.length ? "border-destructive/40 text-destructive" : ""}`}>{overdueTasks.length} overdue</span></> : null}
            {isClosed ? <span className="rounded-full border border-emerald-500/40 px-3 py-1.5 text-emerald-700">Closed</span> : <span className="rounded-full border px-3 py-1.5">Active client</span>}
          </div>
        </div>

        {allows(access, "clients.edit") ? (
          <div className="grid gap-3 rounded-xl border bg-muted/20 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
            <div className="space-y-2">
              <Label htmlFor={`client-owner-${client.id}`}>Responsible officer</Label>
              <select id={`client-owner-${client.id}`} className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={ownerId} onChange={(event) => { setOwnerId(event.target.value); setTaskAssignee(event.target.value); }} disabled={officers.isLoading || isClosed}>
                <option value="">No officer assigned</option>
                {(officers.data ?? []).map((officer) => <option key={officer.id} value={officer.id}>{officer.full_name}{officer.job_title ? ` · ${officer.job_title}` : ""}</option>)}
              </select>
              <p className="text-xs text-muted-foreground">This officer owns the next client actions and receives automatically generated work.</p>
            </div>
            <Button type="button" disabled={assignOwner.isPending || isClosed || ownerId === (client.assigned_officer_id ?? "")} onClick={() => assignOwner.mutate()}>
              {assignOwner.isPending ? "Saving…" : "Save officer"}
            </Button>
          </div>
        ) : null}

        {allows(access, "tasks.create") && !isClosed ? (
          <form className="space-y-3 rounded-xl border p-4" onSubmit={(event) => { event.preventDefault(); createTask.mutate(); }}>
            <div>
              <h3 className="font-semibold">Schedule a follow-up</h3>
              <p className="mt-1 text-xs text-muted-foreground">Every conversation should end with a clear owner and next action. Humans are surprisingly bad at remembering those.</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="workflow-task-title">Action required</Label><Input id="workflow-task-title" value={taskTitle} onChange={(event) => setTaskTitle(event.target.value)} placeholder="Call client, arrange inspection, send proposal…" required maxLength={160}/></div>
              <div className="space-y-1.5"><Label htmlFor="workflow-task-assignee">Assign to</Label><select id="workflow-task-assignee" className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={taskAssignee} onChange={(event) => setTaskAssignee(event.target.value)}><option value="">Use responsible officer</option>{(officers.data ?? []).map((officer) => <option key={officer.id} value={officer.id}>{officer.full_name}</option>)}</select></div>
              <div className="space-y-1.5"><Label htmlFor="workflow-task-due">Due date</Label><Input id="workflow-task-due" type="date" value={taskDue} onChange={(event) => setTaskDue(event.target.value)} required/></div>
              <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="workflow-task-detail">Instructions / expected outcome</Label><Textarea id="workflow-task-detail" value={taskDetail} onChange={(event) => setTaskDetail(event.target.value)} rows={2} maxLength={2000} placeholder="What must be done and what should be recorded?"/></div>
            </div>
            <Button type="submit" disabled={createTask.isPending}>{createTask.isPending ? "Creating…" : "Create follow-up"}</Button>
          </form>
        ) : null}

        {allows(access, "tasks.view") ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">Follow-up work</h3><span className="text-xs text-muted-foreground">{tasks.data?.length ?? 0} recorded tasks</span></div>
            {tasks.isLoading ? <p className="text-sm text-muted-foreground">Loading follow-up work…</p> : tasks.isError ? <p className="text-sm text-destructive">Follow-up work could not be loaded.</p> : !(tasks.data?.length) ? <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">No follow-up tasks have been recorded for this client.</p> : (
              <div className="space-y-2">
                {(tasks.data ?? []).map((task) => {
                  const officer = officers.data?.find((person) => person.id === task.assigned_to);
                  const done = ["completed", "closed", "cancelled"].includes(task.status.toLowerCase());
                  const overdue = !done && task.due_date && task.due_date < new Date().toISOString().slice(0, 10);
                  return <div key={task.id} className="flex flex-wrap items-start justify-between gap-3 rounded-lg border p-3">
                    <div className="min-w-0 flex-1"><p className="break-words text-sm font-medium">{task.title}</p>{task.detail ? <p className="mt-1 whitespace-pre-wrap break-words text-xs text-muted-foreground">{task.detail}</p> : null}<p className="mt-2 text-xs text-muted-foreground">Assigned: {officer?.full_name ?? "Unassigned"} · Due: {task.due_date ? new Date(task.due_date + "T00:00:00").toLocaleDateString() : "No date"}</p></div>
                    <div className="flex items-center gap-2"><span className={`rounded-full border px-2 py-1 text-[10px] font-semibold uppercase ${overdue ? "border-destructive/40 text-destructive" : done ? "border-emerald-500/40 text-emerald-700" : ""}`}>{overdue ? "Overdue" : task.status.replaceAll("_", " ")}</span>{!done && allows(access, "tasks.edit") ? <Button type="button" size="sm" variant="outline" disabled={completeTask.isPending} onClick={() => completeTask.mutate(task.id)}>Complete</Button> : null}</div>
                  </div>;
                })}
              </div>
            )}
          </div>
        ) : null}

        {allows(access, "clients.create") && !isClosed ? (
          <form className="space-y-3 rounded-xl border p-4" onSubmit={(event) => { event.preventDefault(); logInteraction.mutate(); }}>
            <div><h3 className="font-semibold">Record a client interaction</h3><p className="mt-1 text-xs text-muted-foreground">Calls, meetings, emails and messages belong in the permanent client history.</p></div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5"><Label htmlFor="workflow-channel">Channel</Label><select id="workflow-channel" className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={channel} onChange={(event) => setChannel(event.target.value)}><option value="call">Phone call</option><option value="whatsapp">WhatsApp</option><option value="email">Email</option><option value="meeting">Meeting</option><option value="note">Internal note</option></select></div>
              <div className="space-y-1.5"><Label htmlFor="workflow-subject">Subject</Label><Input id="workflow-subject" value={noteSubject} onChange={(event) => setNoteSubject(event.target.value)} maxLength={160} placeholder="Discussion summary"/></div>
              <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="workflow-body">What happened / agreed next</Label><Textarea id="workflow-body" value={noteBody} onChange={(event) => setNoteBody(event.target.value)} rows={3} required maxLength={5000}/></div>
            </div>
            <Button type="submit" variant="outline" disabled={logInteraction.isPending}>{logInteraction.isPending ? "Saving…" : "Save interaction"}</Button>
          </form>
        ) : null}

        {allows(access, "clients.edit") && !isClosed ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
            <div><p className="text-sm font-semibold">Close this client file</p><p className="mt-1 max-w-2xl text-xs text-muted-foreground">Closure is blocked until KYC, tasks, requirements, deals, verification, risk cases and any invoices are settled.</p></div>
            <Button type="button" variant="outline" disabled={closeClient.isPending} onClick={() => { if (!window.confirm("Close this client file? Kalexi will check all outstanding work first.")) return; const notes = window.prompt("Closure summary (optional):"); if (notes === null) return; closeClient.mutate(notes); }}>{closeClient.isPending ? "Checking…" : "Close client file"}</Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
