import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/brand-icon")({
  server: {
    handlers: {
      GET: async () => {
        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { data: branding, error } = await supabaseAdmin
            .from("company_branding")
            .select("logo_path")
            .eq("id", "default")
            .single();

          if (!error && branding?.logo_path) {
            const publicUrl = supabaseAdmin.storage
              .from("company-branding")
              .getPublicUrl(branding.logo_path).data.publicUrl;
            return new Response(null, {
              status: 302,
              headers: {
                Location: publicUrl,
                "Cache-Control": "no-store, max-age=0",
              },
            });
          }
        } catch (error) {
          console.error("[Kalexi app icon] Could not load the Branding Center logo.", error);
        }

        return new Response(null, {
          status: 302,
          headers: {
            Location: "/favicon.png",
            "Cache-Control": "no-store, max-age=0",
          },
        });
      },
    },
  },
});
