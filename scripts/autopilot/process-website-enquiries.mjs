const baseUrl = process.env.SUPABASE_URL?.replace(/\/$/, "");
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!baseUrl || !serviceKey) {
  throw new Error("Missing KALEXI Supabase URL or service-role secret in workflow environment.");
}

const headers = {
  apikey: serviceKey,
  Authorization: `Bearer ${serviceKey}`,
  "Content-Type": "application/json",
};

async function rest(table, params = {}, options = {}) {
  const url = new URL(`${baseUrl}/rest/v1/${table}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await fetch(url, {
    method: options.method ?? "GET",
    headers: { ...headers, ...(options.prefer ? { Prefer: options.prefer } : {}) },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const body = await response.text();
  if (!response.ok) {
    throw new Error(`Supabase ${options.method ?? "GET"} ${table} failed (${response.status}): ${body.slice(0, 500)}`);
  }
  return body ? JSON.parse(body) : [];
}

const queued = await rest("autopilot_runs", {
  select: "id,input_summary,created_at",
  workflow_key: "eq.website_enquiry_intake",
  status: "eq.queued",
  order: "created_at.asc",
  limit: "20",
});

if (queued.length === 0) {
  console.log("No queued website enquiries.");
  process.exit(0);
}

const admins = await rest("user_roles", {
  select: "user_id",
  role: "eq.super_admin",
});
const adminIds = [...new Set(admins.map((row) => row.user_id).filter(Boolean))];
if (adminIds.length === 0) {
  throw new Error("No Super Admin accounts are available to receive website enquiry notifications.");
}

const activeProfiles = await rest("profiles", {
  select: "id",
  id: `in.(${adminIds.join(",")})`,
  status: "eq.active",
});
const recipients = [...new Set(activeProfiles.map((row) => row.id))];
if (recipients.length === 0) {
  throw new Error("No active Super Admin profiles are available to receive notifications.");
}

let succeeded = 0;
let failed = 0;

for (const run of queued) {
  const claimed = await rest("autopilot_runs", {
    id: `eq.${run.id}`,
    status: "eq.queued",
  }, {
    method: "PATCH",
    prefer: "return=representation",
    body: { status: "running", started_at: new Date().toISOString(), error_summary: null },
  });

  if (claimed.length === 0) continue;

  try {
    const enquiryId = run.input_summary?.enquiry_id;
    if (!enquiryId) throw new Error("Queue item is missing its enquiry ID.");

    const enquiries = await rest("website_enquiries", {
      select: "id,name,interest,service,reference",
      id: `eq.${enquiryId}`,
      limit: "1",
    });
    const enquiry = enquiries[0];
    if (!enquiry) throw new Error("The linked website enquiry could not be found.");

    const subject = enquiry.name || "A website visitor";
    const interest = enquiry.interest || enquiry.service || "general enquiry";
    const link = `/autopilot?enquiry=${enquiry.id}`;
    let notificationsCreated = 0;

    for (const userId of recipients) {
      const existing = await rest("notifications", {
        select: "id",
        user_id: `eq.${userId}`,
        link: `eq.${link}`,
        limit: "1",
      });

      if (existing.length > 0) continue;

      await rest("notifications", {}, {
        method: "POST",
        prefer: "return=minimal",
        body: {
          user_id: userId,
          title: "New website enquiry received",
          body: `${subject} submitted a ${interest} enquiry. Review it in Kalexi Autopilot.`,
          link,
        },
      });
      notificationsCreated += 1;
    }

    await rest("autopilot_runs", { id: `eq.${run.id}` }, {
      method: "PATCH",
      prefer: "return=minimal",
      body: {
        status: "succeeded",
        completed_at: new Date().toISOString(),
        output_summary: {
          enquiry_id: enquiry.id,
          notifications_created: notificationsCreated,
          recipients: recipients.length,
        },
      },
    });
    succeeded += 1;
  } catch (error) {
    await rest("autopilot_runs", { id: `eq.${run.id}` }, {
      method: "PATCH",
      prefer: "return=minimal",
      body: {
        status: "failed",
        completed_at: new Date().toISOString(),
        error_summary: error instanceof Error ? error.message.slice(0, 1000) : "Unknown workflow error",
      },
    });
    failed += 1;
  }
}

console.log(`Website enquiry intake complete. Succeeded: ${succeeded}; failed: ${failed}; fetched: ${queued.length}.`);
