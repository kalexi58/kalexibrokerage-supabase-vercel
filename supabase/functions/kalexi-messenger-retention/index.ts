import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
Deno.serve(async (req: Request) => {
 if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
 const url = Deno.env.get("SUPABASE_URL");
 const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if (!url || !serviceKey) return Response.json({ error: "Service configuration unavailable" }, { status: 500 });
 const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
 const { data: expired, error } = await admin.from("staff_messages").select("id,attachment_path").lte("expires_at", new Date().toISOString()).limit(500);
 if (error) return Response.json({ error: error.message }, { status: 500 });
 const paths = (expired ?? []).map((m: { attachment_path: string | null }) => m.attachment_path).filter((p: string | null): p is string => !!p);
 for (let i=0; i<paths.length; i+=100) {
  const { error: removeError } = await admin.storage.from("kalexi-messenger").remove(paths.slice(i,i+100));
  if (removeError) return Response.json({ error: removeError.message }, { status: 500 });
 }
 const ids = (expired ?? []).map((m: { id: string }) => m.id);
 if (ids.length) { const { error: deleteError } = await admin.from("staff_messages").delete().in("id",ids); if (deleteError) return Response.json({ error: deleteError.message }, { status: 500 }); }
 return Response.json({ deletedMessages: ids.length, removedFiles: paths.length, checkedAt: new Date().toISOString() });
});