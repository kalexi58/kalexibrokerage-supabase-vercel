import { supabase } from "@/integrations/supabase/client";

export const SECTORS = [
  "Real Estate & Land",
  "Agriculture & Produce",
  "Vehicles & Machinery",
  "Construction & Materials",
  "Logistics & Transport",
  "Energy & Fuel",
  "Finance & Investment",
  "Trade & Commodities",
  "Services & Consultancy",
  "Other",
] as const;

export const CURRENCIES = ["UGX", "USD", "EUR", "GBP", "KES", "TZS"] as const;

export const DEAL_STAGES = [
  "sourced",
  "registered",
  "verified",
  "kyc",
  "risk_check",
  "matched",
  "deal_open",
  "due_diligence",
  "documentation",
  "negotiation",
  "facilitation",
  "transaction",
  "closed",
  "archived",
] as const;

export type DealStage = (typeof DEAL_STAGES)[number];

export const DEAL_STAGE_LABEL: Record<DealStage, string> = {
  sourced: "Sourced",
  registered: "Registered",
  verified: "Verified",
  kyc: "KYC",
  risk_check: "Risk Check",
  matched: "Matched",
  deal_open: "Deal Opened",
  due_diligence: "Due Diligence",
  documentation: "Documentation",
  negotiation: "Negotiation",
  facilitation: "Facilitation",
  transaction: "Transaction",
  closed: "Closed",
  archived: "Archived",
};

export function formatMoney(amount: number | null | undefined, currency = "UGX") {
  if (amount === null || amount === undefined) return "—";
  return `${currency} ${Number(amount).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
}

export function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  return new Date(value).toLocaleDateString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function formatDateTime(value: string | null | undefined) {
  if (!value) return "—";
  return new Date(value).toLocaleString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function titleCase(value: string | null | undefined) {
  if (!value) return "—";
  return value.replace(/[_-]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export type ArchivableTable =
  | "clients" | "client_requirements" | "opportunities" | "deals" | "verifications"
  | "risk_cases" | "research_cases" | "documents" | "document_versions" | "media"
  | "transactions" | "receipts" | "invoices" | "objectives" | "objective_progress"
  | "projects" | "forms" | "form_submissions" | "commissions" | "opportunity_matches"
  | "communications" | "tasks" | "brand_templates" | "property_files" | "companies"
  | "company_investments" | "contacts" | "deal_parties" | "negotiations" | "offers"
  | "strategic_ideas" | "founder_contributions" | "agents";

/** Archive a record. The database trigger stores the pre-archive snapshot and audit trail atomically. */
export async function archiveRecord(input: {
  table: ArchivableTable;
  id: string;
  entityRef?: string | null;
  title?: string | null;
  previousStatus?: string | null;
  reason: string;
  actorId: string;
  actorEmail?: string | null;
}) {
  const now = new Date().toISOString();
  const { error } = await (supabase as any)
    .from(input.table)
    .update({ archived_at: now, archived_by: input.actorId, archive_reason: input.reason })
    .eq("id", input.id)
    .is("archived_at", null)
    .select("id")
    .single();
  if (error) throw error;
}

/** Restore only through the database-enforced 30-day restoration procedure. */
export async function restoreRecord(input: {
  archiveId: string;
  table: ArchivableTable;
  entityId: string;
  restoreStatus?: string;
  reason: string;
  actorId: string;
  actorEmail?: string | null;
}) {
  const { error } = await (supabase as any).rpc("restore_archived_record", {
    _archive_id: input.archiveId,
    _reason: input.reason,
  });
  if (error) throw error;
}
