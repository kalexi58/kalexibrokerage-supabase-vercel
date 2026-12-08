# Kalexi public website integration

## Environment

Set these as **server-side Vercel Production and Preview environment variables**. Do not use a `VITE_` prefix.

- `WEBSITE_API_KEY`: the same API key configured by the public website server.
- `WEBSITE_WEBHOOK_SECRET`: the same HMAC webhook secret configured by the public website server.
- `CRON_SECRET`: a random value of at least 16 characters used by Vercel Schedules to authenticate the internal queue worker. Vercel sends it in the Authorization header; do not share it with the public website.

Vercel Schedules runs the worker every 15 minutes (with its documented jitter window), including on Hobby plans. The worker processes up to 20 queued changes per run and applies retry backoff in the database.\n\nThe application also requires its existing Supabase variables: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SECRET_KEY` (or the existing legacy `SUPABASE_SERVICE_ROLE_KEY`). Do not replace existing Supabase values.

## Enquiry webhook

The website sends `POST /api/website-inquiry` with the raw JSON body and headers `X-Kalexi-Timestamp`, `X-Kalexi-Signature: sha256=<hex>`, and `Idempotency-Key`. The signature is HMAC-SHA256 of `<timestamp>.<raw body>`. Requests older than five minutes, malformed signatures, oversized bodies, and excessive request rates are rejected. Enquiries are deduplicated by the unique `reference` column.

## Property images

The dedicated public bucket is `kalexi-property-public`. Its public image host is **dtgtwayfdnwtphwgcymb.supabase.co**. Add that exact hostname to the website's `ALLOWED_IMAGE_HOSTS`. Private property evidence remains in its existing private bucket. Only images explicitly marked for public use may be copied to this bucket.

## Publishing and connection test

The server-side property publisher uses `WEBSITE_API_KEY` for the website API. The connection test calls `GET https://kalexibrokerage.com/api/ping`. Publish requests are restricted to verified, available, non-archived System properties and send a strict public-field allowlist. Internal owner details, exact location, documents, internal price and notes are excluded.

## Retry behaviour

Network failures are retried with exponential delays (1s, 2s, 4s) before the property is marked failed. HTTP validation/authentication errors are not retried. Every attempt is recorded in `website_property_sync_log`. A later manual Update retries a failed publish.

## Database

Apply the migration in `supabase/migrations/20261208150000_secure_public_website_integration.sql` before enabling the website webhook. The migration extends the existing `website_enquiries` table, creates the sync log/state tables, adds publication metadata and creates the dedicated public image bucket.

## Testing

Use a non-production test listing and a valid website API key. Confirm the webhook with a correctly signed sample, resend the same reference, and verify one database row. Then test bad signature and stale timestamp rejection. Test publish/update/unpublish against a clearly labelled test property and remove the test record afterward. Never run production tests against a real owner's listing.
