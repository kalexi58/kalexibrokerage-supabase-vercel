import { supabaseAdmin } from "@/integrations/supabase/client.server";

const WEBSITE_ORIGIN = "https://kalexibrokerage.com";
const PUBLIC_IMAGE_BUCKET = "kalexi-property-public";

type PropertyRow = Record<string, any>;

function publicType(category: string, explicit?: string | null) {
  if (explicit) return explicit;
  const map: Record<string, string> = {
    land: "Land", house: "House", commercial: "Commercial",
    industrial: "Industrial", hotel: "Other", rental: "Apartment", other: "Other",
  };
  return map[category] ?? "Other";
}

function validateProperty(property: PropertyRow) {
  const errors: Record<string, string> = {};
  const title = String(property.website_title || property.name || "").trim();
  if (title.length < 5 || title.length > 140) errors.title = "Enter a public title between 5 and 140 characters.";
  if (!["sale", "rent"].includes(property.website_listing_type)) errors.listing_type = "Choose sale or rent.";
  if (!["House", "Villa", "Apartment", "Land", "Commercial", "Industrial", "Other"].includes(publicType(property.category, property.website_property_type))) {
    errors.property_type = "Choose a supported property type.";
  }
  if (!String(property.website_description || "").trim()) errors.description = "Add a public description. Internal property notes are never published.";
  if (String(property.website_description || "").length > 4000) errors.description = "Public description must be 4,000 characters or fewer.";
  if (String(property.website_area || "").length > 120) errors.area = "Area must be 120 characters or fewer.";
  if (String(property.district || "").length > 100) errors.district = "District must be 100 characters or fewer.";
  if ((property.website_features ?? []).length > 20) errors.features = "Use no more than 20 public features.";
  if (property.website_bedrooms != null && (property.website_bedrooms < 0 || property.website_bedrooms > 99)) errors.bedrooms = "Bedrooms must be between 0 and 99.";
  if (property.website_bathrooms != null && (property.website_bathrooms < 0 || property.website_bathrooms > 99)) errors.bathrooms = "Bathrooms must be between 0 and 99.";
  return { errors, title };
}

async function publicImages(propertyId: string) {
  const { data: files, error } = await supabaseAdmin.from("property_files")
    .select("id,storage_path,mime_type,display_name,website_public_path")
    .eq("property_id", propertyId)
    .eq("public_approved", true)
    .is("archived_at", null)
    .eq("category", "photo");
  if (error) throw new Error("Could not load approved public property images.");

  const images: { url: string; alt: string }[] = [];
  for (const file of files ?? []) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.mime_type)) continue;
    let publicPath = file.website_public_path as string | null;
    if (!publicPath) {
      const { data: source, error: downloadError } = await supabaseAdmin.storage
        .from("property-files").download(file.storage_path);
      if (downloadError || !source) continue;
      const extension = file.mime_type === "image/png" ? "png" : file.mime_type === "image/webp" ? "webp" : "jpg";
      publicPath = `${propertyId}/${file.id}.${extension}`;
      const { error: uploadError } = await supabaseAdmin.storage
        .from(PUBLIC_IMAGE_BUCKET).upload(publicPath, source, {
          contentType: file.mime_type, upsert: true, cacheControl: "31536000",
        });
      if (uploadError) continue;
      await supabaseAdmin.from("property_files")
        .update({ website_public_path: publicPath }).eq("id", file.id);
    }
    const { data } = supabaseAdmin.storage.from(PUBLIC_IMAGE_BUCKET).getPublicUrl(publicPath);
    if (data.publicUrl.startsWith("https://")) {
      images.push({ url: data.publicUrl, alt: String(file.display_name || "Property photo").slice(0, 160) });
    }
    if (images.length === 12) break;
  }
  return images;
}

async function requestWithRetry(url: string, init: RequestInit) {
  let response: Response | null = null;
  let lastError: unknown;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      response = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });
      if (response.status < 500) return response;
      lastError = new Error(`Website returned HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 1000 * (2 ** attempt)));
  }
  throw lastError instanceof Error ? lastError : new Error("Website request failed.");
}

async function recordSync(propertyId: string | null, action: string, status: number | null, response: unknown, userId: string | null) {
  let linkedPropertyId = propertyId;
  if (propertyId) {
    const { data } = await supabaseAdmin.from("properties").select("id").eq("id", propertyId).maybeSingle();
    if (!data) linkedPropertyId = null;
  }
  await supabaseAdmin.from("website_property_sync_log").insert({
    property_id: linkedPropertyId, action, http_status: status, response, user_id: userId,
  });
}

export async function testWebsiteConnection(userId: string) {
  const key = process.env.WEBSITE_API_KEY;
  if (!key) throw new Error("WEBSITE_API_KEY is not configured on the server.");
  const response = await requestWithRetry(`${WEBSITE_ORIGIN}/api/ping`, {
    method: "GET", headers: { Authorization: `Bearer ${key}` },
  });
  const payload = await response.json().catch(() => ({}));
  await recordSync(null, "test_connection", response.status, payload, userId);
  if (!response.ok || payload?.ok !== true || payload?.authenticated !== true) {
    throw new Error("Website connection test failed. Check the API key and website API response.");
  }
  return payload;
}

export async function publishPropertyToWebsite(propertyId: string, userId: string) {
  const key = process.env.WEBSITE_API_KEY;
  if (!key) throw new Error("WEBSITE_API_KEY is not configured on the server.");
  const { data: property, error } = await supabaseAdmin.from("properties")
    .select("*").eq("id", propertyId).maybeSingle();
  if (error || !property) throw new Error("Property record was not found.");

  if (property.verification_status !== "verified" || !property.verified_at ||
      property.status !== "available" || property.archived_at) {
    throw new Error("Only verified, available, non-archived properties can be published.");
  }

  const { errors, title } = validateProperty(property);
  if (Object.keys(errors).length) {
    await supabaseAdmin.from("properties").update({
      website_status: "failed", website_last_error: JSON.stringify(errors),
    }).eq("id", propertyId);
    throw new Error(`Website listing validation failed: ${Object.values(errors).join(" ")}`);
  }

  const images = await publicImages(propertyId);
  const body = {
    verified: true,
    verified_at: new Date(property.verified_at).toISOString().slice(0, 10),
    title,
    listing_type: property.website_listing_type,
    property_type: publicType(property.category, property.website_property_type),
    area: String(property.website_area || "").trim(),
    district: String(property.district || "").trim(),
    price: property.website_price_public ? property.asking_price : null,
    currency: ["UGX", "USD"].includes(property.currency) ? property.currency : "UGX",
    price_note: String(property.website_price_note || "Price on request").slice(0, 100),
    bedrooms: property.website_bedrooms ?? null,
    bathrooms: property.website_bathrooms ?? null,
    size: String(property.website_size || "").slice(0, 100),
    description: String(property.website_description || "").trim().slice(0, 4000),
    features: (property.website_features ?? []).slice(0, 20).map((item: string) => String(item).slice(0, 100)),
    images,
    status: "published",
  };

  const response = await requestWithRetry(`${WEBSITE_ORIGIN}/api/properties/${encodeURIComponent(propertyId)}`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  await recordSync(propertyId, property.website_status === "published" ? "update" : "publish", response.status, payload, userId);

  if (!response.ok || payload?.ok !== true) {
    const message = response.status === 422 ? JSON.stringify(payload?.errors ?? payload) : `Website API returned HTTP ${response.status}.`;
    await supabaseAdmin.from("properties").update({
      website_status: "failed", website_last_error: message,
    }).eq("id", propertyId);
    throw new Error(message);
  }

  await supabaseAdmin.from("properties").update({
    website_status: "published",
    website_url: typeof payload.url === "string" ? payload.url : null,
    website_synced_at: new Date().toISOString(),
    website_last_error: null,
  }).eq("id", propertyId);
  return payload;
}

export async function unpublishPropertyFromWebsite(propertyId: string, userId: string) {
  const key = process.env.WEBSITE_API_KEY;
  if (!key) throw new Error("WEBSITE_API_KEY is not configured on the server.");
  const response = await requestWithRetry(`${WEBSITE_ORIGIN}/api/properties/${encodeURIComponent(propertyId)}`, {
    method: "DELETE", headers: { Authorization: `Bearer ${key}` },
  });
  const payload = await response.json().catch(() => ({}));
  await recordSync(propertyId, "unpublish", response.status, payload, userId);
  if (!response.ok && response.status !== 404) {
    await supabaseAdmin.from("properties").update({
      website_status: "failed", website_last_error: `Website API returned HTTP ${response.status}.`,
    }).eq("id", propertyId);
    throw new Error(`Website API returned HTTP ${response.status}.`);
  }
  await supabaseAdmin.from("properties").update({
    website_status: "unpublished", website_url: null,
    website_synced_at: new Date().toISOString(), website_last_error: null,
  }).eq("id", propertyId);
  return { ok: true, action: "unpublished" };
}

export async function processWebsiteSyncQueue() {
  const { data: jobs, error } = await supabaseAdmin.from("website_property_sync_queue")
    .select("id,property_id,action,attempts")
    .is("processed_at", null)
    .lte("next_attempt_at", new Date().toISOString())
    .order("created_at", { ascending: true }).limit(20);
  if (error) throw new Error("Could not load the website sync queue.");
  const results = [];
  for (const job of jobs ?? []) {
    try {
      if (job.action === "unpublish") await unpublishPropertyFromWebsite(job.property_id, "00000000-0000-0000-0000-000000000000");
      else await publishPropertyToWebsite(job.property_id, "00000000-0000-0000-0000-000000000000");
      await supabaseAdmin.from("website_property_sync_queue")
        .update({ processed_at: new Date().toISOString(), last_error: null }).eq("id", job.id);
      results.push({ id: job.id, ok: true });
    } catch (error) {
      const attempts = Number(job.attempts || 0) + 1;
      const delayMs = Math.min(60 * 60 * 1000, 1000 * (2 ** Math.min(attempts, 12)));
      await supabaseAdmin.from("website_property_sync_queue").update({
        attempts,
        next_attempt_at: new Date(Date.now() + delayMs).toISOString(),
        last_error: (error instanceof Error ? error.message : "Sync failed").slice(0, 2000),
      }).eq("id", job.id);
      results.push({ id: job.id, ok: false });
    }
  }
  return { processed: results.length, results };
}

export async function syncAllVerifiedProperties(userId: string) {
  const { data, error } = await supabaseAdmin.from("properties")
    .select("id").eq("verification_status", "verified").eq("status", "available")
    .is("archived_at", null).limit(500);
  if (error) throw new Error("Could not load verified properties.");
  const results = [];
  for (let i = 0; i < (data ?? []).length; i += 100) {
    for (const property of (data ?? []).slice(i, i + 100)) {
      try {
        results.push({ id: property.id, ok: true, result: await publishPropertyToWebsite(property.id, userId) });
      } catch (error) {
        results.push({ id: property.id, ok: false, error: error instanceof Error ? error.message : "Sync failed" });
      }
    }
  }
  await recordSync(null, "bulk_sync", 200, { total: results.length, results }, userId);
  return { ok: true, total: results.length, results };
}
