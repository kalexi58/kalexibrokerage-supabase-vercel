import { supabaseAdmin } from "@/integrations/supabase/client.server";

const PUBLIC_IMAGE_BUCKET = "kalexi-property-public";

type PropertyRow = Record<string, any>;

function cleanText(value: unknown, max: number) {
  return String(value ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function propertyType(property: PropertyRow) {
  if (property.website_property_type) return property.website_property_type;
  const map: Record<string, string> = {
    land: "Land",
    house: "House",
    commercial: "Commercial",
    industrial: "Industrial",
    rental: "Apartment",
    hotel: "Other",
    other: "Other",
  };
  return map[String(property.category ?? "").toLowerCase()] ?? "Other";
}

async function getPublishableProperty(propertyId: string) {
  const { data: property, error } = await (supabaseAdmin as any)
    .from("properties")
    .select("*")
    .eq("id", propertyId)
    .maybeSingle();
  if (error || !property) throw new Error("Property record was not found.");

  if (property.verification_status === "verified" && !property.verified_at) {
    const { data: review } = await (supabaseAdmin as any)
      .from("property_reviews")
      .select("reviewed_by,reviewed_at")
      .eq("property_id", propertyId)
      .eq("decision", "verified")
      .order("reviewed_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (review?.reviewed_at) {
      property.verified_at = review.reviewed_at;
      property.verified_by = review.reviewed_by;
      await (supabaseAdmin as any).from("properties").update({
        verified_at: review.reviewed_at,
        verified_by: review.reviewed_by,
      }).eq("id", propertyId);
    }
  }

  if (
    property.verification_status !== "verified" ||
    !property.verified_at ||
    property.status !== "available" ||
    property.archived_at
  ) {
    throw new Error("Only verified, available, non-archived properties can be published.");
  }

  const title = cleanText(property.website_title, 140);
  const description = cleanText(property.website_description, 4000);
  const type = propertyType(property);
  const errors: string[] = [];
  if (title.length < 5) errors.push("Add a public title of at least 5 characters.");
  if (!["sale", "rent"].includes(property.website_listing_type)) errors.push("Choose whether the property is for sale or rent.");
  if (!["House", "Villa", "Apartment", "Land", "Commercial", "Industrial", "Other"].includes(type)) errors.push("Choose a supported public property type.");
  if (!description) errors.push("Add a public description. Internal notes are never published.");
  if (String(property.website_description ?? "").length > 4000) errors.push("Public description must be 4,000 characters or fewer.");
  if (String(property.website_area ?? "").length > 120) errors.push("Area must be 120 characters or fewer.");
  if (String(property.district ?? "").length > 100) errors.push("District must be 100 characters or fewer.");
  if (!Array.isArray(property.website_features ?? []) || (property.website_features ?? []).length > 20) errors.push("Use no more than 20 public features.");
  if (property.website_bedrooms != null && (!Number.isInteger(property.website_bedrooms) || property.website_bedrooms < 0 || property.website_bedrooms > 99)) errors.push("Bedrooms must be between 0 and 99.");
  if (property.website_bathrooms != null && (!Number.isInteger(property.website_bathrooms) || property.website_bathrooms < 0 || property.website_bathrooms > 99)) errors.push("Bathrooms must be between 0 and 99.");

  if (errors.length) {
    await (supabaseAdmin as any).from("properties").update({
      website_status: "failed",
      website_last_error: errors.join(" "),
    }).eq("id", propertyId);
    throw new Error(errors.join(" "));
  }
  return { property, title, description, type };
}

async function prepareApprovedPublicImages(propertyId: string) {
  const { data: files, error } = await (supabaseAdmin as any)
    .from("property_files")
    .select("id,storage_path,mime_type,website_public_path")
    .eq("property_id", propertyId)
    .eq("category", "photo")
    .eq("public_approved", true)
    .is("archived_at", null);
  if (error) throw new Error("Could not load approved public property photos.");

  for (const file of files ?? []) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.mime_type)) continue;
    if (file.website_public_path) continue;

    const { data: source, error: downloadError } = await supabaseAdmin.storage
      .from("property-files")
      .download(file.storage_path);
    if (downloadError || !source) continue;

    const extension = file.mime_type === "image/png" ? "png" : file.mime_type === "image/webp" ? "webp" : "jpg";
    const publicPath = `${propertyId}/${file.id}.${extension}`;
    const { error: uploadError } = await supabaseAdmin.storage
      .from(PUBLIC_IMAGE_BUCKET)
      .upload(publicPath, source, {
        contentType: file.mime_type,
        upsert: true,
        cacheControl: "31536000",
      });
    if (uploadError) continue;

    await (supabaseAdmin as any).from("property_files")
      .update({ website_public_path: publicPath })
      .eq("id", file.id)
      .eq("property_id", propertyId);
  }
}

async function recordSync(propertyId: string | null, action: "publish" | "update" | "unpublish" | "bulk_sync" | "test_connection", response: unknown, userId: string | null) {
  let linkedPropertyId = propertyId;
  if (propertyId) {
    const { data } = await (supabaseAdmin as any).from("properties").select("id").eq("id", propertyId).maybeSingle();
    if (!data) linkedPropertyId = null;
  }
  await (supabaseAdmin as any).from("website_property_sync_log").insert({
    property_id: linkedPropertyId,
    action,
    http_status: 200,
    response,
    user_id: userId,
  });
}

export async function testWebsiteConnection(userId: string | null) {
  const { error } = await (supabaseAdmin as any).from("properties").select("id").limit(1);
  if (error) throw new Error("The public property feed could not reach the property database.");
  await recordSync(null, "test_connection", { ok: true, message: "Live property database is reachable." }, userId);
  return { ok: true, authenticated: true, message: "The public property feed is connected to the live Kalexi database." };
}

export async function publishPropertyToWebsite(propertyId: string, userId: string | null) {
  const { property, title, description, type } = await getPublishableProperty(propertyId);
  await prepareApprovedPublicImages(propertyId);
  const now = new Date().toISOString();
  const publicUrl = `https://kalexibrokerage.com/property.html?id=${encodeURIComponent(propertyId)}`;
  const { error } = await (supabaseAdmin as any).from("properties").update({
    website_status: "published",
    website_url: publicUrl,
    website_synced_at: now,
    website_last_error: null,
  }).eq("id", propertyId);
  if (error) throw new Error("The property could not be published in the public listings feed.");

  const result = { ok: true, id: propertyId, title, description, property_type: type, url: publicUrl };
  await recordSync(propertyId, property.website_status === "published" ? "update" : "publish", result, userId);
  return result;
}

export async function unpublishPropertyFromWebsite(propertyId: string, userId: string | null) {
  const { error } = await (supabaseAdmin as any).from("properties").update({
    website_status: "unpublished",
    website_url: null,
    website_synced_at: new Date().toISOString(),
    website_last_error: null,
  }).eq("id", propertyId);
  if (error) throw new Error("The property could not be unpublished.");
  await recordSync(propertyId, "unpublish", { ok: true, action: "unpublished" }, userId);
  return { ok: true, action: "unpublished" };
}

export async function syncAllVerifiedProperties(userId: string | null) {
  const { data, error } = await (supabaseAdmin as any).from("properties")
    .select("id")
    .eq("website_status", "published")
    .eq("verification_status", "verified")
    .eq("status", "available")
    .is("archived_at", null)
    .order("website_synced_at", { ascending: true })
    .limit(500);
  if (error) throw new Error("Could not load currently published properties.");

  const results = [];
  for (const item of data ?? []) {
    try {
      const result = await publishPropertyToWebsite(item.id, userId);
      results.push({ id: item.id, ok: true, url: result.url });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Property refresh failed.";
      results.push({ id: item.id, ok: false, error: message });
    }
  }
  return { ok: results.every((item: any) => item.ok), total: results.length, results };
}

export async function processWebsiteSyncQueue() {
  const { data: jobs, error } = await (supabaseAdmin as any).from("website_property_sync_queue")
    .select("id,property_id,action")
    .is("processed_at", null)
    .lte("next_attempt_at", new Date().toISOString())
    .order("created_at", { ascending: true })
    .limit(20);
  if (error) throw new Error("Could not load the website publication queue.");

  const results = [];
  for (const job of jobs ?? []) {
    try {
      if (job.action === "unpublish") {
        await unpublishPropertyFromWebsite(job.property_id, null);
      } else {
        const { data: property } = await (supabaseAdmin as any).from("properties")
          .select("id,verification_status,status,archived_at,website_status")
          .eq("id", job.property_id)
          .maybeSingle();
        if (!property || property.verification_status !== "verified" || property.status !== "available" || property.archived_at || property.website_status !== "published") {
          await unpublishPropertyFromWebsite(job.property_id, null);
        } else {
          await publishPropertyToWebsite(job.property_id, null);
        }
      }
      await (supabaseAdmin as any).from("website_property_sync_queue").update({
        processed_at: new Date().toISOString(),
        last_error: null,
      }).eq("id", job.id);
      results.push({ id: job.id, ok: true });
    } catch (cause) {
      const message = (cause instanceof Error ? cause.message : "Publication refresh failed.").slice(0, 2000);
      await (supabaseAdmin as any).from("website_property_sync_queue").update({
        attempts: 1,
        processed_at: new Date().toISOString(),
        last_error: message,
      }).eq("id", job.id);
      results.push({ id: job.id, ok: false, error: message });
    }
  }
  return { processed: results.length, results };
}
