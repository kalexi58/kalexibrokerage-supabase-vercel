import { createHmac } from "node:crypto";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const ALLOWED_ORIGINS = new Set([
  "https://kalexibrokerage.com",
  "https://www.kalexibrokerage.com",
]);
const MAX_BODY_BYTES = 16 * 1024;

const formSchema = z.object({
  form: z.enum(["contact", "property-watch"]),
  reference: z.string().trim().max(80).optional(),
  name: z.string().trim().min(2).max(140),
  email: z.string().trim().email().max(254),
  phone: z.string().trim().max(40).optional().default(""),
  service: z.string().trim().max(40).optional().default(""),
  interest: z.string().trim().max(40).optional().default(""),
  message: z.string().trim().max(5000).optional().default(""),
  details: z.record(z.string(), z.unknown()).optional().default({}),
  source_page: z.string().trim().max(300).optional(),
  website: z.string().max(300).optional().default(""),
  consent: z.union([z.boolean(), z.literal("yes"), z.literal("no")]).optional(),
}).strict();

const SERVICES = new Set([
  "petroleum", "real-estate", "property-watch", "due-diligence",
  "coordination", "investment", "insurance", "other",
]);

function response(request: Request, body: unknown, status = 200) {
  const headers = new Headers({ "Vary": "Origin" });
  const origin = request.headers.get("origin") ?? "";
  if (ALLOWED_ORIGINS.has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Content-Type");
    headers.set("Access-Control-Max-Age", "600");
  }
  return Response.json(body, { status, headers });
}

function clean(value: unknown, max: number) {
  return String(value ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, max);
}

export const Route = createFileRoute("/api/contact")({
  server: {
    handlers: {
      OPTIONS: async ({ request }) => {
        const origin = request.headers.get("origin") ?? "";
        if (!ALLOWED_ORIGINS.has(origin)) return response(request, { error: "Origin not allowed." }, 403);
        return new Response(null, { status: 204, headers: {
          "Access-Control-Allow-Origin": origin,
          "Access-Control-Allow-Methods": "POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
          "Access-Control-Max-Age": "600",
          "Vary": "Origin",
        } });
      },
      POST: async ({ request }) => {
        const origin = request.headers.get("origin") ?? "";
        if (!ALLOWED_ORIGINS.has(origin)) return response(request, { error: "Origin not allowed." }, 403);
        const secret = process.env.WEBSITE_WEBHOOK_SECRET;
        if (!secret) return response(request, { error: "Website enquiry gateway is not configured." }, 503);

        const declaredLength = Number(request.headers.get("content-length") || 0);
        if (declaredLength > MAX_BODY_BYTES) return response(request, { error: "Request too large." }, 413);
        const rawInput = await request.text();
        if (new TextEncoder().encode(rawInput).byteLength > MAX_BODY_BYTES) return response(request, { error: "Request too large." }, 413);

        let input: unknown;
        try { input = JSON.parse(rawInput); } catch {
          return response(request, { error: "Invalid JSON." }, 400);
        }
        const parsed = formSchema.safeParse(input);
        if (!parsed.success) return response(request, { error: "Please check the enquiry fields and try again." }, 400);
        const data = parsed.data;

        // Honeypot submissions are acknowledged without being stored.
        if (data.website.trim()) return response(request, { ok: true }, 200);
        if (data.form === "contact" && data.consent !== true && data.consent !== "yes") {
          return response(request, { error: "Consent is required." }, 400);
        }

        const serviceValue = data.form === "property-watch" ? "property-watch" : (data.service || data.interest || "other");
        const service = SERVICES.has(serviceValue) ? serviceValue : "other";
        const details = data.form === "property-watch" ? {
          property_location: clean(data.details.property_location, 160),
          property_type: clean(data.details.property_type, 100),
          monitoring_service: clean(data.details.monitoring_service, 120),
          additional_information: clean(data.details.additional_information ?? data.details.details, 2000),
        } : {};

        if (data.form === "property-watch" &&
            (!details.property_location || !details.property_type || !details.monitoring_service || !data.phone.trim())) {
          return response(request, { error: "Complete the required Property Watch fields." }, 400);
        }

        const message = data.form === "property-watch"
          ? [
              `Property location: ${details.property_location}`,
              `Property type: ${details.property_type}`,
              `Requested monitoring: ${details.monitoring_service}`,
              details.additional_information ? `Additional information: ${details.additional_information}` : "",
            ].filter(Boolean).join("\n")
          : clean(data.message, 5000);
        if (!message || (data.form === "contact" && message.length < 10)) {
          return response(request, { error: "Please add a little more detail to your enquiry." }, 400);
        }

        const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
        const ipHash = createHmac("sha256", secret).update(ip).digest("hex");
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: allowed, error: rateLimitError } = await (supabaseAdmin as any).rpc(
          "consume_website_webhook_rate_limit",
          { p_ip_hash: ipHash, p_window_seconds: 60, p_max_requests: 20 },
        );
        if (rateLimitError) return response(request, { error: "Enquiry service is temporarily unavailable." }, 503);
        if (!allowed) return response(request, { error: "Too many enquiries. Please try again shortly." }, 429);

        let reference = data.reference;
        if (!reference || !/^KB-\\d{6}-[A-Fa-f0-9-]{8,36}$/.test(reference)) {
          const { data: generatedReference, error: referenceError } = await (supabaseAdmin as any)
            .rpc("create_website_inquiry_reference");
          if (referenceError || !generatedReference) return response(request, { error: "Could not create an enquiry reference." }, 503);
          reference = generatedReference;
        }

        const payload = {
          event: "inquiry.created",
          reference,
          created_at: new Date().toISOString(),
          timezone: "Africa/Kampala",
          form: data.form,
          inquiry_type: data.form === "property-watch"
            ? "Service request"
            : service === "real-estate" ? "Property enquiry" : "General business enquiry",
          service,
          name: clean(data.name, 140),
          email: clean(data.email, 254),
          phone: clean(data.phone, 40),
          message,
          property_ref: null,
          details,
          source_page: data.form === "property-watch" ? "/property-watch" : (data.source_page?.startsWith("/") ? data.source_page.slice(0, 300) : "/contact"),
          source: "kalexibrokerage.com",
        };
        const rawBody = JSON.stringify(payload);
        const timestamp = Math.floor(Date.now() / 1000).toString();
        const signature = createHmac("sha256", secret).update(timestamp + "." + rawBody, "utf8").digest("hex");
        const endpoint = new URL("/api/website-inquiry", request.url);

        let upstream: Response | null = null;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            upstream = await fetch(endpoint, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "X-Kalexi-Timestamp": timestamp,
                "X-Kalexi-Signature": `sha256=${signature}`,
                "Idempotency-Key": reference,
              },
              body: rawBody,
              signal: AbortSignal.timeout(12_000),
            });
            if (upstream.ok || (upstream.status !== 429 && upstream.status < 500)) break;
          } catch {
            upstream = null;
          }
          if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 500 * (2 ** attempt)));
        }
        if (!upstream) return response(request, { error: "Enquiry delivery is temporarily unavailable. Please retry." }, 503);
        const result = await upstream.json().catch(() => ({}));
        if (!upstream.ok || result?.ok !== true) {
          return response(request, { error: "Enquiry delivery is temporarily unavailable. Please retry." }, upstream.status >= 400 ? upstream.status : 503);
        }
        return response(request, { ok: true, reference }, 200);
      },
    },
  },
});
