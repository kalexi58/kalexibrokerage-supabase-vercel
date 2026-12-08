import { createFileRoute } from "@tanstack/react-router";

const ALLOWED_ORIGINS = new Set([
  "https://kalexibrokerage.com",
  "https://www.kalexibrokerage.com",
]);
const PUBLIC_IMAGE_BUCKET = "kalexi-property-public";

function publicHeaders(origin: string) {
  const headers = new Headers({
    "Cache-Control": "public, max-age=30, stale-while-revalidate=60",
    "Vary": "Origin",
  });
  if (ALLOWED_ORIGINS.has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Methods", "GET, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Accept");
  }
  return headers;
}

export const Route = createFileRoute("/api/website")({
  server: {
    handlers: {
      OPTIONS: async ({ request }) => {
        const origin = request.headers.get("origin") ?? "";
        if (!ALLOWED_ORIGINS.has(origin)) {
          return new Response(null, { status: 403, headers: publicHeaders(origin) });
        }
        return new Response(null, { status: 204, headers: publicHeaders(origin) });
      },
      GET: async ({ request }) => {
        const origin = request.headers.get("origin") ?? "";
        const headers = publicHeaders(origin);
        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const db = supabaseAdmin as any;
          const url = new URL(request.url);
          const id = url.searchParams.get("id");

          let query = db.from("properties")
            .select("id,property_ref,name,category,district,status,verification_status,asking_price,currency,website_title,website_listing_type,website_property_type,website_area,website_description,website_features,website_price_public,website_price_note,website_bedrooms,website_bathrooms,website_size,website_status,website_synced_at")
            .eq("website_status", "published")
            .eq("verification_status", "verified")
            .eq("status", "available")
            .is("archived_at", null);

          if (id) query = query.eq("id", id);

          const { data, error } = await query.order("website_synced_at", { ascending: false });
          if (error) {
            console.error("[website property feed]", error);
            return Response.json({ error: "Listings unavailable" }, { status: 500, headers });
          }

          const properties = data ?? [];
          const ids = properties.map((item: any) => item.id);
          let photos: any[] = [];
          if (ids.length) {
            const result = await db.from("property_files")
              .select("id,property_id,display_name,website_public_path")
              .eq("category", "photo")
              .eq("public_approved", true)
              .is("archived_at", null)
              .in("property_id", ids);
            if (result.error) {
              console.error("[website property photos]", result.error);
            } else {
              photos = result.data ?? [];
            }
          }

          const listings = properties.map((item: any) => {
            const images = photos
              .filter((photo: any) => photo.property_id === item.id && photo.website_public_path)
              .map((photo: any) => {
                const { data: publicImage } = db.storage
                  .from(PUBLIC_IMAGE_BUCKET)
                  .getPublicUrl(photo.website_public_path);
                return {
                  url: publicImage.publicUrl,
                  caption: photo.display_name || item.website_title || item.name,
                };
              });

            return {
              id: item.id,
              opportunity_ref: item.property_ref,
              title: item.website_title || item.name,
              sector: "Real Estate",
              opportunity_type: item.website_listing_type,
              property_type: item.website_property_type || item.category,
              listing_type: item.website_listing_type,
              location: [item.website_area, item.district].filter(Boolean).join(", "),
              price: item.website_price_public ? item.asking_price : null,
              currency: item.currency || "UGX",
              price_note: item.website_price_note || "Price on request",
              bedrooms: item.website_bedrooms,
              bathrooms: item.website_bathrooms,
              size: item.website_size,
              features: item.website_features || [],
              description: item.website_description,
              availability: item.status,
              images,
            };
          });

          return Response.json({ listings }, { headers });
        } catch (error) {
          console.error("[website property feed]", error);
          return Response.json({ error: "Unable to load listings" }, { status: 500, headers });
        }
      },
    },
  },
});
