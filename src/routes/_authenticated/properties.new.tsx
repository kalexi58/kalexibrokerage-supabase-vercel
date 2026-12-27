import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";
import { toast } from "sonner";
import { ImagePlus, Ruler, UsersRound } from "lucide-react";
import { AppShell, PageHeader } from "@/components/AppShell";
import { ErrorState, FormSubmissionState } from "@/components/LoadingStates";
import { NoAccess } from "@/components/records";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { logAudit, useSession } from "@/hooks/useSession";
import { allows } from "@/lib/rbac";
import { CURRENCIES, formatMoney, titleCase } from "@/lib/records";

export const Route = createFileRoute("/_authenticated/properties/new")({
  head: () => ({
    meta: [
      { title: "Register Property — Kalexi Brokerage" },
      { name: "description", content: "Register an asset against an existing Kalexi client." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: NewPropertyPage,
});

const categories = ["land", "house", "commercial", "industrial", "hotel", "rental", "other"];
const MEDIA_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "video/mp4", "video/webm"]);
const MAX_FILE_SIZE = 50 * 1024 * 1024;
const schema = z.object({
  client_id: z.string().uuid("Select a registered client."),
  name: z.string().trim().min(2, "Enter a property name.").max(160),
  category: z.enum(["land", "house", "commercial", "industrial", "hotel", "rental", "other"]),
  location: z.string().trim().min(2, "Enter the property location.").max(240),
  district: z.string().trim().max(120).optional().or(z.literal("")),
  description: z.string().trim().max(4000),
  owner_price: z.string().refine((value) => !value || (Number.isFinite(Number(value)) && Number(value) >= 0), "Enter a non-negative owner price."),
  asking_price: z
    .string()
    .refine(
      (value) => !value || (Number.isFinite(Number(value)) && Number(value) >= 0),
      "Enter a non-negative asking price.",
    ),
  currency: z.string().min(3).max(3),
  assigned_to: z.string(),
  bedrooms: z.string().refine((v) => !v || (Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 99), "Enter a number from 0 to 99."),
  bathrooms: z.string().refine((v) => !v || (Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 99), "Enter a number from 0 to 99."),
  rooms: z.string().refine((v) => !v || (Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 999), "Enter a number from 0 to 999."),
  toilets: z.string().refine((v) => !v || (Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 99), "Enter a number from 0 to 99."),
  floors: z.string().refine((v) => !v || (Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 99), "Enter a number from 0 to 99."),
  parking_spaces: z.string().refine((v) => !v || (Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 999), "Enter a number from 0 to 999."),
  land_size: z.string().refine((v) => !v || (Number.isFinite(Number(v)) && Number(v) >= 0), "Enter a valid land size."),
  land_length: z.string().refine((v) => !v || (Number.isFinite(Number(v)) && Number(v) > 0), "Enter a positive length."),
  land_width: z.string().refine((v) => !v || (Number.isFinite(Number(v)) && Number(v) > 0), "Enter a positive width."),
  land_dimension_unit: z.enum(["ft", "m"]),
  building_size: z.string().refine((v) => !v || (Number.isFinite(Number(v)) && Number(v) >= 0), "Enter a valid building size."),
  size_unit: z.enum(["decimal", "acre", "hectare", "sqm", "sqft"]),
  property_condition: z.string(),
  furnishing: z.string(),
});

function NewPropertyPage() {
  const { data: session } = useSession();
  const navigate = useNavigate();
  const access = session?.access;
  const [values, setValues] = useState({
    client_id: "",
    name: "",
    category: "",
    location: "",
    district: "",
    description: "",
    owner_price: "",
    asking_price: "",
    currency: "UGX",
    assigned_to: "",
    bedrooms: "", bathrooms: "", rooms: "", toilets: "", floors: "", parking_spaces: "",
    land_size: "", land_length: "", land_width: "", land_dimension_unit: "ft", building_size: "", size_unit: "decimal", property_condition: "", furnishing: "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [mediaFiles, setMediaFiles] = useState<File[]>([]);
  const update = (key: keyof typeof values) => (value: string) =>
    setValues((previous) => ({ ...previous, [key]: value }));

  const clients = useQuery({
    queryKey: ["property-client-options"],
    enabled: allows(access, "properties.create"),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("clients")
        .select("id, client_ref, full_name, company_name")
        .is("archived_at", null)
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) throw error;
      return data ?? [];
    },
  });

  const staff = useQuery({
    queryKey: ["property-assignee-options"],
    enabled: allows(access, "properties.create"),
    queryFn: async () => {
      const [{ data: profiles, error: profilesError }, { data: agents, error: agentsError }] =
        await Promise.all([
          supabase
            .from("profiles")
            .select("id, full_name, department")
            .eq("status", "active")
            .order("full_name"),
          supabase.from("agents").select("user_id").not("user_id", "is", null),
        ]);
      if (profilesError) throw profilesError;
      if (agentsError) throw agentsError;

      // Agent login profiles belong to the separate agent directory, not the employee roster.
      const agentUserIds = new Set(
        (agents ?? []).map((agent) => agent.user_id).filter((id): id is string => Boolean(id)),
      );
      return (profiles ?? []).filter((profile) => !agentUserIds.has(profile.id));
    },
  });

  const create = useMutation({
    mutationFn: async () => {
      const parsed = schema.safeParse(values);
      if (!parsed.success) {
        const next: Record<string, string> = {};
        for (const issue of parsed.error.issues) next[String(issue.path[0])] = issue.message;
        setErrors(next);
        throw new Error("Please correct the highlighted fields.");
      }
      const invalidMedia = mediaFiles.find(
        (file) => !MEDIA_TYPES.has(file.type) || file.size <= 0 || file.size > MAX_FILE_SIZE,
      );
      if (invalidMedia) {
        setErrors({
          media: `${invalidMedia.name}: choose a supported image or video no larger than 50 MB.`,
        });
        throw new Error("Please correct the highlighted fields.");
      }
      if (!session) throw new Error("Your session has expired. Sign in again.");
      setErrors({});
      const value = parsed.data;
      const { data, error } = await supabase
        .from("properties")
        .insert({
          client_id: value.client_id,
          name: value.name,
          category: value.category,
          location: value.location,
          district: value.district || null,
          description: value.description,
          owner_price: value.owner_price ? Number(value.owner_price) : null,
          asking_price: value.asking_price ? Number(value.asking_price) : null,
          currency: value.currency,
          assigned_to: value.assigned_to || null,
          bedrooms: value.bedrooms === "" ? null : Number(value.bedrooms),
          bathrooms: value.bathrooms === "" ? null : Number(value.bathrooms),
          rooms: value.rooms === "" ? null : Number(value.rooms),
          toilets: value.toilets === "" ? null : Number(value.toilets),
          floors: value.floors === "" ? null : Number(value.floors),
          parking_spaces: value.parking_spaces === "" ? null : Number(value.parking_spaces),
          land_size: values.category === "land" && calculatedLandAreaSqft !== null ? calculatedLandAreaSqft : value.land_size === "" ? null : Number(value.land_size),
          land_length: value.land_length === "" ? null : Number(value.land_length),
          land_width: value.land_width === "" ? null : Number(value.land_width),
          land_dimension_unit: value.land_length && value.land_width ? value.land_dimension_unit : null,
          building_size: value.building_size === "" ? null : Number(value.building_size),
          size_unit: values.category === "land" && calculatedLandAreaSqft !== null ? "sqft" : value.land_size || value.building_size ? value.size_unit : null,
          property_condition: value.property_condition || null,
          furnishing: value.furnishing || null,
          created_by: session.userId,
        })
        .select("id, property_ref")
        .single();
      if (error) throw error;

      const mediaErrors: string[] = [];
      for (const file of mediaFiles) {
        const safeName = file.name.replace(/[^\w.-]+/g, "_").slice(-120);
        const path = `${session.userId}/${data.id}/${crypto.randomUUID()}-${safeName}`;
        let uploaded = false;
        try {
          const { error: storageError } = await supabase.storage
            .from("property-files")
            .upload(path, file, { contentType: file.type, upsert: false });
          if (storageError) throw storageError;
          uploaded = true;

          const { error: rowError } = await supabase.from("property_files").insert({
            property_id: data.id,
            category: file.type.startsWith("video/") ? "video" : "photo",
            display_name: file.name.slice(0, 255),
            storage_path: path,
            mime_type: file.type,
            byte_size: file.size,
            uploaded_by: session.userId,
          });
          if (rowError) {
            const { error: cleanupError } = await supabase.storage
              .from("property-files")
              .remove([path]);
            if (cleanupError) {
              console.error("[properties] Failed to remove media without a file record.", cleanupError);
            }
            throw rowError;
          }
        } catch (uploadError) {
          const reason =
            uploadError instanceof Error ? uploadError.message : "The file could not be uploaded.";
          mediaErrors.push(`${file.name}: ${reason}`);
        }
      }

      await logAudit({
        actorId: session.userId,
        actorEmail: session.email,
        action: "property.created",
        entityType: "property",
        entityId: data.id,
        newValue: { property_ref: data.property_ref, client_id: value.client_id },
      });
      return { property: data, mediaErrors };
    },
    onSuccess: async ({ property, mediaErrors }) => {
      toast.success(`Property registered as ${property.property_ref}`);
      if (mediaErrors.length) {
        toast.error(
          `The property was saved, but ${mediaErrors.length} media file(s) could not be attached: ${mediaErrors
            .slice(0, 3)
            .join("; ")}. You can retry from the property record.`,
        );
      }
      await navigate({ to: "/properties/$propertyId", params: { propertyId: property.id } });
    },
    onError: (error: Error) => {
      if (error.message !== "Please correct the highlighted fields.") {
        console.error("[properties] Property creation failed.", error);
        toast.error(`Property could not be saved: ${error.message}`);
      }
    },
  });

  if (!allows(access, "properties.create")) {
    return (
      <AppShell>
        <PageHeader title="Register property" />
        <NoAccess module="Properties & Assets" />
      </AppShell>
    );
  }

  const calculatedLandAreaSqft = values.land_length && values.land_width
    ? Number(values.land_length) * Number(values.land_width) * (values.land_dimension_unit === "m" ? 10.7639104167 : 1)
    : null;
  const fieldError = (key: string) =>
    errors[key] ? <p className="text-xs text-destructive">{errors[key]}</p> : null;

  return (
    <AppShell>
      <PageHeader
        title="Register property"
        description="Every property must be linked to an existing client and is submitted for verification."
      />
      {create.isPending ? <FormSubmissionState message="Saving property and uploading media…" /> : null}
      {clients.isError || staff.isError ? (
        <ErrorState
          title="Registration options could not be loaded"
          description="Client or staff records could not be retrieved. Retry before saving."
          onRetry={() => {
            void clients.refetch();
            void staff.refetch();
          }}
        />
      ) : (
        <Card className="max-w-3xl shadow-[var(--shadow-panel)]">
          <CardContent className="grid gap-5 p-6 sm:grid-cols-2">
            <div className="space-y-2 sm:col-span-2">
              <Label>Owner / client</Label>
              <Select value={values.client_id} onValueChange={update("client_id")}>
                <SelectTrigger>
                  <SelectValue
                    placeholder={
                      clients.isLoading ? "Loading clients…" : "Select an existing client"
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  {(clients.data ?? []).map((client) => (
                    <SelectItem key={client.id} value={client.id}>
                      {client.client_ref} · {client.company_name || client.full_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {fieldError("client_id")}
            </div>
            <div className="space-y-2">
              <Label htmlFor="property-name">Property name</Label>
              <Input
                id="property-name"
                value={values.name}
                maxLength={160}
                onChange={(event) => update("name")(event.target.value)}
              />
              {fieldError("name")}
            </div>
            <div className="space-y-2">
              <Label>Category</Label>
              <Select value={values.category} onValueChange={update("category")}>
                <SelectTrigger>
                  <SelectValue placeholder="Select category" />
                </SelectTrigger>
                <SelectContent>
                  {categories.map((category) => (
                    <SelectItem key={category} value={category}>
                      {titleCase(category)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {fieldError("category")}
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="property-location">Location</Label>
              <Input
                id="property-location"
                value={values.location}
                maxLength={240}
                onChange={(event) => update("location")(event.target.value)}
                placeholder="District, city, and address or plot reference"
              />
              {fieldError("location")}
            </div>
            <div className="space-y-2">
              <Label htmlFor="property-district">District</Label>
              <Input id="property-district" value={values.district} maxLength={120} onChange={(event) => update("district")(event.target.value)} placeholder="e.g. Wakiso" />
              <p className="text-xs text-muted-foreground">Used for district-level property market analysis.</p>
            </div>
            <div className="space-y-3 sm:col-span-2 rounded-lg border p-4">
              <div>
                <h3 className="text-sm font-semibold">Property specifications</h3>
                <p className="text-xs text-muted-foreground">
                  {values.category === "land" ? "Land listings use plot dimensions and area. Building facilities are not required." : "Fields adapt to the selected property category. Leave unknown details blank."}
                </p>
              </div>
              {values.category === "land" ? (
                <div className="space-y-4">
                  <div className="flex items-center gap-2 text-sm font-medium"><Ruler className="h-4 w-4 text-primary" aria-hidden="true" /> Plot dimensions</div>
                  <div className="grid gap-4 sm:grid-cols-3">
                    <div className="space-y-2"><Label htmlFor="land-length">Length</Label><Input id="land-length" type="number" min="0" step="0.01" value={values.land_length} onChange={(event) => update("land_length")(event.target.value)} placeholder="e.g. 100" />{fieldError("land_length")}</div>
                    <div className="space-y-2"><Label htmlFor="land-width">Width</Label><Input id="land-width" type="number" min="0" step="0.01" value={values.land_width} onChange={(event) => update("land_width")(event.target.value)} placeholder="e.g. 50" />{fieldError("land_width")}</div>
                    <div className="space-y-2"><Label>Measurement unit</Label><Select value={values.land_dimension_unit} onValueChange={update("land_dimension_unit")}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="ft">Feet (ft)</SelectItem><SelectItem value="m">Metres (m)</SelectItem></SelectContent></Select></div>
                  </div>
                  {calculatedLandAreaSqft !== null ? (
                    <div className="rounded-lg border border-primary/20 bg-primary/5 p-4">
                      <p className="text-xs font-medium text-muted-foreground">Automatically calculated plot area</p>
                      <p className="mt-1 text-xl font-semibold tabular-nums">{calculatedLandAreaSqft.toLocaleString(undefined,{maximumFractionDigits:2})} sq ft</p>
                      <div className="mt-2 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                        <div><p className="text-xs text-muted-foreground">Acres</p><p className="font-medium tabular-nums">{(calculatedLandAreaSqft/43560).toFixed(4)}</p></div>
                        <div><p className="text-xs text-muted-foreground">Decimals</p><p className="font-medium tabular-nums">{(calculatedLandAreaSqft/435.6).toFixed(2)}</p></div>
                        <div><p className="text-xs text-muted-foreground">Square metres</p><p className="font-medium tabular-nums">{(calculatedLandAreaSqft/10.7639104167).toLocaleString(undefined,{maximumFractionDigits:2})}</p></div>
                        <div><p className="text-xs text-muted-foreground">Hectares</p><p className="font-medium tabular-nums">{(calculatedLandAreaSqft/107639.104167).toFixed(4)}</p></div>
                      </div>
                      <p className="mt-2 text-xs text-muted-foreground">Saved as square feet, with the original length and width retained.</p>
                    </div>
                  ) : <p className="text-xs text-muted-foreground">Enter both length and width to calculate the plot area automatically.</p>}
                  <div className="space-y-2"><Label htmlFor="property-land-size">Or enter a known land area if dimensions are unavailable</Label><Input id="property-land-size" type="number" min="0" step="0.01" value={values.land_size} onChange={(event) => update("land_size")(event.target.value)} placeholder="Optional area" />{fieldError("land_size")}</div>
                  <div className="space-y-2"><Label>Known area unit</Label><Select value={values.size_unit} onValueChange={update("size_unit")}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="decimal">Decimals</SelectItem><SelectItem value="acre">Acres</SelectItem><SelectItem value="hectare">Hectares</SelectItem><SelectItem value="sqm">Square metres</SelectItem><SelectItem value="sqft">Square feet</SelectItem></SelectContent></Select></div>
                </div>
              ) : (
                <div className="grid gap-4 sm:grid-cols-3">
                  {([["bedrooms","Bedrooms",99],["bathrooms","Bathrooms",99],["rooms","Total rooms",999],["toilets","Toilets",99],["floors","Floors / levels",99],["parking_spaces","Parking spaces",999]] as const).map(([key,label,max]) => <div className="space-y-2" key={key}><Label htmlFor={`property-${key}`}>{label}</Label><Input id={`property-${key}`} type="number" min="0" max={max} step="1" value={values[key]} onChange={(event) => update(key)(event.target.value)} placeholder="Not specified" />{fieldError(key)}</div>)}
                  <div className="space-y-2"><Label htmlFor="property-land-size">Land size</Label><Input id="property-land-size" type="number" min="0" step="0.01" value={values.land_size} onChange={(event) => update("land_size")(event.target.value)} placeholder="e.g. 25" />{fieldError("land_size")}</div>
                  <div className="space-y-2"><Label htmlFor="property-building-size">Building size</Label><Input id="property-building-size" type="number" min="0" step="0.01" value={values.building_size} onChange={(event) => update("building_size")(event.target.value)} placeholder="e.g. 180" />{fieldError("building_size")}</div>
                  <div className="space-y-2"><Label>Size unit</Label><Select value={values.size_unit} onValueChange={update("size_unit")}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="decimal">Decimals</SelectItem><SelectItem value="acre">Acres</SelectItem><SelectItem value="hectare">Hectares</SelectItem><SelectItem value="sqm">Square metres</SelectItem><SelectItem value="sqft">Square feet</SelectItem></SelectContent></Select></div>
                  <div className="space-y-2"><Label>Property condition</Label><Select value={values.property_condition || "not_set"} onValueChange={(v) => update("property_condition")(v === "not_set" ? "" : v)}><SelectTrigger><SelectValue placeholder="Select condition" /></SelectTrigger><SelectContent><SelectItem value="not_set">Not specified</SelectItem><SelectItem value="new">New</SelectItem><SelectItem value="excellent">Excellent</SelectItem><SelectItem value="good">Good</SelectItem><SelectItem value="fair">Fair</SelectItem><SelectItem value="needs_renovation">Needs renovation</SelectItem></SelectContent></Select></div>
                  <div className="space-y-2"><Label>Furnishing</Label><Select value={values.furnishing || "not_set"} onValueChange={(v) => update("furnishing")(v === "not_set" ? "" : v)}><SelectTrigger><SelectValue placeholder="Select furnishing" /></SelectTrigger><SelectContent><SelectItem value="not_set">Not specified</SelectItem><SelectItem value="furnished">Furnished</SelectItem><SelectItem value="semi_furnished">Semi-furnished</SelectItem><SelectItem value="unfurnished">Unfurnished</SelectItem></SelectContent></Select></div>
                </div>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="property-owner-price">Owner’s actual price (private)</Label>
              <Input id="property-owner-price" type="number" min="0" step="0.01" value={values.owner_price} onChange={(event) => update("owner_price")(event.target.value)} placeholder="Amount the owner wants" />
              {fieldError("owner_price")}
              <p className="text-xs text-muted-foreground">Internal only. Never shown to public viewers or clients.</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="property-price">Kalexi asking price (client-facing)</Label>
              <Input
                id="property-price"
                type="number"
                min="0"
                step="0.01"
                value={values.asking_price}
                onChange={(event) => update("asking_price")(event.target.value)}
              />
              {fieldError("asking_price")}
              {values.owner_price && values.asking_price && Number(values.asking_price) >= Number(values.owner_price) ? <p className="text-xs text-muted-foreground">Price difference: {formatMoney(Number(values.asking_price) - Number(values.owner_price), values.currency)} before negotiation and costs.</p> : null}
            </div>
            <div className="space-y-2">
              <Label>Currency</Label>
              <Select value={values.currency} onValueChange={update("currency")}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CURRENCIES.map((currency) => (
                    <SelectItem key={currency} value={currency}>
                      {currency}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {fieldError("currency")}
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="property-description">Description and ownership notes</Label>
              <Textarea
                id="property-description"
                rows={5}
                maxLength={4000}
                value={values.description}
                onChange={(event) => update("description")(event.target.value)}
              />
              {fieldError("description")}
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="property-media">Property photos, logos, and videos (optional)</Label>
              <Input
                id="property-media"
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
                disabled={create.isPending}
                onChange={(event) => setMediaFiles(Array.from(event.currentTarget.files ?? []))}
              />
              <p className="flex items-center gap-2 text-xs text-muted-foreground">
                <ImagePlus className="h-4 w-4 shrink-0" aria-hidden="true" />
                Select any number of JPEG, PNG, WebP, MP4, or WebM files (up to 50 MB each).
                Uploads remain private and are attached to this property.
              </p>
              {mediaFiles.length ? (
                <p className="text-xs text-muted-foreground">
                  {mediaFiles.length} file{mediaFiles.length === 1 ? "" : "s"} selected
                </p>
              ) : null}
              {fieldError("media")}
            </div>
            <div className="space-y-2 sm:col-span-2">
              <div className="flex items-center gap-2">
                <span className="grid h-8 w-8 place-items-center rounded-lg border border-primary/15 bg-primary/10 text-primary">
                  <UsersRound aria-hidden="true" className="h-4 w-4" />
                </span>
                <div>
                  <Label>Assigned employee (optional)</Label>
                  <p className="text-xs text-muted-foreground">Only active Kalexi employees appear here. Agents are managed separately.</p>
                </div>
              </div>
              <Select
                value={values.assigned_to || "unassigned"}
                onValueChange={(value) =>
                  update("assigned_to")(value === "unassigned" ? "" : value)
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select an employee" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="unassigned">Unassigned</SelectItem>
                  {(staff.data ?? []).map((officer) => (
                    <SelectItem key={officer.id} value={officer.id}>
                      {officer.full_name}
                      {officer.department ? ` · ${officer.department}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-wrap gap-3 sm:col-span-2">
              <Button
                disabled={create.isPending || clients.isLoading}
                onClick={() => create.mutate()}
              >
                {create.isPending ? "Registering…" : "Register property"}
              </Button>
              <Button variant="outline" onClick={() => window.history.back()}>
                Cancel
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </AppShell>
  );
}
