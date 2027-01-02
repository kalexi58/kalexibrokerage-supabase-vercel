import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const ARCHIVABLE_TABLES = new Set([
  "brand_templates", "client_requirements", "clients", "commissions", "communications",
  "companies", "company_investments", "contacts", "deal_parties", "deals",
  "document_versions", "documents", "form_submissions", "forms", "invoices", "media",
  "negotiations", "objective_progress", "objectives", "offers", "opportunities",
  "opportunity_matches", "projects", "properties", "property_files", "receipts",
  "research_cases", "risk_cases", "strategic_ideas", "tasks", "transactions",
  "verification_items", "verifications", "founder_contributions", "agents",
]);
const ALLOWED_BUCKETS = new Set([
  "kalexi-vault", "client-photos", "property-files", "kalexi-property-public",
  "land-watch-evidence", "partnership-documents", "kalexi-messenger",
]);

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return Response.json({ error: "Service configuration unavailable" }, { status: 500 });

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const suppliedToken = req.headers.get("x-kalexi-retention-token") ?? "";
  const { data: config, error: configError } = await admin
    .from("archive_retention_config").select("token").eq("id", true).maybeSingle();
  if (configError || !config?.token || suppliedToken.length < 32 || suppliedToken !== config.token) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const { data: expired, error } = await admin.from("archive_records")
    .select("id, entity_type, entity_id, archived_at, snapshot")
    .eq("state", "archived").lte("archived_at", cutoff)
    .not("snapshot", "is", null).order("archived_at", { ascending: true }).limit(250);
  if (error) return Response.json({ error: error.message }, { status: 500 });

  let purgedRecords = 0, purgedFiles = 0, skippedRecords = 0;
  const failures: string[] = [];

  for (const item of expired ?? []) {
    if (!ARCHIVABLE_TABLES.has(item.entity_type)) { skippedRecords++; continue; }
    const { data: source, error: sourceError } = await admin.from(item.entity_type)
      .select("id, archived_at").eq("id", item.entity_id).maybeSingle();
    if (sourceError) {
      skippedRecords++; failures.push(`${item.id}: could not verify source record`); continue;
    }
    if (source && !source.archived_at) {
      skippedRecords++; failures.push(`${item.id}: source record is no longer archived`); continue;
    }

    const objects = Array.isArray(item.snapshot?.storage_objects)
      ? item.snapshot.storage_objects as Array<{ bucket?: string; path?: string }> : [];
    const grouped = new Map<string, string[]>();
    let invalidObject = false;
    for (const object of objects) {
      const bucket = object?.bucket ?? "", path = object?.path ?? "";
      if (!ALLOWED_BUCKETS.has(bucket) || !path || path.startsWith("/") || path.split("/").includes("..")) {
        invalidObject = true; break;
      }
      grouped.set(bucket, [...(grouped.get(bucket) ?? []), path]);
    }
    if (invalidObject) {
      skippedRecords++; failures.push(`${item.id}: invalid storage reference`); continue;
    }

    let failed = false, removedForRecord = 0;
    for (const [bucket, paths] of grouped) {
      for (let i = 0; i < paths.length; i += 100) {
        const batch = paths.slice(i, i + 100);
        const { error: removeError } = await admin.storage.from(bucket).remove(batch);
        if (removeError) { failed = true; failures.push(`${item.id}: ${removeError.message}`); break; }
        removedForRecord += batch.length;
      }
      if (failed) break;
    }
    if (failed) { skippedRecords++; continue; }

    if (item.entity_type === "brand_templates" || item.entity_type === "property_files") {
      const { error: removeIndexError } = await admin.from("documents")
        .delete().eq("source_table", item.entity_type).eq("source_record_id", item.entity_id);
      if (removeIndexError) {
        skippedRecords++; failures.push(`${item.id}: document index could not be removed`); continue;
      }
    }

    const { data: purgeResult, error: purgeError } = await admin.rpc("purge_expired_archive_record", {
      _archive_id: item.id,
    });
    if (purgeError || !purgeResult?.success) {
      skippedRecords++; failures.push(`${item.id}: ${purgeError?.message ?? purgeResult?.reason ?? "purge was not completed"}`);
      continue;
    }
    purgedRecords++; purgedFiles += removedForRecord;
  }

  return Response.json({
    retentionDays: 30, cutoff, checked: expired?.length ?? 0,
    purgedRecords, purgedFiles, skippedRecords, failures,
    checkedAt: new Date().toISOString(),
  });
});