import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, Paperclip, Send, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { listAgentMessages, createMessageUpload, sendAgentMessage } from "@/lib/agent-messages.functions";

export function AgentMessages({ owner }: { owner?: string }) {
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const qc = useQueryClient();
  const staffView = Boolean(owner);
  const q = useQuery({
    queryKey: ["agent-messages", owner],
    queryFn: () => listAgentMessages({ data: { owner } }),
    refetchInterval: 15000,
    refetchOnWindowFocus: true,
  });

  useEffect(() => {
    const channel = supabase
      .channel(`agent-conversation-${owner ?? "self"}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "agent_messages",
          ...(owner ? { filter: `owner_user_id=eq.${owner}` } : {}),
        },
        () => { void qc.invalidateQueries({ queryKey: ["agent-messages", owner] }); },
      )
      .subscribe();

    return () => { void supabase.removeChannel(channel); };
  }, [owner, qc]);

  async function send() {
    if (busy || (!body.trim() && !files.length)) return;
    setBusy(true);
    const uploadedPaths: string[] = [];
    try {
      if (files.length > 5 || files.some((file) =>
        file.size > 20 * 1024 * 1024 ||
        (!/^(image|video|audio)\//.test(file.type) && file.type !== "application/pdf")
      )) {
        throw new Error("Choose up to five photos, videos, audio files or PDFs, each under 20 MB.");
      }

      const attachments: { path: string; name: string; type: string }[] = [];
      for (const file of files) {
        const slot = await createMessageUpload({ data: { owner, name: file.name } });
        if (!slot?.path || !slot?.token) throw new Error("The attachment upload session was not created. Retry the message.");
        const { error } = await supabase.storage
          .from("kalexi-vault")
          .uploadToSignedUrl(slot.path, slot.token, file);
        if (error) throw error;
        uploadedPaths.push(slot.path);
        attachments.push({ path: slot.path, name: file.name, type: file.type });
      }

      await sendAgentMessage({ data: { owner, body: body.trim(), attachments } });
      setBody("");
      setFiles([]);
      await qc.invalidateQueries({ queryKey: ["agent-messages", owner] });
      toast.success("Your message has been sent to Kalexi.");
    } catch (error) {
      if (uploadedPaths.length) {
        const { error: cleanupError } = await supabase.storage.from("kalexi-vault").remove(uploadedPaths);
        if (cleanupError) console.error("[agent messages] Failed to clean up unsent attachments:", cleanupError.message);
      }
      toast.error(error instanceof Error ? error.message : "Your message could not be sent.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="overflow-hidden rounded-2xl border bg-card shadow-sm">
      <div className="border-b bg-gradient-to-r from-primary/10 via-card to-card px-4 py-4 sm:px-5">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <Send className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-lg font-semibold">{staffView ? "Agent conversation" : "Direct messages to Kalexi"}</h2>
            <p className="text-xs text-muted-foreground">{staffView ? "Review this agent’s messages and send a direct company reply." : "Send a question, update or document to the company team. Replies appear here."}</p>
          </div>
        </div>
      </div>

      <div className="max-h-[28rem] space-y-3 overflow-y-auto bg-muted/20 p-4 sm:p-5" aria-live="polite">
        {q.isPending ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Loading your conversation…</p>
        ) : q.isError ? (
          <div className="rounded-xl border border-dashed bg-card p-5 text-center">
            <p className="text-sm text-destructive">Your messages could not be loaded.</p>
            <Button className="mt-3" size="sm" variant="outline" onClick={() => void q.refetch()}>Retry</Button>
          </div>
        ) : !q.data?.length ? (
          <div className="rounded-xl border border-dashed bg-card px-4 py-8 text-center">
            <Send className="mx-auto mb-2 h-6 w-6 text-muted-foreground" />
            <p className="font-medium">Start your company conversation</p>
            <p className="mt-1 text-sm text-muted-foreground">Your messages are private to your agent account and the authorised Kalexi team.</p>
          </div>
        ) : (
          q.data.map((message) => {
            const fromAgent = message.sender_id === message.owner_user_id;
            return (
              <article key={message.id} className={`flex ${fromAgent ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[92%] rounded-2xl border px-4 py-3 shadow-sm sm:max-w-[80%] ${fromAgent ? "border-primary/20 bg-primary/10" : "border-border bg-card"}`}>
                  <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-primary">{fromAgent ? "You · Agent" : "Kalexi team"}</p>
                  {message.body ? <p className="whitespace-pre-wrap break-words text-sm leading-6">{message.body}</p> : null}
                  <div className="mt-2 grid gap-2">
                    {(Array.isArray(message.attachments) ? message.attachments : []).map((attachment) => (
                      <div key={attachment.path}>
                        {attachment.type.startsWith("image/") ? (
                          <a href={attachment.url} target="_blank" rel="noreferrer"><img src={attachment.url} alt={attachment.name} className="max-h-56 rounded-lg object-contain" /></a>
                        ) : attachment.type.startsWith("video/") ? (
                          <video src={attachment.url} controls className="max-h-56 w-full rounded-lg" />
                        ) : attachment.type.startsWith("audio/") ? (
                          <audio src={attachment.url} controls className="w-full" />
                        ) : (
                          <a href={attachment.url} target="_blank" rel="noreferrer" className="flex items-center gap-2 rounded-lg border bg-background/70 p-2 text-sm underline">
                            <FileText className="h-4 w-4 shrink-0" />{attachment.name}
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                  <p className="mt-2 text-right text-[10px] text-muted-foreground">{new Date(message.created_at).toLocaleString()}</p>
                </div>
              </article>
            );
          })
        )}
      </div>

      <div className="space-y-3 border-t bg-card p-4 sm:p-5">
        <Textarea
          aria-label="Message to company"
          placeholder={staffView ? "Write a reply to this agent…" : "Write your message to the Kalexi team…"}
          value={body}
          maxLength={4000}
          rows={3}
          onChange={(event) => setBody(event.target.value)}
          disabled={busy}
        />
        {files.length ? (
          <ul className="flex flex-wrap gap-2">
            {files.map((file, index) => (
              <li key={`${file.name}-${file.lastModified}-${index}`} className="flex max-w-full items-center gap-2 rounded-full border bg-muted px-3 py-1.5 text-xs">
                <Paperclip className="h-3.5 w-3.5 shrink-0" />
                <span className="max-w-48 truncate">{file.name}</span>
                <button type="button" aria-label={`Remove ${file.name}`} className="rounded-full p-0.5 hover:bg-background" onClick={() => setFiles((current) => current.filter((_, i) => i !== index))} disabled={busy}><X className="h-3.5 w-3.5" /></button>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm hover:bg-muted">
            <Paperclip className="h-4 w-4" />Attach files
            <input
              className="sr-only"
              type="file"
              multiple
              accept="image/*,video/*,audio/*,application/pdf"
              disabled={busy || files.length >= 5}
              onChange={(event) => {
                const selected = Array.from(event.target.files ?? []);
                setFiles((current) => [...current, ...selected].slice(0, 5));
                event.currentTarget.value = "";
              }}
            />
          </label>
          <Button disabled={busy || (!body.trim() && !files.length)} onClick={() => void send()}>
            <Send className="mr-2 h-4 w-4" />{busy ? "Sending…" : staffView ? "Send reply" : "Send to Kalexi"}
          </Button>
        </div>
        <p className="text-[11px] text-muted-foreground">Up to 5 attachments · 20 MB each · Images, video, audio or PDF.</p>
      </div>
    </section>
  );
}
