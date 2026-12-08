# Kalexi public website integration

## Architecture

The Kalexi System is the source of truth. The public website reads the approved property feed from:

`GET https://kalexisystem-1.vercel.app/api/website`

The feed is read-only and returns only properties that are explicitly published, verified, available and not archived. It exposes only the public title, property type, area/district, public description, approved public photos and the asking price only when the property owner/manager has enabled price display. Internal owner details, exact location, documents, private notes and client records are never returned.

The static website pages in `public/website` call this endpoint. The API allows browser requests only from `https://kalexibrokerage.com` and `https://www.kalexibrokerage.com`. Deploy the contents of `public/website` to the public website host after merging this branch. If hosting the static site on Vercel, use `public/website` as the project root directory.

## Environment

Set these as server-side Vercel Production and Preview environment variables. Do not use a `VITE_` prefix.

- `WEBSITE_WEBHOOK_SECRET`: a long random secret used by the System enquiry gateway and its internal HMAC webhook.
- `CRON_SECRET`: a random value of at least 16 characters used by Vercel Schedules to authenticate the internal publication queue worker. Do not share it with the public website.

The application also requires its existing Supabase variables: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` (or legacy `SUPABASE_SERVICE_ROLE_KEY`), `VITE_SUPABASE_URL`, and `VITE_SUPABASE_PUBLISHABLE_KEY`. The `VITE_` variables are public browser configuration only; never place a secret key in a `VITE_` variable. Do not replace existing Supabase values.

## Enquiry delivery

The public contact and Property Watch forms submit to `https://kalexisystem-1.vercel.app/api/contact`. The server gateway allows only the two public website origins, validates the form, applies database-backed rate limiting, assigns a stable reference, signs the request with `WEBSITE_WEBHOOK_SECRET`, and forwards it to `POST /api/website-inquiry`.

The webhook verifies `X-Kalexi-Timestamp`, `X-Kalexi-Signature: sha256=<hex>`, and `Idempotency-Key`. The signature is HMAC-SHA256 of `<timestamp>.<raw body>`. Requests older than five minutes, malformed signatures, oversized bodies and excessive request rates are rejected. Enquiries are deduplicated by their unique reference and stored in `website_enquiries`, where authorized staff can assign, track and update them. The secret is never sent to the browser.

## Property publishing

In the property record, an authorized manager completes the public listing fields, approves individual photos for public use, and publishes the listing. Publishing requires a verified, available and non-archived property. Only approved photos are copied into the dedicated public bucket `kalexi-property-public`; private evidence remains in the existing private bucket.

The public feed reads the live System database, so a published listing appears on the public website without a separate remote copy. Updates to public fields and approved photos are reflected in the feed. The feed immediately excludes a property if it is unverified, sold, leased, rejected or archived. The queue worker reconciles publication status and records sync history.

## Database

The five integration migrations are already applied to the live Supabase project `dtgtwayfdnwtphwgcymb`:

- `20261208150000_secure_public_website_integration.sql`
- `20261208153000_website_webhook_rate_limit.sql`
- `20261208154500_website_enquiry_permissions.sql`
- `20261208160000_website_property_permissions.sql`
- `20261208161500_website_inquiry_reference.sql`

They create/extend the enquiry, publication queue and sync log structures; add role-scoped permissions and database-backed rate limiting; add public listing metadata; and create the dedicated public image bucket.

## Deployment and verification

1. Merge the integration into the System production branch and deploy the System.
2. Set `WEBSITE_WEBHOOK_SECRET` and `CRON_SECRET` in Vercel Production and Preview.
3. Deploy the updated `public/website` files to the host serving `kalexibrokerage.com`.
4. Verify `GET /api/website` from the public website origin.
5. Submit a clearly labelled test enquiry and verify exactly one `website_enquiries` row is created. Repeat the same reference to confirm idempotency; also test an invalid signature and stale timestamp.
6. Publish a clearly labelled test property, verify it appears on the public listing and detail pages, then unpublish it and verify it disappears.

Never test against a real owner's listing or use fake enquiries as production records.
