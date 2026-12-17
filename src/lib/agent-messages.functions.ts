import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function hasPermission(context: any, permission: "agents.view" | "agents.manage") {
  const { data, error } = await context.supabase.rpc("has_permission", {
    _user_id: context.userId,
    _perm: permission,
  });
  if (error) throw new Error("Could not verify agent messaging permissions.");
  return Boolean(data);
}

/**
 * Resolve a conversation to an active agent user.
 * Agents may access only their own conversation. Staff must have the
 * relevant agent-management permission. The service client is used only
 * after this authorization check, avoiding false RLS failures for agents.
 */
async function resolveAgentOwner(context: any, requestedOwner?: string, write = false) {
  const ownerUserId = requestedOwner ?? context.userId;
  const isSelf = ownerUserId === context.userId;

  if (!isSelf) {
    const permitted = write
      ? await hasPermission(context, "agents.manage")
      : (await hasPermission(context, "agents.view")) ||
        (await hasPermission(context, "agents.manage"));
    if (!permitted) {
      throw new Error("You do not have permission to access this agent conversation.");
    }
  }

  // Use the caller's verified JWT client. This keeps messaging independent
  // of the optional service-role secret and lets database policies enforce
  // ownership for every operation.
  const db = context.supabase;
  const { data: agent, error: agentError } = await db
    .from("agents")
    .select("id, user_id, status, expires_at")
    .eq("user_id", ownerUserId)
    .maybeSingle();

  if (agentError) {
    console.error("[agent messages] Agent lookup failed:", agentError.message, agentError.code);
    throw new Error("The agent account could not be verified.");
  }
  if (
    !agent ||
    String(agent.status).toLowerCase() !== "active" ||
    !agent.expires_at ||
    new Date(agent.expires_at).getTime() <= Date.now()
  ) {
    throw new Error("An active, unexpired agent account is required for messaging.");
  }

  const { data: profile, error: profileError } = await db
    .from("profiles")
    .select("status")
    .eq("id", ownerUserId)
    .maybeSingle();

  if (profileError || !profile || profile.status !== "active") {
    throw new Error("The agent's Kalexi account is not active.");
  }

  return { ownerUserId, db };
}

const ownerSchema = z.string().uuid().optional();

export const listAgentMessages = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ owner: ownerSchema }).parse(input))
  .handler(async ({ data, context }) => {
    const { ownerUserId, db } = await resolveAgentOwner(context, data.owner, false);
    const { data: rows, error } = await db
      .from("agent_messages")
      .select("id, owner_user_id, sender_id, body, attachments, created_at")
      .eq("owner_user_id", ownerUserId)
      .order("created_at", { ascending: true })
      .limit(200);

    if (error) {
      console.error("[agent messages] Conversation read failed:", error.message, error.code);
      throw new Error("Messages could not be loaded.");
    }

    return Promise.all((rows ?? []).map(async (row) => {
      const items = Array.isArray(row.attachments)
        ? row.attachments as { path: string; name: string; type: string }[]
        : [];
      const attachments = await Promise.all(items.map(async (attachment) => {
        const { data: signed, error: signError } = await db.storage
          .from("kalexi-vault")
          .createSignedUrl(attachment.path, 600);
        if (signError) {
          console.error("[agent messages] Attachment signing failed:", signError.message);
        }
        return { ...attachment, url: signed?.signedUrl ?? "" };
      }));
      return { ...row, attachments };
    }));
  });

export const createMessageUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ owner: ownerSchema, name: z.string().trim().min(1).max(150) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { ownerUserId, db } = await resolveAgentOwner(context, data.owner, true);
    const safeName = data.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const path = `agent-messages/${ownerUserId}/${context.userId}/${crypto.randomUUID()}-${safeName}`;
    const { data: slot, error } = await db.storage
      .from("kalexi-vault")
      .createSignedUploadUrl(path);

    if (error || !slot) {
      console.error("[agent messages] Upload token creation failed:", error?.message);
      throw new Error("Could not prepare the message attachment.");
    }
    return { path, token: slot.token };
  });

export const sendAgentMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({
      owner: ownerSchema,
      body: z.string().trim().max(4000).default(""),
      attachments: z.array(z.object({
        path: z.string().max(400),
        name: z.string().max(150),
        type: z.string().max(100),
      })).max(5).default([]),
    }).refine((value) => Boolean(value.body) || (value.attachments?.length ?? 0) > 0, "Add a message or attachment."),
  )
  .handler(async ({ data, context }) => {
    const { ownerUserId, db } = await resolveAgentOwner(context, data.owner, true);

    const safeAttachments = Array.isArray(data.attachments) ? data.attachments : [];
    if (safeAttachments.some((attachment) =>
      !attachment.path.startsWith(`agent-messages/${ownerUserId}/${context.userId}/`) ||
      attachment.path.includes("..")
    )) {
      throw new Error("One or more attachments are not valid for this conversation.");
    }

    const { error } = await db.from("agent_messages").insert({
      owner_user_id: ownerUserId,
      sender_id: context.userId,
      body: data.body,
      attachments: safeAttachments,
    });

    if (error) {
      console.error("[agent messages] Message insert failed:", error.message, error.code);
      throw new Error("Message could not be sent.");
    }
    return { ok: true };
  });
