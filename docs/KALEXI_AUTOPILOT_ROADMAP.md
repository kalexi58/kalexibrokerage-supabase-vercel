# Kalexi Autopilot - Foundation and Implementation Roadmap

## Purpose
Build a low-cost, AI-assisted operating layer for Kalexi Brokerage Ltd, integrated with the existing Kalexi System. The system should reduce repetitive work and improve lead acquisition, follow-up discipline, marketing performance and management visibility.

## Existing platform
- Frontend: React 19, TypeScript, TanStack Start/Router, Vite
- Hosting: Vercel
- Database/auth/storage: Supabase
- Existing operational records: properties, website_enquiries, clients, requirements, opportunities, deals, tasks, communications, agents, transactions, finance records, notifications and audit_logs.
- Existing access control: application roles, granular permissions and row-level security.

## Operating principles
1. Existing Kalexi System records remain the source of truth. Do not create a duplicate CRM.
2. AI-generated content is a draft until approved by an authorised person.
3. Advertising campaigns require explicit approval, a daily cap, a monthly cap and a stop condition before launch.
4. AI must never approve property ownership or legal verification, approve or issue payments, move funds, expose owner_price, or disclose restricted client data.
5. All automated actions must have an actor, timestamp, workflow/run reference, outcome and error log.
6. Use server-side secrets only. Never expose service-role keys, provider API keys or n8n credentials in browser code.
7. Use idempotency keys and retries with backoff for external actions. Avoid duplicate enquiries, messages, campaigns and finance records.
8. Provide a global pause switch and per-workflow pause controls.

## Phase 1 - Foundation and lead operations
- Add the Autopilot control centre to the authenticated application.
- Connect a self-hosted or low-cost n8n instance using signed server-to-server webhooks.
- Create a server-side AI gateway with usage logging, rate limits and monthly budget enforcement.
- Implement a website enquiry intake workflow: validate, deduplicate, create/update enquiry, notify authorised staff and log result.
- Add lead assignment and follow-up reminders using existing records.
- Add workflow execution logs and approval queues.

## Phase 2 - Marketing and sales
- Read only approved public property fields.
- Generate ad copy and creative briefs, not automatic public claims.
- Require approval of property, price, audience, budget, duration and destination URL.
- Launch campaigns only after approved Meta Business/Ads API permissions and spending limits exist.
- Capture campaign attribution and connect enquiries to campaign IDs.
- Measure cost per enquiry, qualified lead, inspection and completed deal.

## Phase 3 - Customer and agent operations
- Add WhatsApp Business Platform integration with approved templates and opt-out handling.
- Qualify enquiries and route them to agents based on authorised rules.
- Send reminders and escalate stale leads.
- Produce daily and weekly sales reports.

## Phase 4 - Finance, risk and CEO intelligence
- Read-only financial summaries and reconciliation flags.
- Commission and receivable reminders.
- Risk flags for missing or inconsistent information.
- CEO briefing from verified operational data.
- Human approval remains mandatory for financial and legal decisions.

## Infrastructure and cost controls
- Prefer the existing Supabase and Vercel stack.
- Run n8n on a separate low-cost host; do not run persistent workers inside short-lived serverless functions.
- Use a low-cost model for classification and routine drafting, with a stronger model only for complex tasks.
- Cache safe, non-sensitive reference data and avoid sending full records to the model.
- Enforce request limits, token limits, retry limits, retention limits and hard monthly spend caps.
- Keep advertising spend separate from AI/software operating spend.

## Current milestone
The Autopilot route and navigation are being introduced as a foundation only. No external AI, n8n, Meta Ads or WhatsApp integration is active until credentials, permissions, privacy controls and spending limits are configured and tested.
