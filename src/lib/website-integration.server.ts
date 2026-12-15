import { supabaseAdmin } from "@/integrations/supabase/client.server";

const WEBSITE_ORIGIN = "https://kalexibrokerage.com";
const PUBLIC_IMAGE_BUCKET = "kalexi-property-public";
const PUBLIC_IMAGE_HOST = "dtgtwayfdnwtphwgcymb.supabase.co";

type PropertyRow = Record<string, any>;
type WebsitePayload = Record<string, unknown>;

class WebsiteRequestError extends Error {
  constructor(message: string, readonly retryable: boolean) { super(message); }
}

function cleanText(value: unknown, max: number) {
  return String(value ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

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
  const title = cleanText(property.website_title, 140);
  const description = cleanText(property.website_description, 4000);
  const propertyType = publicType(property.category, property.website_property_type);
  if (title.length < 5 || title.length > 140) errors.title = "Enter an explicit public title between 5 and 140 characters.";
  if (!["sale", "rent"].includes(property.website_listing_type)) errors.listing_type = "Choose sale or rent.";
  if (!["House", "Villa", "Apartment", "Land", "Commercial", "Industrial", "Other"].includes(propertyType)) errors.property_type = "Choose a supported property type.";
  if (!description) errors.description = "Add a public description. Internal property notes are never published.";
  if (String(property.website_description || "").length > 4000) errors.description = "Public description must be 4,000 characters or fewer.";
  if (String(property.website_area || "").length > 120) errors.area = "Area must be 120 characters or fewer.";
  if (String(property.district || "").length > 100) errors.district = "District must be 100 characters or fewer.";
  if (!Array.isArray(property.website_features ?? []) || (property.website_features ?? []).length > 20) errors.features = "Use no more than 20 public features.";
  if (property.website_bedrooms != null && (!Number.isInteger(property.website_bedrooms) || property.website_bedrooms < 0 || property.website_bedrooms > 99)) errors.bedrooms = "Bedrooms must be an integer between 0 and 99.";
  if (property.website_bathrooms != null && (!Number.isInteger(property.website_bathrooms) || property.website_bathrooms < 0 || property.website_bathrooms > 99)) errors.bathrooms = "Bathrooms must be an integer between 0 and 99.";
  return { errors, title, description, propertyType };
}

async function publicImages(propertyId: string) {
  const { data: files, error } = await (supabaseAdmin as any).from("property_files")
    .select("id,storage_path,mime_type,display_name,website_public_path")
    .eq("property_id", propertyId).eq("public_approved", true)
    .is("archived_at", null).eq("category", "photo");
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
      const { error: uploadError } = await supabaseAdmin.storage.from(PUBLIC_IMAGE_BUCKET)
        .upload(publicPath, source, { contentType: file.mime_type, upsert: true, cacheControl: "31536000" });
      if (uploadError) continue;
      await (supabaseAdmin as any).from("property_files").update({ website_public_path: publicPath }).eq("id", file.id);
    }
    const { data } = supabaseAdmin.storage.from(PUBLIC_IMAGE_BUCKET).getPublicUrl(publicPath);
    try {
      const parsed = new URL(data.publicUrl);
      if (parsed.protocol === "https:" && parsed.hostname === PUBLIC_IMAGE_HOST) {
        images.push({ url: data.publicUrl, alt: "Property photo" });
      }
    } catch { /* Ignore invalid public URLs. */ }
    if (images.length === 12) break;
  }
  return images;
}

async function requestWithRetry(url: string, init: RequestInit) {
  let lastError: unknown;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const response = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });
      if (response.status < 500) return response;
      lastError = new Error(`Website returned HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 1000 * (2 ** attempt)));
  }
  throw new WebsiteRequestError(lastError instanceof Error ? lastError.message : "Website request failed.", true);
}

async function recordSync(propertyId: string | null, action: string, status: number | null, response: unknown, userId: string | null) {
  let linkedPropertyId = propertyId;
  if (propertyId) {
    const { data } = await (supabaseAdmin as any).from("properties").select("id").eq("id", propertyId).maybeSingle();
    if (!data) linkedPropertyId = null;
  }
  await (supabaseAdmin as any).from("website_property_sync_log").insert({
    property_id: linkedPropertyId, action, http_status: status, response, user_id: userId,
  });
}

async function buildWebsitePropertyPayload(propertyId: string) {
  const { data: property, error } = await (supabaseAdmin as any).from("properties").select("*").eq("id", propertyId).maybeSingle();
  if (error || !property) throw new Error("Property record was not found.");
  if (property.verification_status === "verified" && !property.verified_at) {
    const { data: historicalReview } = await (supabaseAdmin as any).from("property_reviews")
      .select("reviewed_by,reviewed_at").eq("property_id", propertyId)
      .eq("decision", "verified").order("reviewed_at", { ascending: false }).limit(1).maybeSingle();
    if (historicalReview?.reviewed_at) {
      property.verified_at = historicalReview.reviewed_at;
      property.verified_by = historicalReview.reviewed_by;
      await (supabaseAdmin as any).from("properties").update({
        verified_at: historicalReview.reviewed_at, verified_by: historicalReview.reviewed_by,
      }).eq("id", propertyId);
    }
  }
  if (property.verification_status !== "verified" || !property.verified_at || property.archived_at) {
    throw new Error("Only verified, non-archived properties can be published.");
  }
  const { errors, title, description, propertyType } = validateProperty(property);
  if (Object.keys(errors).length) {
    await (supabaseAdmin as any).from("properties").update({
      website_status: "failed", website_last_error: JSON.stringify(errors),
    }).eq("id", propertyId);
    throw new Error(`Website listing validation failed: ${Object.values(errors).join(" ")}`);
  }
  const images = await publicImages(propertyId);
  if (images.length === 0) {
    throw new Error("Select at least one property photo and mark it for public use before publishing.");
  }
  const body: WebsitePayload = {
    verified: true,
    verified_at: new Date(property.verified_at).toISOString().slice(0, 10),
    title,
    listing_type: property.website_listing_type,
    property_type: propertyType,
    area: cleanText(property.website_area, 120),
    district: cleanText(property.district, 100),
    price: property.website_price_public ? property.asking_price : null,
    currency: ["UGX", "USD"].includes(property.currency) ? property.currency : "UGX",
    price_note: cleanText(property.website_price_note || "Price on request", 100),
    bedrooms: property.website_bedrooms ?? null,
    bathrooms: property.website_bathrooms ?? null,
    size: cleanText(property.website_size, 100),
    description,
    features: (property.website_features ?? []).slice(0, 20).map((item: string) => cleanText(item, 100)).filter(Boolean),
    images,
    status: "published",
  };
  return { property, body };
}

export async function testWebsiteConnection(userId: string | null) {
  const key = process.env.WEBSITE_API_KEY;
  if (!key) {
    await recordSync(null, "test_connection", null, { error: "WEBSITE_API_KEY is not configured on the server." }, userId);
    throw new WebsiteRequestError("WEBSITE_API_KEY is not configured on the server.", true);
  }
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

export async function publishPropertyToWebsite(propertyId: string, userId: string | null) {
  let built: Awaited<ReturnType<typeof buildWebsitePropertyPayload>>;
  try {
    built = await buildWebsitePropertyPayload(propertyId);
  } catch (error) {
    await recordSync(propertyId, "publish", null, { error: error instanceof Error ? error.message : "Validation failed" }, userId);
    throw error;
  }
  const { property, body } = built;
  const key = process.env.WEBSITE_API_KEY;
  if (!key) {
    await recordSync(propertyId, "publish", null, { error: "WEBSITE_API_KEY is not configured on the server." }, userId);
    throw new WebsiteRequestError("WEBSITE_API_KEY is not configured on the server.", true);
  }
  const response = await requestWithRetry(`${WEBSITE_ORIGIN}/api/properties/${encodeURIComponent(propertyId)}`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  await recordSync(propertyId, property.website_status === "published" ? "update" : "publish", response.status, payload, userId);
  if (!response.ok || payload?.ok !== true) {
    const message = response.status === 422 ? JSON.stringify(payload?.errors ?? payload) : `Website API returned HTTP ${response.status}.`;
    await (supabaseAdmin as any).from("properties").update({ website_status: "failed", website_last_error: message }).eq("id", propertyId);
    throw new WebsiteRequestError(message, response.status === 429);
  }
  await (supabaseAdmin as any).from("properties").update({
    website_status: "published", website_url: typeof payload.url === "string" ? payload.url : null,
    website_synced_at: new Date().toISOString(), website_last_error: null,
  }).eq("id", propertyId);
  return payload;
}

export async function unpublishPropertyFromWebsite(propertyId: string, userId: string | null) {
  const key = process.env.WEBSITE_API_KEY;
  if (!key) {
    await recordSync(propertyId, "unpublish", null, { error: "WEBSITE_API_KEY is not configured on the server." }, userId);
    throw new WebsiteRequestError("WEBSITE_API_KEY is not configured on the server.", true);
  }
  const response = await requestWithRetry(`${WEBSITE_ORIGIN}/api/properties/${encodeURIComponent(propertyId)}`, {
    method: "DELETE", headers: { Authorization: `Bearer ${key}` },
  });
  const payload = await response.json().catch(() => ({}));
  await recordSync(propertyId, "unpublish", response.status, payload, userId);
  if (!response.ok && response.status !== 404) {
    await (supabaseAdmin as any).from("properties").update({ website_status: "failed", website_last_error: `Website API returned HTTP ${response.status}.` }).eq("id", propertyId);
    throw new WebsiteRequestError(`Website API returned HTTP ${response.status}.`, response.status === 429);
  }
  await (supabaseAdmin as any).from("properties").update({
    website_status: "unpublished", website_url: null, website_synced_at: new Date().toISOString(), website_last_error: null,
  }).eq("id", propertyId);
  return { ok: true, action: "unpublished" };
}

export async function setPropertyImagePublicApproval(propertyId: string, fileId: string, approved: boolean) {
  const { data: file, error } = await (supabaseAdmin as any).from("property_files")
    .select("id,property_id,category,mime_type,website_public_path")
    .eq("id", fileId).eq("property_id", propertyId).is("archived_at", null).maybeSingle();
  if (error || !file || file.category !== "photo" || !["image/jpeg", "image/png", "image/webp"].includes(file.mime_type)) {
    throw new Error("Only an existing property photo can be approved for public use.");
  }
  if (!approved && file.website_public_path) {
    const { error: removeError } = await supabaseAdmin.storage
      .from(PUBLIC_IMAGE_BUCKET).remove([file.website_public_path]);
    if (removeError) throw new Error("The public copy could not be removed. Approval was not changed.");
  }
  const { data: updated, error: updateError } = await (supabaseAdmin as any).from("property_files").update({
    public_approved: approved,
    website_public_path: approved ? file.website_public_path : null,
  }).eq("id", fileId).eq("property_id", propertyId).is("archived_at", null)
    .select("id,public_approved").maybeSingle();
  if (updateError) throw new Error(`Photo approval could not be saved: ${updateError.message}`);
  if (!updated || updated.public_approved !== approved) throw new Error("Photo approval was not saved. Refresh the property photos and try again.");
  return { ok: true, approved: updated.public_approved };
}

export async function processWebsiteSyncQueue() {
  const { data: jobs, error } = await (supabaseAdmin as any).from("website_property_sync_queue")
    .select("id,property_id,action,attempts").is("processed_at", null)
    .lte("next_attempt_at", new Date().toISOString()).order("created_at", { ascending: true }).limit(20);
  if (error) throw new Error("Could not load the website sync queue.");
  const results = [];
  for (const job of jobs ?? []) {
    try {
      if (job.action === "unpublish") await unpublishPropertyFromWebsite(job.property_id, null);
      else await publishPropertyToWebsite(job.property_id, null);
      await (supabaseAdmin as any).from("website_property_sync_queue").update({
        processed_at: new Date().toISOString(), last_error: null,
      }).eq("id", job.id);
      results.push({ id: job.id, ok: true });
    } catch (error) {
      const message = (error instanceof Error ? error.message : "Sync failed").slice(0, 2000);
      if (!(error instanceof WebsiteRequestError) || !error.retryable) {
        await (supabaseAdmin as any).from("website_property_sync_queue").update({
          processed_at: new Date().toISOString(), last_error: message,
        }).eq("id", job.id);
        results.push({ id: job.id, ok: false, retry: false });
        continue;
      }
      const attempts = Number(job.attempts || 0) + 1;
      const delayMs = Math.min(60 * 60 * 1000, 1000 * (2 ** Math.min(attempts, 12)));
      await (supabaseAdmin as any).from("website_property_sync_queue").update({
        attempts, next_attempt_at: new Date(Date.now() + delayMs).toISOString(), last_error: message,
      }).eq("id", job.id);
      results.push({ id: job.id, ok: false, retry: true });
    }
  }
  return { processed: results.length, results };
}

export async function syncAllVerifiedProperties(userId: string | null) {
  const key = process.env.WEBSITE_API_KEY;
  if (!key) throw new Error("WEBSITE_API_KEY is not configured on the server.");
  const properties: { id: string }[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await (supabaseAdmin as any).from("properties").select("id")
      .eq("verification_status", "verified")
      .is("archived_at", null).order("id", { ascending: true }).range(offset, offset + 499);
    if (error) throw new Error("Could not load verified properties.");
    properties.push(...(data ?? []));
    if ((data ?? []).length < 500) break;
  }

  const results: { id: string; ok: boolean; url?: string; error?: string }[] = [];
  for (let i = 0; i < properties.length; i += 100) {
    const batch = properties.slice(i, i + 100);
    const ready: { id: string; body: WebsitePayload; currentStatus: string }[] = [];
    for (const item of batch) {
      try {
        const built = await buildWebsitePropertyPayload(item.id);
        ready.push({ id: item.id, body: { ...built.body, id: item.id }, currentStatus: built.property.website_status });
      } catch (error) {
        const message = error instanceof Error ? error.message : "Validation failed";
        await recordSync(item.id, "bulk_sync", null, { error: message }, userId);
        results.push({ id: item.id, ok: false, error: message });
      }
    }
    if (!ready.length) continue;
    let response: Response;
    let payload: any;
    try {
      response = await requestWithRetry(`${WEBSITE_ORIGIN}/api/properties/sync`, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ properties: ready.map((item) => item.body) }),
      });
      payload = await response.json().catch(() => ({}));
    } catch (error) {
      for (const item of ready) {
        const message = error instanceof Error ? error.message : "Website sync request failed.";
        results.push({ id: item.id, ok: false, error: message });
        await recordSync(item.id, "bulk_sync", null, { error: message }, userId);
        await (supabaseAdmin as any).from("properties").update({ website_status: "failed", website_last_error: message }).eq("id", item.id);
      }
      continue;
    }
    const itemResults = Array.isArray(payload?.results) ? payload.results : [];
    for (let index = 0; index < ready.length; index++) {
      const item = ready[index];
      const itemResult = itemResults.find((entry: any) => entry?.id === item.id) ?? itemResults[index];
      const ok = response.ok && itemResult?.ok === true;
      await recordSync(item.id, "bulk_sync", response.status, itemResult ?? payload, userId);
      if (ok) {
        const url = typeof itemResult.url === "string" ? itemResult.url : null;
        await (supabaseAdmin as any).from("properties").update({
          website_status: "published", website_url: url,
          website_synced_at: new Date().toISOString(), website_last_error: null,
        }).eq("id", item.id);
        results.push({ id: item.id, ok: true, ...(url ? { url } : {}) });
      } else {
        const message = String(itemResult?.error || itemResult?.message || payload?.error || `Website sync returned HTTP ${response.status}.`);
        await (supabaseAdmin as any).from("properties").update({ website_status: "failed", website_last_error: message }).eq("id", item.id);
        results.push({ id: item.id, ok: false, error: message });
      }
    }
  }
  return { ok: results.every((item) => item.ok), total: results.length, results };
}
