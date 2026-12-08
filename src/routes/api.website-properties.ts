import { createFileRoute } from "@tanstack/react-router";

async function authorisedUser(request: Request) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const authorization = request.headers.get("authorization") ?? "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token) return null;
  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !data.user) return null;
  const { data: roles, error: roleError } = await supabaseAdmin.from("user_roles")
    .select("role").eq("user_id", data.user.id);
  if (roleError) return null;
  const allowed = (roles ?? []).some((item) =>
    ["super_admin", "management", "deals_manager"].includes(item.role),
  );
  return allowed ? data.user : null;
}

export const Route = createFileRoute("/api/website-properties")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const user = await authorisedUser(request);
        if (!user) return Response.json({ error: "Not authorised." }, { status: 401 });
        let body: any;
        try { body = await request.json(); } catch {
          return Response.json({ error: "Invalid JSON." }, { status: 400 });
        }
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
