import { createFileRoute } from "@tanstack/react-router";

async function authorisedUser(request: Request, permissions: string[]) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const authorization = request.headers.get("authorization") ?? "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token) return { user: null, error: "Your session has expired. Sign in again." };
  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !data.user) return { user: null, error: "Your session is invalid. Sign in again." };
  for (const permission of permissions) {
    const { data: allowed, error: permissionError } = await (supabaseAdmin as any).rpc(
      "has_permission",
      { _user_id: data.user.id, _perm: permission },
    );
    if (!permissionError && allowed === true) return { user: data.user, error: null };
  }
  return { user: null, error: "Your role needs property verification, property editing, or website listing permission to select public photos." };
}

export const Route = createFileRoute("/api/website-properties")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let body: any;
        try { body = await request.json(); } catch {
          return Response.json({ error: "Invalid JSON." }, { status: 400 });
        }
        const permissionSet =
          body.action === "test_connection" || body.action === "sync_all"
            ? ["website_properties.manage"]
            : body.action === "set_public_image" || body.action === "publish" || body.action === "unpublish"
              ? ["website_properties.manage", "properties.verify", "properties.edit"]
              : ["website_properties.manage"];
        const auth = await authorisedUser(request, permissionSet);
        const user = auth.user;
        if (!user) return Response.json({ error: auth.error }, { status: auth.error?.includes("session") ? 401 : 403 });
        try {
          const {
            publishPropertyToWebsite, syncAllVerifiedProperties,
            testWebsiteConnection, unpublishPropertyFromWebsite,
            setPropertyImagePublicApproval,
          } = await import("@/lib/website-integration.server");
          if (body.action === "test_connection") {
            const result = await testWebsiteConnection(user.id);
            return Response.json({ ok: true, result });
          }
          if (body.action === "publish" && typeof body.propertyId === "string") {
            const result = await publishPropertyToWebsite(body.propertyId, user.id);
            return Response.json({ ok: true, result });
          }
          if (body.action === "unpublish" && typeof body.propertyId === "string") {
            const result = await unpublishPropertyFromWebsite(body.propertyId, user.id);
            return Response.json({ ok: true, result });
          }
          if (body.action === "set_public_image" &&
              typeof body.propertyId === "string" &&
              typeof body.fileId === "string" &&
              typeof body.approved === "boolean") {
            const result = await setPropertyImagePublicApproval(body.propertyId, body.fileId, body.approved);
            return Response.json(result);
          }
          if (body.action === "sync_all") {
            const result = await syncAllVerifiedProperties(user.id);
            return Response.json(result);
          }
          return Response.json({ error: "Unsupported action." }, { status: 400 });
        } catch (error) {
          return Response.json({
            error: error instanceof Error ? error.message : "Website operation failed.",
          }, { status: 422 });
        }
      },
    },
  },
});
