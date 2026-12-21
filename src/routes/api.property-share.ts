import { createFileRoute } from "@tanstack/react-router";
import { validAgent } from "@/lib/agent-rules";

export const Route = createFileRoute("/api/property-share")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const auth = request.headers.get("authorization") ?? "";
          if (!auth.startsWith("Bearer ")) return Response.json({ error: "Sign in required." }, { status: 401 });
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { data: claims, error: claimsError } = await supabaseAdmin.auth.getClaims(auth.slice(7));
          const userId = claims?.claims?.sub;
          if (claimsError || !userId) return Response.json({ error: "Your session is invalid." }, { status: 401 });

          const { data: agent, error: agentError } = await supabaseAdmin
            .from("agents").select("id,status,expires_at").eq("user_id", userId).maybeSingle();
          const { data: roles, error: rolesError } = await supabaseAdmin
            .from("user_roles").select("role").eq("user_id", userId);
          const activeAgent = !agentError && !!agent && validAgent(agent.status, agent.expires_at);
          const canManageProperties = !rolesError && (roles ?? []).some((entry) =>
            ["super_admin", "management", "deals_manager"].includes(entry.role),
          );
          if (!activeAgent && !canManageProperties) {
            return Response.json({ error: "An active agent or authorised property manager account is required." }, { status: 403 });
          }

          const body = await request.json() as { propertyId?: string };
          if (!body.propertyId || !/^[0-9a-f-]{36}$/i.test(body.propertyId)) {
            return Response.json({ error: "A valid property is required." }, { status: 400 });
          }
          const { data: property, error: propertyError } = await supabaseAdmin
            .from("properties").select("id").eq("id", body.propertyId)
            .eq("status", "available").eq("verification_status", "verified")
            .is("archived_at", null).maybeSingle();
          if (propertyError || !property) return Response.json({ error: "This property is not available to share." }, { status: 404 });

          const token = crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "");
          const { error: insertError } = await supabaseAdmin.from("property_share_links").insert({
            token, property_id: property.id, created_by: userId,
            expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
          });
          if (insertError) throw insertError;
          return Response.json({ token, expiresInDays: 30 });
        } catch (error) {
          console.error("[property share create]", error);
          return Response.json({ error: "A property viewing link could not be created." }, { status: 500 });
        }
      },
      GET: async ({ request }) => {
        try {
          const token = new URL(request.url).searchParams.get("token") ?? "";
          if (!/^[a-f0-9]{64}$/i.test(token)) return Response.json({ error: "This property link is invalid." }, { status: 404 });
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { data: link, error: linkError } = await supabaseAdmin
            .from("property_share_links").select("property_id,expires_at,revoked_at")
            .eq("token", token).is("revoked_at", null).maybeSingle();
          if (linkError || !link || new Date(link.expires_at).getTime() <= Date.now()) {
            return Response.json({ error: "This property link has expired or been revoked." }, { status: 404 });
          }
          const { data: property, error: propertyError } = await supabaseAdmin
            .from("properties")
            .select("id,property_ref,name,category,description,location,asking_price,currency,bedrooms,bathrooms,rooms,status,verification_status")
            .eq("id", link.property_id).eq("status", "available")
            .eq("verification_status", "verified").is("archived_at", null).maybeSingle();
          if (propertyError || !property) return Response.json({ error: "This property is no longer available." }, { status: 404 });

          const { data: files } = await supabaseAdmin.from("property_files")
            .select("id,display_name,storage_path,mime_type,category")
            .eq("property_id", property.id).is("archived_at", null)
            .in("category", ["photo", "video"]).order("created_at", { ascending: true });
          const media = [];
          for (const file of files ?? []) {
            if (!file.mime_type?.startsWith("image/") && !file.mime_type?.startsWith("video/")) continue;
            const { data: signed, error: signError } = await supabaseAdmin.storage
              .from("property-files").createSignedUrl(file.storage_path, 60 * 60);
            if (!signError && signed) media.push({
              id: file.id, name: file.display_name, mimeType: file.mime_type, url: signed.signedUrl,
            });
          }
          return Response.json({
            property: {
              id: property.id, reference: property.property_ref, name: property.name,
              category: property.category, description: property.description, location: property.location,
              askingPrice: property.asking_price, currency: property.currency,
              bedrooms: property.bedrooms, bathrooms: property.bathrooms, rooms: property.rooms,
            },
            media, expiresAt: link.expires_at,
          }, { headers: { "Cache-Control": "no-store" } });
        } catch (error) {
          console.error("[property share view]", error);
          return Response.json({ error: "This property could not be loaded." }, { status: 500 });
        }
      },
    },
  },
});
