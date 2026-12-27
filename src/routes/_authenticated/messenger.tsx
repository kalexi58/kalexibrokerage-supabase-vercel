import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, FileText, Hash, Image as ImageIcon, MessageCircle, Mic, Paperclip, Play, Plus, Send, ShieldCheck, Trash2, Users, Video, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { AppShell, PageHeader } from "@/components/AppShell";
import { useSession } from "@/hooks/useSession";
import { allows } from "@/lib/rbac";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const db = supabase as any;
type Channel = { id: string; name: string; slug: string; channel_type: "company" | "department" | "direct"; department: string | null; description: string | null };
type Message = { id: string; channel_id: string; sender_id: string; content: string; message_type: "text" | "file" | "voice"; client_id: string | null; attachment_path: string | null; attachment_name: string | null; attachment_mime: string | null; attachment_url?: string | null; created_at: string; expires_at: string };
type Client = { id: string; client_ref: string; full_name: string };
type Staff = { id: string; full_name: string; department: string | null; photo_url: string | null };

export const Route = createFileRoute("/_authenticated/messenger")({
  head: () => ({ meta: [{ title: "Staff Messenger — Kalexi System" }, { name: "robots", content: "noindex" }] }),
  component: StaffMessengerPage,
});

function StaffMessengerPage() {
  const { data: session } = useSession();
  const qc = useQueryClient();
  const [channelId, setChannelId] = useState("");
  const [message, setMessage] = useState("");
  const [clientId, setClientId] = useState("");
  const [attachment, setAttachment] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [search, setSearch] = useState("");
  const [selectedStaffId, setSelectedStaffId] = useState("");
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const canView = allows(session?.access, "messenger.view");
  const canSend = allows(session?.access, "messenger.create");

  const channelsQuery = useQuery({
    queryKey: ["staff-messenger-channels", session?.userId],
    enabled: !!session && canView,
    queryFn: async () => {
      const { data, error } = await db.from("staff_channels").select("id,name,slug,channel_type,department,description").order("channel_type").order("name");
      if (error) throw error;
      return (data ?? []) as Channel[];
    },
  });
  const channels = channelsQuery.data ?? [];
  const activeChannel = channels.find(c => c.id === channelId) ?? channels[0];

  useEffect(() => {
    if (!channelId && channels.length) setChannelId(channels[0].id);
    if (channelId && !channels.some(c => c.id === channelId) && channels.length) setChannelId(channels[0].id);
  }, [channels, channelId]);

  const messagesQuery = useQuery({
    queryKey: ["staff-messenger-messages", channelId],
    enabled: !!channelId && canView,
    queryFn: async () => {
      const { data, error } = await db.from("staff_messages").select("id,channel_id,sender_id,content,message_type,client_id,attachment_path,attachment_name,attachment_mime,created_at,expires_at").eq("channel_id", channelId).gt("expires_at", new Date().toISOString()).order("created_at", { ascending: true }).limit(300);
      if (error) throw error;
      const rows = (data ?? []) as Message[];
      return Promise.all(rows.map(async item => {
        if (!item.attachment_path) return item;
        const { data: signed } = await supabase.storage.from("kalexi-messenger").createSignedUrl(item.attachment_path, 3600);
        return { ...item, attachment_url: signed?.signedUrl ?? null };
      }));
    },
    refetchInterval: 60_000,
  });
  const staffQuery = useQuery({
    queryKey: ["staff-messenger-staff"],
    enabled: !!session && canView,
    queryFn: async () => {
      const { data, error } = await db.from("profiles").select("id,full_name,department,photo_url").eq("status", "active");
      if (error) throw error;
      return (data ?? []) as Staff[];
    },
  });
  const clientsQuery = useQuery({
    queryKey: ["staff-messenger-clients"],
    enabled: !!session && canView,
    queryFn: async () => {
      const { data, error } = await db.from("clients").select("id,client_ref,full_name").is("archived_at", null).order("full_name").limit(500);
      if (error) throw error;
      return (data ?? []) as Client[];
    },
  });
  const directMembersQuery = useQuery({
    queryKey: ["staff-messenger-direct-members", channels.map(channel => channel.id).join(",")],
    enabled: !!session && canView && channels.some(channel => channel.channel_type === "direct"),
    queryFn: async () => {
      const directIds = channels.filter(channel => channel.channel_type === "direct").map(channel => channel.id);
      if (!directIds.length) return [] as { channel_id: string; user_id: string }[];
      const { data, error } = await db.from("staff_channel_members").select("channel_id,user_id").in("channel_id", directIds);
      if (error) throw error;
      return (data ?? []) as { channel_id: string; user_id: string }[];
    },
  });

  useEffect(() => {
    if (!channelId) return;
    const subscription = supabase.channel(`staff-messages-${channelId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "staff_messages", filter: `channel_id=eq.${channelId}` }, () => {
        void qc.invalidateQueries({ queryKey: ["staff-messenger-messages", channelId] });
      }).subscribe();
    return () => { void supabase.removeChannel(subscription); };
  }, [channelId, qc]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messagesQuery.data?.length]);

  useEffect(() => () => {
    recorderRef.current?.stop();
    streamRef.current?.getTracks().forEach(track => track.stop());
  }, []);

  const staff = staffQuery.data ?? [];
  const clients = clientsQuery.data ?? [];
  const staffById = new Map(staff.map(person => [person.id, person]));
  const clientById = new Map(clients.map(client => [client.id, client]));
  const directMembers = directMembersQuery.data ?? [];
  const directContactFor = (id: string) => directMembers.find(member => member.channel_id === id && member.user_id !== session?.userId)?.user_id;
  const visibleChannels = useMemo(() => channels.filter(channel => {
    const directName = channel.channel_type === "direct" ? staffById.get(directContactFor(channel.id) ?? "")?.full_name ?? "Direct message" : "";
    return `${channel.name} ${channel.department ?? ""} ${directName}`.toLowerCase().includes(search.toLowerCase());
  }), [channels, search, staffQuery.data, directMembersQuery.data, session?.userId]);

  if (!session || !canView) {
    return <AppShell><PageHeader title="Staff Messenger" /><div className="rounded-xl border bg-card p-8 text-sm text-muted-foreground">You do not have permission to access internal staff messaging.</div></AppShell>;
  }

  async function startDirectMessage() {
    if (!selectedStaffId || !canSend) return;
    try {
      const { data, error } = await db.rpc("create_staff_direct_channel", { p_other_user_id: selectedStaffId });
      if (error) throw error;
      if (!data) throw new Error("A direct conversation could not be opened.");
      await qc.invalidateQueries({ queryKey: ["staff-messenger-channels", session?.userId] });
      await qc.invalidateQueries({ queryKey: ["staff-messenger-direct-members"] });
      setChannelId(data as string);
      setSelectedStaffId("");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not start this conversation.");
    }
  }

  async function startVoiceNote() {
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        throw new Error("Voice recording is not supported by this browser.");
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const supportedMime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"].find(type => MediaRecorder.isTypeSupported(type));
      const recorder = supportedMime ? new MediaRecorder(stream, { mimeType: supportedMime }) : new MediaRecorder(stream);
      recorderRef.current = recorder;
      recorder.ondataavailable = event => { if (event.data.size) chunksRef.current.push(event.data); };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        const extension = blob.type.includes("mp4") ? "m4a" : blob.type.includes("ogg") ? "ogg" : "webm";
        const voice = new File([blob], `voice-note-${Date.now()}.${extension}`, { type: blob.type });
        setAttachment(voice);
        setMessage(previous => previous || "Voice note");
        stream.getTracks().forEach(track => track.stop());
        streamRef.current = null;
        setRecording(false);
      };
      recorder.start();
      setRecording(true);
      setRecordingSeconds(0);
      const started = Date.now();
      const timer = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - started) / 1000);
        setRecordingSeconds(elapsed);
        if (!recorderRef.current || recorderRef.current.state === "inactive" || elapsed >= 120) window.clearInterval(timer);
      }, 500);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Microphone access was not available.");
    }
  }

  function stopVoiceNote() {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  }

  async function sendMessage() {
    if (!activeChannel || !session || !canSend || sending) return;
    if (!message.trim() && !attachment) {
      toast.error("Write a message or attach a file first.");
      return;
    }
    if (attachment && attachment.size > 25 * 1024 * 1024) {
      toast.error("Attachments must be 25 MB or smaller.");
      return;
    }
    setSending(true);
    let uploadedPath: string | null = null;
    try {
      if (attachment) {
        const safeName = attachment.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        uploadedPath = `${activeChannel.id}/${session.userId}/${crypto.randomUUID()}-${safeName}`;
        const { error: uploadError } = await supabase.storage.from("kalexi-messenger").upload(uploadedPath, attachment, { contentType: attachment.type.split(";")[0] || "application/octet-stream", upsert: false });
        if (uploadError) throw uploadError;
      }
      const messageType = attachment?.type.startsWith("audio/") ? "voice" : attachment ? "file" : "text";
      const { error } = await db.from("staff_messages").insert({
        channel_id: activeChannel.id,
        sender_id: session.userId,
        content: message.trim() || (messageType === "voice" ? "Voice note" : ""),
        message_type: messageType,
        client_id: clientId || null,
        attachment_path: uploadedPath,
        attachment_name: attachment?.name ?? null,
        attachment_mime: attachment?.type.split(";")[0] ?? null,
        attachment_size: attachment?.size ?? null,
        expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      });
      if (error) throw error;
      setMessage("");
      setClientId("");
      setAttachment(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      await qc.invalidateQueries({ queryKey: ["staff-messenger-messages", activeChannel.id] });
    } catch (error) {
      if (uploadedPath) await supabase.storage.from("kalexi-messenger").remove([uploadedPath]);
      console.error("[messenger] Send failed.", error);
      toast.error(error instanceof Error ? error.message : "Your message could not be sent.");
    } finally {
      setSending(false);
    }
  }

  async function openAttachment(item: Message) {
    if (!item.attachment_path) return;
    const { data, error } = await supabase.storage.from("kalexi-messenger").createSignedUrl(item.attachment_path, 120);
    if (error || !data?.signedUrl) {
      toast.error(error?.message ?? "Attachment is no longer available.");
      return;
    }
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  }

  async function deleteOwnMessage(item: Message) {
    if (item.sender_id !== session.userId && !session.roles.includes("super_admin")) return;
    if (!window.confirm("Delete this message and its attachment?")) return;
    if (item.attachment_path) {
      const { error: fileError } = await supabase.storage.from("kalexi-messenger").remove([item.attachment_path]);
      if (fileError) {
        toast.error("The attachment could not be deleted. The message was not removed.");
        return;
      }
    }
    const { error } = await db.from("staff_messages").delete().eq("id", item.id);
    if (error) toast.error(error.message);
    else void qc.invalidateQueries({ queryKey: ["staff-messenger-messages", channelId] });
  }

  return (
    <AppShell>
      <PageHeader title="Staff Messenger" description="Secure internal communication across Kalexi teams, with client context and seven-day message retention." actions={<div className="flex items-center gap-2 rounded-full border bg-card px-3 py-2 text-xs text-muted-foreground"><ShieldCheck className="h-4 w-4 text-emerald-600"/> Staff-only workspace</div>} />
      <div className="grid min-h-[680px] gap-3 xl:grid-cols-[300px_minmax(0,1fr)]">
        <aside className="flex min-h-0 flex-col overflow-hidden rounded-xl border bg-card shadow-sm">
          <div className="border-b bg-card p-4"><div className="flex items-center justify-between gap-2"><div className="flex items-center gap-2 text-sm font-semibold"><MessageCircle className="h-4 w-4 text-primary"/> Chats</div><span className="rounded-full bg-primary/10 px-2 py-1 text-[10px] font-semibold text-primary">{channels.length}</span></div><Input className="mt-3" placeholder="Search conversations" value={search} onChange={e => setSearch(e.target.value)}/><div className="mt-3 flex gap-2"><select aria-label="Choose staff member to message" value={selectedStaffId} onChange={e => setSelectedStaffId(e.target.value)} className="h-9 min-w-0 flex-1 rounded-md border bg-background px-2 text-xs"><option value="">Start a direct chat…</option>{staff.filter(person => person.id !== session?.userId).map(person => <option key={person.id} value={person.id}>{person.full_name}{person.department ? ` · ${person.department}` : ""}</option>)}</select><Button size="icon" className="h-9 w-9 shrink-0" disabled={!selectedStaffId} onClick={() => void startDirectMessage()} aria-label="Start direct chat"><Plus className="h-4 w-4"/></Button></div></div>
          <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
            {channelsQuery.isLoading ? <p className="p-3 text-xs text-muted-foreground">Loading workspaces…</p> : null}
            {channelsQuery.isError ? <p className="p-3 text-xs text-destructive">Workspaces could not be loaded.</p> : null}
            {visibleChannels.map(channel => <button key={channel.id} type="button" onClick={() => setChannelId(channel.id)} className={`flex w-full items-start gap-3 rounded-lg p-3 text-left transition hover:bg-muted ${activeChannel?.id === channel.id ? "bg-primary/10 text-primary" : "text-foreground"}`}>
              <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">{channel.channel_type === "direct" ? <MessageCircle className="h-4 w-4"/> : <Hash className="h-4 w-4"/>}</span>
              <span className="min-w-0"><span className="block truncate text-sm font-medium">{channel.channel_type === "direct" ? staffById.get(directContactFor(channel.id) ?? "")?.full_name ?? "Direct message" : channel.name}</span><span className="mt-0.5 block truncate text-xs text-muted-foreground">{channel.channel_type === "company" ? "Company-wide" : channel.channel_type === "department" ? channel.department : "Private conversation"}</span></span>
            </button>)}
          </div>
          <div className="border-t p-3 text-[11px] text-muted-foreground">Private conversations and team channels. Messages currently follow a seven-day retention period.</div>
        </aside>

        <section className="flex min-h-[650px] min-w-0 flex-col overflow-hidden rounded-xl border bg-card shadow-sm">
          <header className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
            <div className="min-w-0"><h2 className="truncate font-semibold">{activeChannel?.channel_type === "direct" ? staffById.get(directContactFor(activeChannel.id) ?? "")?.full_name ?? "Direct message" : activeChannel?.name ?? "Choose a conversation"}</h2><p className="mt-1 text-xs text-muted-foreground">{activeChannel?.channel_type === "direct" ? "Private one-to-one conversation" : activeChannel?.description ?? "Internal Kalexi staff discussion"}</p></div>
            <div className="flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500"/> Live updates</div>
          </header>
          <div className="flex-1 space-y-4 overflow-y-auto bg-[radial-gradient(circle_at_20%_20%,rgba(13,148,136,0.035),transparent_30%),linear-gradient(180deg,#f5f8f8_0%,#f8fafc_100%)] p-4 sm:p-5">
            {messagesQuery.isLoading ? <p className="py-8 text-center text-sm text-muted-foreground">Loading messages…</p> : null}
            {messagesQuery.isError ? <p className="py-8 text-center text-sm text-destructive">Messages could not be loaded. Check your workspace access.</p> : null}
            {!messagesQuery.isLoading && !messagesQuery.isError && !(messagesQuery.data?.length) ? <div className="grid min-h-64 place-items-center text-center"><div><MessageCircle className="mx-auto h-9 w-9 text-muted-foreground/40"/><p className="mt-3 text-sm font-medium">No messages yet</p><p className="mt-1 text-xs text-muted-foreground">Start the conversation in this workspace.</p></div></div> : null}
            {(messagesQuery.data ?? []).map(item => {
              const person = staffById.get(item.sender_id);
              const client = item.client_id ? clientById.get(item.client_id) : null;
              const own = item.sender_id === session.userId;
              return <article key={item.id} className={`flex gap-3 ${own ? "flex-row-reverse" : ""}`}>
                <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary">{(person?.full_name ?? "S").split(/\s+/).map(x => x[0]).slice(0,2).join("").toUpperCase()}</div>
                <div className={`max-w-[min(86%,720px)] min-w-0 rounded-2xl border px-4 py-3 shadow-sm ${own ? "border-teal-700/10 bg-[#d9fdd3]" : "border-slate-200/80 bg-white"}`}>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="text-xs font-semibold">{own ? "You" : person?.full_name ?? "Staff member"}</span><span className="text-[10px] text-muted-foreground">{person?.department ?? ""} · {new Date(item.created_at).toLocaleString()}</span></div>
                  {item.content ? <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed">{item.content}</p> : null}
                  {client ? <div className="mt-2 inline-flex items-center gap-1 rounded-md bg-blue-50 px-2 py-1 text-[10px] font-medium text-blue-800"><Users className="h-3 w-3"/> Client context: {client.client_ref} · {client.full_name}</div> : null}
                  {item.attachment_path ? <div className="mt-3 overflow-hidden rounded-xl border bg-background/80">
                    {item.attachment_mime?.startsWith("image/") && item.attachment_url ? <a href={item.attachment_url} target="_blank" rel="noreferrer" className="block"><img src={item.attachment_url} alt={item.attachment_name ?? "Shared image"} loading="lazy" className="max-h-[420px] w-full object-contain"/></a>
                    : item.attachment_mime?.startsWith("video/") && item.attachment_url ? <div className="min-w-[220px]"><video src={item.attachment_url} controls playsInline preload="metadata" className="max-h-[420px] w-full bg-black"/> <p className="px-3 py-2 text-[11px] text-muted-foreground">{item.attachment_name ?? "Video"}</p></div>
                    : item.attachment_mime?.startsWith("audio/") && item.attachment_url ? <div className="flex min-w-[220px] items-center gap-2 p-3"><Play className="h-4 w-4 shrink-0"/><audio src={item.attachment_url} controls className="max-w-full"/></div>
                    : <button type="button" onClick={() => void openAttachment(item)} className="flex w-full items-center gap-2 px-3 py-3 text-left text-xs hover:bg-muted"><FileText className="h-4 w-4"/><span className="max-w-64 truncate">{item.attachment_name ?? "Open attachment"}</span></button>}
                  </div> : null}
                  <div className="mt-2 flex items-center justify-between gap-4 text-[10px] text-muted-foreground"><span>Expires {new Date(item.expires_at).toLocaleString()}</span>{(own || session.roles.includes("super_admin")) ? <button type="button" onClick={() => void deleteOwnMessage(item)} className="inline-flex items-center gap-1 hover:text-destructive"><Trash2 className="h-3 w-3"/>Delete</button> : null}</div>
                </div>
              </article>;
            })}
            <div ref={bottomRef}/>
          </div>
          <div className="border-t bg-white p-3 sm:p-4">
            {!canSend ? <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">You have read-only access to staff messages.</p> : <>
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <select aria-label="Tag a client" value={clientId} onChange={e => setClientId(e.target.value)} className="h-9 min-w-0 max-w-full rounded-md border bg-background px-2 text-xs"><option value="">No client tag</option>{clients.map(client => <option key={client.id} value={client.id}>{client.client_ref} · {client.full_name}</option>)}</select>
                <span className="text-[10px] text-muted-foreground">Client tag is visible to members of this channel.</span>
              </div>
              {attachment ? <div className="mb-2 flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-xs"><Paperclip className="h-4 w-4"/><span className="min-w-0 flex-1 truncate">{attachment.name} · {(attachment.size / 1024).toFixed(0)} KB</span><button type="button" onClick={() => setAttachment(null)} aria-label="Remove attachment"><X className="h-4 w-4"/></button></div> : null}
              <div className="flex items-end gap-2">
                <input ref={fileInputRef} type="file" className="hidden" onChange={e => setAttachment(e.target.files?.[0] ?? null)} accept="image/*,video/mp4,video/webm,video/quicktime,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.txt"/>
                <Button type="button" variant="outline" size="icon" aria-label="Attach file" onClick={() => fileInputRef.current?.click()}><Paperclip/></Button>
                <Button type="button" variant={recording ? "destructive" : "outline"} size="icon" aria-label={recording ? "Stop voice note" : "Record voice note"} onClick={() => recording ? stopVoiceNote() : void startVoiceNote()}><Mic/></Button>
                <textarea value={message} onChange={e => setMessage(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void sendMessage(); } }} rows={2} maxLength={10000} placeholder={recording ? `Recording voice note · ${recordingSeconds}s (max 120s)…` : "Write a message… (Enter to send, Shift+Enter for a new line)"} disabled={recording} className="min-h-10 max-h-36 min-w-0 flex-1 resize-y rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/30"/>
                <Button type="button" onClick={() => void sendMessage()} disabled={sending || recording || (!message.trim() && !attachment)} aria-label="Send message"><Send className="mr-1 h-4 w-4"/>{sending ? "Sending…" : "Send"}</Button>
              </div>
              <p className="mt-2 text-[10px] text-muted-foreground">Private staff conversations · Photos, videos, documents and voice notes up to 25 MB · Seven-day retention. Store contracts and compliance evidence in the official records.</p>
            </>}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
