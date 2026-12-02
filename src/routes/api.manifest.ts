import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/manifest")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const db = supabaseAdmin;
          const { data: branding, error } = await db
            .from("company_branding")
            .select("logo_path, primary_color, accent_color, updated_at")
            .eq("id", "default")
            .single();
          if (error) throw error;

          const origin = new URL(request.url).origin;
          let iconUrl = origin + "/favicon.png";
          let iconType = "image/png";
          if (branding.logo_path) {
            iconUrl = db.storage.from("company-branding").getPublicUrl(branding.logo_path).data.publicUrl;
            const extension = branding.logo_path.split(".").pop()?.toLowerCase();
            iconType = extension === "jpg" || extension === "jpeg"
              ? "image/jpeg"
              : extension === "webp" ? "image/webp" : "image/png";
            const versioned = new URL(iconUrl);
            versioned.searchParams.set("v", String(new Date(branding.updated_at).getTime()));
            iconUrl = versioned.toString();
          }

          return Response.json({
            id: "/",
            name: "Kalexi Brokerage System",
            short_name: "Kalexi",
            description: "Kalexi Brokerage Ltd operations and management system.",
            start_url: "/",
            scope: "/",
            display: "standalone",
            orientation: "any",
            background_color: branding.primary_color || "#101b33",
            theme_color: branding.primary_color || "#101b33",
            icons: [\n              { src: iconUrl, sizes: "192x192", type: iconType, purpose: "any" },\n              { src: iconUrl, sizes: "512x512", type: iconType, purpose: "any" },\n            ],
          }, {
            headers: {
              "Content-Type": "application/manifest+json; charset=utf-8",
              "Cache-Control": "public, max-age=60, stale-while-revalidate=300",
            },
          });
        } catch (error) {
          console.error("[Kalexi PWA manifest] Could not load current company app icon.", error);
          return Response.json({
            id: "/",
            name: "Kalexi Brokerage System",
            short_name: "Kalexi",
            start_url: "/",
            scope: "/",
            display: "standalone",
            background_color: "#101b33",
            theme_color: "#101b33",
            icons: [{ src: "/favicon.png", sizes: "any", type: "image/png", purpose: "any" }],
          }, {
            headers: { "Content-Type": "application/manifest+json; charset=utf-8" },
          });
        }
      },
    },
  },
});
