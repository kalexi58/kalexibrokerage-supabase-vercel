import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import {
  listMyAgentPhotoHistory,
  prepareMyAgentPhotoUpload,
  saveMyAgentPhoto,
} from "@/lib/agents.functions";

export function AgentPhotoSettings({
  currentUrl,
}: {
  currentUrl?: string | null;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const qc = useQueryClient();
  const history = useQuery({
    queryKey: ["my-agent-photo-history"],
    queryFn: () => listMyAgentPhotoHistory(),
    staleTime: 30_000,
  });

  async function upload(file: File) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      toast.error("Use a JPG, PNG or WebP image.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("The photo must be 5 MB or smaller.");
      return;
    }
    setBusy(true);
    try {
      const slot = await prepareMyAgentPhotoUpload({
        data: { fileName: file.name, contentType: file.type as "image/jpeg" | "image/png" | "image/webp" },
      });
      const { error: uploadError } = await supabase.storage
        .from("kalexi-vault")
        .uploadToSignedUrl(slot.path, slot.token, file, { contentType: file.type });
      if (uploadError) throw uploadError;
      await saveMyAgentPhoto({ data: { path: slot.path } });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["agent-dashboard"] }),
        qc.invalidateQueries({ queryKey: ["my-agent-photo-history"] }),
      ]);
      toast.success("Your official ID photo has been updated. The previous photo is archived.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update your ID photo.");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <div className="no-print mb-5 rounded-xl border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-4">
        <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl border bg-muted">
          {currentUrl ? <img src={currentUrl} alt="Your current official ID photo" className="h-full w-full object-cover" /> : null}
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold">Your official ID photo</h3>
          <p className="mt-1 text-sm text-muted-foreground">Update the photo shown on your Kalexi agent ID. Previous versions are retained in your private photo history.</p>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void upload(file);
          }}
        />
        <Button type="button" variant="outline" disabled={busy} onClick={() => fileRef.current?.click()}>
          {busy ? "Updating…" : "Change ID photo"}
        </Button>
      </div>
      <div className="mt-4 border-t pt-4">
        <div className="flex items-center justify-between gap-3">
          <h4 className="text-sm font-semibold">Previous photo versions</h4>
          <span className="text-xs text-muted-foreground">Private archive</span>
        </div>
        {history.isLoading ? <p className="mt-3 text-sm text-muted-foreground">Loading photo history…</p> :
          history.isError ? <p className="mt-3 text-sm text-destructive">Photo history could not be loaded.</p> :
          history.data?.length ? (
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {history.data.map((item) => (
                <div key={item.id} className="flex items-center gap-2 rounded-lg border p-2">
                  <div className="h-12 w-12 shrink-0 overflow-hidden rounded-md bg-muted">
                    {item.previousPhotoUrl ? <img src={item.previousPhotoUrl} alt="Previous ID photo" className="h-full w-full object-cover" /> : null}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-medium">Previous photo</p>
                    <p className="text-[11px] text-muted-foreground">{new Date(item.created_at).toLocaleDateString()}</p>
                  </div>
                </div>
              ))}
            </div>
          ) : <p className="mt-3 text-sm text-muted-foreground">No previous photo versions yet.</p>}
      </div>
    </div>
  );
}
