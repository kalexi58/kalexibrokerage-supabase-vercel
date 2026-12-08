# Kalexi public website integration

## Environment

Set these as **server-side Vercel Production and Preview environment variables**. Do not use a `VITE_` prefix.

- `WEBSITE_API_KEY`: the same API key configured by the public website server.
- `WEBSITE_WEBHOOK_SECRET`: the same HMAC webhook secret configured by the public website server.
- `CRON_SECRET`: a random value of at least 16 characters used by Vercel Schedules to authenticate the internal queue worker. Vercel sends it in the Authorization header; do not share it with the public website.

Vercel Schedules runs the worker every 15 minutes (with its documented jitter window), including on Hobby plans. The worker processes up to 20 queued changes per run and applies retry backoff in the database.

The application also requires its existing Supabase variables: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` (or legacy `SUPABASE_SERVICE_ROLE_KEY`), `VITE_SUPABASE_URL`, and `VITE_SUPABASE_PUBLISHABLE_KEY`. The `VITE_` variables are public browser configuration only; never place a secret key in a `VITE_` variable. Do not replace existing Supabase values.

## Enquiry webhook

The static public forms in `public/website/assets/js/main.js` submit to `https://kalexisystem-1.vercel.app/api/contact`. That server-side gateway allows only the public website origins, validates the form, rate-limits it, assigns a stable reference, signs the raw JSON body with `WEBSITE_WEBHOOK_SECRET`, and forwards it to `POST /api/website-inquiry`. The webhook verifies `X-Kalexi-Timestamp`, `X-Kalexi-Signature: sha256=<hex>`, and `Idempotency-Key`. The signature is HMAC-SHA256 of `<timestamp>.<raw body>`. Requests older than five minutes, malformed signatures, oversized bodies, and excessive request rates are rejected. Enquiries are deduplicated by the unique `reference` column. The gateway retries transient network, 429 and 5xx delivery failures up to three times using the same reference. The secret is never present in the browser. After merging, deploy the updated `public/website` files to the existing public website host so its forms use the System gateway.

## Property images

The dedicated public bucket is `kalexi-property-public`. Its public image host is **dtgtwayfdnwtphwgcymb.supabase.co**. Add that exact hostname to the website's `ALLOWED_IMAGE_HOSTS`. Private property evidence remains in its existing private bucket. Only images explicitly marked for public use may be copied to this bucket.

## Publishing and connection test

The server-side property publisher uses `WEBSITE_API_KEY` for the website API. The connection test calls `GET https://kalexibrokerage.com/api/ping`. Publish requests are restricted to verified, available, non-archived System properties and send a strict public-field allowlist. Internal owner details, exact location, documents, internal price and notes are excluded.

## Retry behaviour

Network failures and HTTP 5xx responses are retried with exponential delays (1s, 2s, 4s) before the queue schedules another attempt. HTTP 401/422 validation or authentication failures are recorded and stopped rather than retried indefinitely; 429 responses are retried. Every attempt is recorded in `website_property_sync_log`. A later manual Update or bulk sync retries a failed publish.

## Database

Apply these migrations in order: `20261208150000_secure_public_website_integration.sql`, `20261208153000_website_webhook_rate_limit.sql`, `20261208154500_website_enquiry_permissions.sql`, `20261208160000_website_property_permissions.sql`, and `20261208161500_website_inquiry_reference.sql`. All five migrations are applied to the live Supabase project. The migrations extend `website_enquiries`, add role-scoped access, create database-backed webhook rate limiting and a property sync queue/log, add publication metadata and create the dedicated public image bucket.

## Testing

Use a non-production test listing and a valid website API key. Confirm the webhook with a correctly signed sample, resend the same reference, and verify one database row. Then test bad signature and stale timestamp rejection. Test publish/update/unpublish against a clearly labelled test property and remove the test record afterward. Never run production tests against a real owner's listing.
