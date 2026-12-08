import { createHmac, timingSafeEqual } from "node:crypto";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const MAX_BODY_BYTES = 64 * 1024;
const WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 20;
const recentRequests = new Map<string, number[]>();

const inquirySchema = z.object({
  event: z.literal("inquiry.created"),
  reference: z.string().trim().min(4).max(80),
  created_at: z.string().trim().min(10).max(40),
  timezone: z.string().trim().min(1).max(80),
  form: z.enum(["contact", "property-watch"]),
  inquiry_type: z.enum([
    "General business enquiry",
    "Service request",
    "Property enquiry",
    "Partnership enquiry",
    "Other",
  ]),
  service: z.enum([
    "petroleum", "real-estate", "property-watch", "due-diligence",
    "coordination", "investment", "insurance", "other", "",
  ]),
  name: z.string().trim().max(140).default(""),
  email: z.string().trim().email().max(254).or(z.literal("")).default(""),
  phone: z.string().trim().max(40).default(""),
  message: z.string().trim().max(5000).default(""),
  property_ref: z.string().trim().max(80).nullable().optional(),
  details: z.record(z.string(), z.unknown()).default({}),
  source_page: z.string().trim().max(300),
  source: z.literal("kalexibrokerage.com"),
}).strict();

function limited(ip: string, now: number) {
  const recent = (recentRequests.get(ip) ?? []).filter((time) => now - time < WINDOW_MS);
  if (recent.length >= MAX_REQUESTS_PER_WINDOW) return true;
  recent.push(now);
  recentRequests.set(ip, recent);
  return false;
}

function safeText(value: string, max: number) {
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").slice(0, max);
}

export const Route = createFileRoute("/api/website-inquiry")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const secret = process.env.WEBSITE_WEBHOOK_SECRET;
        if (!secret) return Response.json({ error: "Webhook is not configured." }, { status: 503 });

        const timestamp = request.headers.get("X-Kalexi-Timestamp") ?? "";
        const signature = request.headers.get("X-Kalexi-Signature") ?? "";
        const idempotencyKey = request.headers.get("Idempotency-Key") ?? "";
        if (!/^\d{10}$/.test(timestamp) || !/^sha256=[a-f0-9]{64}$/i.test(signature)) {
          return Response.json({ error: "Unauthorized." }, { status: 401 });
        }
        const seconds = Number(timestamp);
        if (!Number.isSafeInteger(seconds) || Math.abs(Date.now() / 1000 - seconds) > 300) {
          return Response.json({ error: "Unauthorized." }, { status: 401 });
        }

        const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
        const ipHash = createHmac("sha256", secret).update(ip).digest("hex");
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: allowed, error: rateLimitError } = await (supabaseAdmin as any).rpc(
          "consume_website_webhook_rate_limit",
          { p_ip_hash: ipHash, p_window_seconds: 60, p_max_requests: 20 },
        );
        if (rateLimitError) return Response.json({ error: "Webhook rate limiter unavailable." }, { status: 503 });
        if (!allowed) return Response.json({ error: "Rate limit exceeded." }, { status: 429 });

        const declaredLength = Number(request.headers.get("content-length") || 0);
        if (declaredLength > MAX_BODY_BYTES) {
          return Response.json({ error: "Request too large." }, { status: 413 });
        }
        const reader = request.body?.getReader();
        if (!reader) return Response.json({ error: "Request body required." }, { status: 400 });
        const chunks: Uint8Array[] = [];
        let totalBytes = 0;
        while (true) {
          const chunk = await reader.read();
          if (chunk.done) break;
          totalBytes += chunk.value.byteLength;
          if (totalBytes > MAX_BODY_BYTES) {
            await reader.cancel();
            return Response.json({ error: "Request too large." }, { status: 413 });
          }
          chunks.push(chunk.value);
        }
        const rawBytes = new Uint8Array(totalBytes);
        let offset = 0;
        for (const chunk of chunks) { rawBytes.set(chunk, offset); offset += chunk.byteLength; }
        let rawBody: string;
        try { rawBody = new TextDecoder("utf-8", { fatal: true }).decode(rawBytes); }
        catch { return Response.json({ error: "Invalid request encoding." }, { status: 400 }); }
        const expected = createHmac("sha256", secret).update(timestamp + "." + rawBody, "utf8").digest();
        const supplied = Buffer.from(signature.slice(7), "hex");
        if (supplied.length !== expected.length || !timingSafeEqual(expected, supplied)) {
          return Response.json({ error: "Unauthorized." }, { status: 401 });
        }

        let parsed: unknown;
        try { parsed = JSON.parse(rawBody); } catch {
          return Response.json({ error: "Invalid JSON." }, { status: 400 });
        }
        const result = inquirySchema.safeParse(parsed);
        if (!result.success || !idempotencyKey || idempotencyKey !== (parsed as any)?.reference) {
          return Response.json({ error: "Invalid enquiry payload." }, { status: 400 });
        }

        const body = result.data;
        let propertyId: string | null = null;
        if (body.property_ref) {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { data } = await supabaseAdmin.from("properties").select("id")
            .eq("id", body.property_ref).maybeSingle();
          propertyId = data?.id ?? null;
        }

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { error } = await (supabaseAdmin as any).from("website_enquiries").upsert({
          reference: body.reference,
          name: safeText(body.name, 140) || "Website visitor",
          email: body.email || null,
          phone: body.phone || null,
          interest: body.service || null,
          message: safeText(body.message, 5000),
          source_page: safeText(body.source_page, 300),
          form: body.form,
          inquiry_type: body.inquiry_type,
          service: body.service || null,
          timezone: body.timezone,
          website_created_at: body.created_at,
          source: body.source,
          property_ref: body.property_ref || null,
          property_id: propertyId,
          details: body.details,
          status: "new",
          received_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }, { onConflict: "reference", ignoreDuplicates: true });

        if (error) return Response.json({ error: "Unable to store enquiry." }, { status: 500 });
        return Response.json({ ok: true }, { status: 200 });
      },
    },
  },
});
