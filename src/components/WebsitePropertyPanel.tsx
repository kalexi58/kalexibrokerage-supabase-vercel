import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ExternalLink, Globe, RefreshCw, ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";
import { allows } from "@/lib/rbac";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export function WebsitePropertyPanel({ propertyId }: { propertyId: string }) {
  const { data: session } = useSession();
  const queryClient = useQueryClient();
  const canEdit = allows(session?.access, "website_properties.manage");
  const canSelectPhotos = canEdit || allows(session?.access, "properties.verify") || allows(session?.access, "properties.edit");
  const [draft, setDraft] = useState<Record<string, any>>({});
  const [errorText, setErrorText] = useState("");

  const property = useQuery({
    queryKey: ["website-property-panel", propertyId],
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("properties").select(
        "id,name,category,district,status,verification_status,verified_at,verified_by,asking_price,currency,website_title,website_listing_type,website_property_type,website_area,website_description,website_features,website_price_public,website_price_note,website_bedrooms,website_bathrooms,website_size,website_status,website_url,website_synced_at,website_last_error",
      ).eq("id", propertyId).single();
      if (error) throw error;
      return data;
    },
  });
  const verifier = useQuery({
    queryKey: ["website-property-verifier", propertyId, property.data?.verified_by],
    enabled: property.data?.verification_status === "verified",
    queryFn: async () => {
      let reviewerId = property.data?.verified_by ?? null;
      let reviewedAt = property.data?.verified_at ?? null;
      if (!reviewerId || !reviewedAt) {
        const { data: review, error } = await supabase.from("property_reviews")
          .select("reviewed_by,reviewed_at").eq("property_id", propertyId)
          .eq("decision", "verified").order("reviewed_at", { ascending: false }).limit(1).maybeSingle();
        if (error) throw error;
        reviewerId = reviewerId ?? review?.reviewed_by ?? null;
        reviewedAt = reviewedAt ?? review?.reviewed_at ?? null;
      }
      if (!reviewerId) return { name: "Staff account", at: reviewedAt };
      const { data, error } = await supabase.from("profiles")
        .select("full_name").eq("id", reviewerId).maybeSingle();
      if (error) throw error;
      return { name: data?.full_name ?? "Staff account", at: reviewedAt };
    },
  });
  const photos = useQuery({
    queryKey: ["website-property-photos", propertyId],
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("property_files")
        .select("id,display_name,mime_type,storage_path,public_approved,archived_at")
        .eq("property_id", propertyId).eq("category", "photo").is("archived_at", null);
      if (error) throw error;
      return await Promise.all((data ?? []).map(async (photo: any) => {
        const { data: signed } = await supabase.storage.from("property-files")
          .createSignedUrl(photo.storage_path, 600);
        return { ...photo, preview_url: signed?.signedUrl ?? null };
      }));
    },
  });

  const current = { ...(property.data ?? {}), ...draft };
  const set = (key: string, value: any) => setDraft((prev) => ({ ...prev, [key]: value }));
  const persistPublicDetails = async () => {
    const features = String(current.website_features_text ?? (current.website_features ?? []).join("\n"))
      .split("\n").map((item: string) => item.trim()).filter(Boolean).slice(0, 20);
    const patch = {
      website_title: String(current.website_title ?? "").trim(),
      website_listing_type: current.website_listing_type || null,
      website_property_type: current.website_property_type || null,
      website_area: String(current.website_area ?? "").trim() || null,
      website_description: String(current.website_description ?? "").trim(),
      website_features: features,
      website_price_public: !!current.website_price_public,
      website_price_note: String(current.website_price_note ?? "Price on request").trim(),
      website_bedrooms: current.website_bedrooms === "" || current.website_bedrooms == null ? null : Number(current.website_bedrooms),
      website_bathrooms: current.website_bathrooms === "" || current.website_bathrooms == null ? null : Number(current.website_bathrooms),
      website_size: String(current.website_size ?? "").trim() || null,
    };
    const { error } = await (supabase as any).from("properties").update(patch).eq("id", propertyId);
    if (error) throw error;
  };

  const save = useMutation({
    mutationFn: persistPublicDetails,
    onSuccess: async () => {
      toast.success("Public listing details saved.");
      setDraft({});
      await queryClient.invalidateQueries({ queryKey: ["website-property-panel", propertyId] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const operation = useMutation({
    mutationFn: async (action: "publish" | "unpublish" | "test_connection") => {
      // Persist the current form state before the server validates the database row.
      if (action === "publish") {
        await persistPublicDetails();
        setDraft({});
      }
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error("Your session has expired. Sign in again.");
      const response = await fetch("/api/website-properties", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action, propertyId }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || `Request failed (${response.status}).`);
      return payload;
    },
    onSuccess: async (_, action) => {
      toast.success(action === "test_connection" ? "Public property feed is connected to the live database." : action === "unpublish" ? "Property unpublished." : "Property published to the website.");
      setErrorText("");
      await queryClient.invalidateQueries({ queryKey: ["website-property-panel", propertyId] });
    },
    onError: (error: Error) => { setErrorText(error.message); toast.error(error.message); },
  });

  const isVerified = property.data?.verification_status === "verified" && !!(property.data?.verified_at || verifier.data?.at);
  const complete = String(current.website_title || "").trim().length >= 5 &&
    ["sale", "rent"].includes(current.website_listing_type) &&
    String(current.website_description || "").trim().length > 0 &&
    String(current.website_description || "").length <= 4000 &&
    (photos.data ?? []).some((photo: any) => photo.public_approved);
  const published = property.data?.website_status === "published";

  return <Card className="shadow-[var(--shadow-panel)]">
    <CardContent className="space-y-4 p-5">
      <div className="flex items-start justify-between gap-3">
        <div><h2 className="flex items-center gap-2 font-semibold"><Globe className="h-4 w-4" /> Website publication</h2>
          <p className="mt-1 text-xs text-muted-foreground">Only approved public listing fields are exposed through the Kalexi public property feed.</p></div>
        <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${published ? "bg-emerald-50 text-emerald-700" : property.data?.website_status === "failed" ? "bg-red-50 text-red-700" : "bg-muted text-muted-foreground"}`}>
          {published ? "Published" : property.data?.website_status === "failed" ? "Failed" : property.data?.website_status === "unpublished" ? "Unpublished" : "Not published"}
        </span>
      </div>
      {property.isLoading ? <p className="text-sm text-muted-foreground">Loading website settings…</p> : null}
      {property.data ? <>
        <div className="rounded-md border p-3 text-xs">
          <p className="flex items-center gap-1 font-medium"><ShieldCheck className="h-3.5 w-3.5" /> Verification gate</p>
          <p className="mt-1 text-muted-foreground">{isVerified ? `Verified by ${verifier.data?.name || "staff"} · ${verifier.data?.at ? new Date(verifier.data.at).toLocaleString() : "time unavailable"}` : "This property must be verified before publishing."}</p>
          <p className="mt-1 text-muted-foreground">Current property status: {property.data.status}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1 sm:col-span-2"><Label>Public listing title</Label><Input disabled={!canEdit} value={current.website_title ?? ""} onChange={e=>set("website_title",e.target.value)} maxLength={140} /></div>
          <div className="space-y-1"><Label>Listing type</Label><Select disabled={!canEdit} value={current.website_listing_type || ""} onValueChange={v=>set("website_listing_type",v)}><SelectTrigger><SelectValue placeholder="Select sale or rent" /></SelectTrigger><SelectContent><SelectItem value="sale">For sale</SelectItem><SelectItem value="rent">For rent</SelectItem></SelectContent></Select></div>
          <div className="space-y-1"><Label>Property type</Label><Select disabled={!canEdit} value={current.website_property_type || ""} onValueChange={v=>set("website_property_type",v)}><SelectTrigger><SelectValue placeholder="Use category mapping" /></SelectTrigger><SelectContent>{["House","Villa","Apartment","Land","Commercial","Industrial","Other"].map(v=><SelectItem key={v} value={v}>{v}</SelectItem>)}</SelectContent></Select></div>
          <div className="space-y-1"><Label>Area (not exact address)</Label><Input disabled={!canEdit} value={current.website_area ?? ""} onChange={e=>set("website_area",e.target.value)} maxLength={120} /></div>
          <div className="space-y-1"><Label>District</Label><Input disabled value={property.data.district ?? ""} /></div>
          <div className="space-y-1 sm:col-span-2"><Label>Public description</Label><Textarea disabled={!canEdit} rows={4} value={current.website_description ?? ""} onChange={e=>set("website_description",e.target.value)} maxLength={4000} placeholder="Write a public-facing description. Internal ownership notes are not used." /></div>
          <div className="space-y-1 sm:col-span-2"><Label>Features (one per line, max 20)</Label><Textarea disabled={!canEdit} rows={3} value={current.website_features_text ?? (current.website_features ?? []).join("\n")} onChange={e=>set("website_features_text",e.target.value)} /></div>
          <div className="space-y-1"><Label>Bedrooms</Label><Input disabled={!canEdit} type="number" min={0} max={99} value={current.website_bedrooms ?? ""} onChange={e=>set("website_bedrooms",e.target.value)} /></div>
          <div className="space-y-1"><Label>Bathrooms</Label><Input disabled={!canEdit} type="number" min={0} max={99} value={current.website_bathrooms ?? ""} onChange={e=>set("website_bathrooms",e.target.value)} /></div>
          <div className="space-y-1"><Label>Size</Label><Input disabled={!canEdit} value={current.website_size ?? ""} onChange={e=>set("website_size",e.target.value)} maxLength={100} placeholder="e.g. 0.5 acre" /></div>
          <div className="space-y-1"><Label>Price note</Label><Input disabled={!canEdit} value={current.website_price_note ?? "Price on request"} onChange={e=>set("website_price_note",e.target.value)} maxLength={100} /></div>
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" disabled={!canEdit} checked={!!current.website_price_public} onChange={e=>set("website_price_public",e.target.checked)} /> Publish the asking price (otherwise price is hidden)</label>
        </div>
        <div className="space-y-3">
          <div>
            <p className="text-sm font-medium">Choose public property photos</p>
            <p className="text-xs text-muted-foreground">Property verifiers, property editors and website managers can select public photos. Only selected photos are copied to the public website. Ownership documents and private evidence are never published.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {(photos.data ?? []).map((photo: any) => <label key={photo.id} className="flex cursor-pointer items-center gap-3 rounded-lg border p-2 text-sm">
              <input type="checkbox" disabled={!canSelectPhotos} checked={!!photo.public_approved} onChange={async e => {
                const approved = e.target.checked;
                try {
                  const { data } = await supabase.auth.getSession();
                  const token = data.session?.access_token;
                  if (!token) throw new Error("Your session has expired. Sign in again.");
                  const response = await fetch("/api/website-properties", {
                    method: "POST",
                    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
                    body: JSON.stringify({ action: "set_public_image", propertyId, fileId: photo.id, approved }),
                  });
                  const payload = await response.json().catch(() => ({}));
                  if (!response.ok) throw new Error(payload.error || "Photo approval failed.");
                  toast.success(approved ? "Photo selected for the public website." : "Photo removed from public selection.");
                  await queryClient.invalidateQueries({ queryKey: ["website-property-photos", propertyId] });
                } catch (error) {
                  toast.error(error instanceof Error ? error.message : "Photo selection failed.");
                }
              }} />
              {photo.preview_url ? <img src={photo.preview_url} alt={photo.display_name} className="h-20 w-24 rounded-md object-cover" /> : <div className="flex h-20 w-24 items-center justify-center rounded-md bg-muted text-xs text-muted-foreground">Preview unavailable</div>}
              <span className="min-w-0"><span className="block truncate font-medium">{photo.display_name}</span><span className="text-xs text-muted-foreground">{photo.mime_type}</span></span>
            </label>)}
          </div>
          {!photos.data?.length ? <p className="text-xs text-muted-foreground">No property photos are available. Upload a photo in the property's Documents and Photos section first.</p> : null}
        </div>
        {property.data.website_url ? <a href={property.data.website_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">Open public listing <ExternalLink className="h-3.5 w-3.5" /></a> : null}
        <p className="text-xs text-muted-foreground">Last synced: {property.data.website_synced_at ? new Date(property.data.website_synced_at).toLocaleString() : "Never"}</p>
        {property.data.website_last_error ? <p className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">{property.data.website_last_error}</p> : null}
        {errorText ? <p className="rounded-md border border-destructive/30 p-3 text-xs text-destructive">{errorText}</p> : null}
        {canEdit ? <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={save.isPending} onClick={()=>save.mutate()}>{save.isPending?"Saving…":"Save public details"}</Button>
          <Button variant="outline" disabled={operation.isPending} onClick={()=>operation.mutate("test_connection")}><RefreshCw className="mr-2 h-4 w-4" />Test public feed</Button>
          <Button disabled={!isVerified || !complete || operation.isPending} onClick={()=>operation.mutate("publish")}>{published?"Update on website":"Publish"}</Button>
          {published ? <Button variant="destructive" disabled={operation.isPending} onClick={()=>operation.mutate("unpublish")}>Unpublish</Button> : null}
        </div> : null}
        {!complete ? <p className="text-xs text-muted-foreground">Publishing requires a verified property, a title of at least 5 characters, a sale or rent selection, a public description and at least one selected public photo.</p> : null}
      </> : null}
    </CardContent>
  </Card>;
}
