import { timingSafeEqual } from "node:crypto";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/website-sync-worker")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const secret = process.env.WEBSITE_SYNC_CRON_SECRET;
        const auth = request.headers.get("authorization") ?? "";
        const supplied = auth.startsWith("Bearer ") ? Buffer.from(auth.slice(7)) : Buffer.alloc(0);
        const expected = Buffer.from(secret ?? "");
        if (!secret || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
          return Response.json({ error: "Unauthorized." }, { status: 401 });
        }
        try {
          const { processWebsiteSyncQueue } = await import("@/lib/website-integration.server");
          const result = await processWebsiteSyncQueue();
          return Response.json({ ok: true, ...result });
        } catch {
          return Response.json({ error: "Website sync worker failed." }, { status: 500 });
        }
      },
    },
  },
});
