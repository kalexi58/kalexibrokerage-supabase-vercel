import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";
import { supabase } from "@/integrations/supabase/client";
import { MAINTENANCE_ROW_ID, readMaintenanceState } from "@/lib/maintenance";

const settingsInput = z.object({
  maintenanceEnabled: z.boolean(),
  maintenanceMessage: z.string().trim().max(1000).nullish(),
  estimatedCompletionTime: z.string().datetime().nullish(),
  appVersion: z.string().trim().min(1).max(32),
  releaseNotes: z.string().trim().max(2000).nullish(),
});

async function assertSuperAdmin(supabase: SupabaseClient<Database>, userId: string) {
  const { data, error } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("role", "super_admin")
    .maybeSingle();
  if (error || !data) throw new Error("Super Admin authority is required.");
}

export const getMaintenanceAccess = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const state = await readMaintenanceState(context.supabase);
    const { data, error } = await context.supabase
      .from("user_roles")
      .select("user_id")
      .eq("user_id", context.userId)
      .eq("role", "super_admin")
      .maybeSingle();
    if (error) throw new Error("Could not verify maintenance administrator access.");
    return { isSuperAdmin: !!data, maintenanceEnabled: state.maintenance_enabled };
  });

export const getMaintenanceStatus = createServerFn({ method: "GET" }).handler(async () => {
  // Public startup status must not depend on the privileged service-role key.
  // Maintenance state and the administrator-managed release label are exposed
  // through narrowly scoped, read-only public RPCs.
  const state = await readMaintenanceState(supabase);
  const releaseRpc = supabase as unknown as {
    rpc: (name: string) => Promise<{
      data: { app_version: string; app_release_notes: string | null }[] | null;
      error: { message: string } | null;
    }>;
  };
  const { data: releases, error: releaseError } = await releaseRpc.rpc("get_public_system_release");
  if (releaseError) {
    console.error("[maintenance] Could not read the published application version.", releaseError);
  }
  const release = Array.isArray(releases) ? releases[0] : null;

  return {
    maintenanceEnabled: state.maintenance_enabled,
    maintenanceMessage: state.maintenance_message,
    estimatedCompletionTime: state.estimated_completion_time,
    appVersion: release?.app_version || getApplicationVersion(),
    releaseNotes: release?.app_release_notes ?? null,
  };
});

export const getMaintenanceSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertSuperAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [state, releaseResult, historyResult] = await Promise.all([
      readMaintenanceState(context.supabase),
      supabaseAdmin
        .from("system_maintenance")
        .select("app_version, app_release_notes")
        .eq("id", MAINTENANCE_ROW_ID)
        .single(),
      supabaseAdmin
        .from("audit_logs")
        .select("id, created_at, actor_email, action")
        .in("action", [
          "system.maintenance_enabled",
          "system.maintenance_disabled",
          "system.maintenance_settings_updated",
          "system.release_version_updated",
        ])
        .order("created_at", { ascending: false })
        .limit(10),
    ]);
    if (releaseResult.error) throw new Error("Could not load the system release settings.");
    if (historyResult.error) throw new Error("Could not load maintenance change history.");

    let updatedBy: { fullName: string; email: string } | null = null;

    if (state.maintenance_updated_by) {
      const { data, error } = await supabaseAdmin
        .from("profiles")
        .select("full_name, email")
        .eq("id", state.maintenance_updated_by)
        .maybeSingle();
      if (error) throw new Error("Could not load the last maintenance administrator.");
      if (data) updatedBy = { fullName: data.full_name, email: data.email };
    }

    return {
      ...state,
      appVersion: releaseResult.data.app_version,
      releaseNotes: releaseResult.data.app_release_notes,
      updatedBy,
      history: historyResult.data ?? [],
    };
  });

export const getMaintenanceHealth = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertSuperAdmin(context.supabase, context.userId);
    const checkedAt = new Date().toISOString();
    const startedAt = Date.now();

    try {
      await readMaintenanceState(context.supabase);
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: release, error: releaseError } = await supabaseAdmin
        .from("system_maintenance")
        .select("app_version")
        .eq("id", MAINTENANCE_ROW_ID)
        .single();
      if (releaseError) throw releaseError;

      return {
        application: "healthy" as const,
        version: release.app_version || getApplicationVersion(),
        database: "healthy" as const,
        checkedAt,
        durationMs: Date.now() - startedAt,
      };
    } catch (error) {
      console.error("[maintenance] Administrator health check failed.", error);
      return {
        application: "healthy" as const,
        version: getApplicationVersion(),
        database: "unavailable" as const,
        checkedAt,
        durationMs: Date.now() - startedAt,
      };
    }
  });

function getApplicationVersion(): string {
  return (
    process.env["APP_VERSION"] ??
    process.env["VERCEL_GIT_COMMIT_SHA"]?.slice(0, 7) ??
    process.env["GITHUB_SHA"]?.slice(0, 7) ??
    "Development build"
  );
}

export const saveMaintenanceSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => settingsInput.parse(input))
  .handler(async ({ data, context }) => {
    await assertSuperAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [before, releaseBefore] = await Promise.all([
      readMaintenanceState(context.supabase),
      supabaseAdmin
        .from("system_maintenance")
        .select("app_version, app_release_notes")
        .eq("id", MAINTENANCE_ROW_ID)
        .single(),
    ]);
    if (releaseBefore.error) throw new Error("Could not read the current system release settings.");
    const now = new Date().toISOString();
    const startedAt = data.maintenanceEnabled
      ? before.maintenance_enabled
        ? before.maintenance_start_time
        : now
      : before.maintenance_start_time;
    const { data: updated, error } = await supabaseAdmin
      .from("system_maintenance")
      .update({
        maintenance_enabled: data.maintenanceEnabled,
        maintenance_message: data.maintenanceMessage?.trim() || null,
        maintenance_start_time: startedAt,
        estimated_completion_time: data.estimatedCompletionTime ?? null,
        maintenance_updated_at: now,
        maintenance_updated_by: context.userId,
        app_version: data.appVersion,
        app_release_notes: data.releaseNotes?.trim() || null,
      })
      .eq("id", MAINTENANCE_ROW_ID)
      .select(
        "maintenance_enabled, maintenance_message, maintenance_start_time, estimated_completion_time, maintenance_updated_at, maintenance_updated_by, app_version, app_release_notes",
      )
      .single();
    if (error) throw new Error(`Could not save maintenance settings: ${error.message}`);

    const { error: auditError } = await supabaseAdmin.from("audit_logs").insert({
      actor_id: context.userId,
      actor_email: (context.claims?.email as string | undefined) ?? null,
      action:
        before.maintenance_enabled !== updated.maintenance_enabled
          ? data.maintenanceEnabled
            ? "system.maintenance_enabled"
            : "system.maintenance_disabled"
          : releaseBefore.data.app_version !== updated.app_version ||
              releaseBefore.data.app_release_notes !== updated.app_release_notes
            ? "system.release_version_updated"
            : "system.maintenance_settings_updated",
      entity_type: "system_maintenance",
      entity_id: MAINTENANCE_ROW_ID,
      previous_value: {
        ...before,
        app_version: releaseBefore.data.app_version,
        app_release_notes: releaseBefore.data.app_release_notes,
      } as never,
      new_value: updated as never,
    });
    if (auditError) {
      console.error("[maintenance] Settings saved, but audit recording failed.", auditError);
      throw new Error("Settings were saved, but the audit entry failed. Contact support.");
    }

    return updated;
  });


export const getDatabaseStorageUsage = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertSuperAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const rpc = supabaseAdmin.rpc.bind(supabaseAdmin) as (
      functionName: string,
    ) => Promise<{ data: unknown; error: { message: string } | null }>;
    const { data, error } = await rpc("get_database_storage_usage");
    if (error) throw new Error(`Could not read live database storage: ${error.message}`);
    const row = Array.isArray(data) ? data[0] : data;
    if (!row || typeof row !== "object") throw new Error("Database storage metrics returned no data.");
    return row as {
      database_name: string;
      used_bytes: number;
      quota_bytes: number;
      used_percent: number;
      remaining_bytes: number;
      measured_at: string;
    };
  });


const featureReleaseInput = z.object({
  featureKey: z.string().trim().min(2).max(120).regex(/^[a-z0-9]+([_-][a-z0-9]+)*$/),
  name: z.string().trim().min(2).max(120),
  routePath: z.string().trim().min(2).max(200)
    .regex(/^\/(?!\/)[a-zA-Z0-9_\-/]+$/)
    .refine(
      (path) => !["/maintenance", "/admin"].includes(path) &&
        !path.startsWith("/maintenance/") && !path.startsWith("/admin/"),
      "Choose a normal module route, not an administration route.",
    ),
  description: z.string().trim().max(500).nullish(),
  status: z.enum(["under_development", "ready", "hidden"]),
  progress: z.number().int().min(0).max(100),
});

export const getDevelopmentFeatureStatus = createServerFn({ method: "GET" }).handler(async () => {
  const db = supabase as unknown as SupabaseClient<any>;
  const { data, error } = await db.rpc("get_public_feature_releases");
  if (error) {
    console.error("[maintenance] Could not read public feature release status.", error);
    return [];
  }
  return data ?? [];
});

export const getFeatureReleaseSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertSuperAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as unknown as SupabaseClient<any>;
    const { data, error } = await db
      .from("system_feature_releases")
      .select("id, feature_key, name, route_path, description, status, progress, updated_at")
      .order("updated_at", { ascending: false });
    if (error) throw new Error("Could not load feature development progress.");
    return data ?? [];
  });

export const saveFeatureRelease = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => featureReleaseInput.parse(input))
  .handler(async ({ data, context }) => {
    await assertSuperAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as unknown as SupabaseClient<any>;
    const now = new Date().toISOString();
    const { data: saved, error } = await db
      .from("system_feature_releases")
      .upsert(
        {
          feature_key: data.featureKey,
          name: data.name,
          route_path: data.routePath,
          description: data.description?.trim() || null,
          status: data.status,
          progress: data.progress,
          updated_by: context.userId,
          updated_at: now,
        },
        { onConflict: "feature_key" },
      )
      .select("id, feature_key, name, route_path, description, status, progress, updated_at")
      .single();
    if (error) {
      if (error.code === "23505") {
        throw new Error("That feature key or route is already registered.");
      }
      throw new Error("Could not publish the feature update.");
    }

    const { error: auditError } = await db.from("audit_logs").insert({
      actor_id: context.userId,
      actor_email: (context.claims?.email as string | undefined) ?? null,
      action: "system.feature_release_updated",
      entity_type: "system_feature_release",
      entity_id: saved.id,
      new_value: saved,
    });
    if (auditError) {
      console.error("[maintenance] Feature update saved but audit recording failed.", auditError);
      throw new Error("Feature update was saved, but its audit entry failed.");
    }
    return saved;
  });


const pageErrorInput = z.object({
  routePath: z.string().trim().min(1).max(200),
  message: z.string().trim().min(1).max(1000),
  stack: z.string().max(6000).nullish(),
});

export const reportSystemPageError = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => pageErrorInput.parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("audit_logs").insert({
      actor_id: context.userId,
      actor_email: (context.claims?.email as string | undefined) ?? null,
      action: "system.page_error",
      entity_type: "system_route",
      entity_id: data.routePath,
      new_value: {
        message: data.message,
        stack: data.stack?.slice(0, 6000) ?? null,
        reported_at: new Date().toISOString(),
      } as never,
    });
    if (error) {
      console.error("[maintenance] Could not record a page error.", error);
      throw new Error("The page error could not be recorded.");
    }
    return { recorded: true };
  });

export const getSystemPageErrors = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertSuperAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("audit_logs")
      .select("id, created_at, actor_email, entity_id, new_value")
      .eq("action", "system.page_error")
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw new Error("Could not load recent page errors.");
    return data ?? [];
  });
