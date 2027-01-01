import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { MediaGallery } from "@/components/MediaGallery";
import { AppShell, PageHeader } from "@/components/AppShell";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ClientEditor } from "@/components/ClientEditor";
import { useSession } from "@/hooks/useSession";
import { allows } from "@/lib/rbac";
import { StatusPill } from "@/components/records";
import { formatMoney } from "@/lib/records";
import { ClientWorkflowPanel } from "@/components/ClientWorkflowPanel";

export const Route = createFileRoute("/_authenticated/clients/$clientId/")({
  head: () => ({
    meta: [
      { title: "Client Record — Kalexi Brokerage" },
      { name: "description", content: "Complete internal record for a registered Kalexi client." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ClientDetail,
});

function ClientDetail() {
  const { clientId } = useParams({ from: "/_authenticated/clients/$clientId/" });
  const { data: session } = useSession();
  const access = session?.access;

  const client = useQuery({
    queryKey: ["client", clientId],
    queryFn: async () => {
      const { data, error } = await supabase.from("clients").select("*").eq("id", clientId).maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const registrar = useQuery({
    queryKey: ["registrar", client.data?.registered_by],
    enabled: !!client.data?.registered_by,
    queryFn: async () => {
      const { data, error } = await supabase.from("profiles").select("full_name, job_title, department, email, phone").eq("id", client.data!.registered_by!).maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const photo = useQuery({
    queryKey: ["client-photo", client.data?.id, client.data?.photo_path],
    enabled: !!client.data?.photo_path,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from("client-registration-attachments").createSignedUrl(client.data!.photo_path!, 600);
      if (!error && data?.signedUrl) return data.signedUrl;
      const legacy = await supabase.storage.from("client-photos").createSignedUrl(client.data!.photo_path!, 600);
      if (legacy.error) throw error ?? legacy.error;
      return legacy.data.signedUrl;
    },
  });

  const contacts = useQuery({
    queryKey: ["client-contacts", clientId],
    enabled: !!client.data && allows(access, "clients.view"),
    queryFn: async () => {
      const { data, error } = await supabase.from("contacts").select("id, full_name, role, phone, email, notes, status, created_at").eq("client_id", clientId).is("archived_at", null).order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const companies = useQuery({
    queryKey: ["client-companies", clientId],
    enabled: !!client.data && allows(access, "clients.view"),
    queryFn: async () => {
      const { data, error } = await supabase.from("companies").select("id, company_ref, name, registration_number, country, address, directors, representatives, beneficial_owners, notes, status, created_at").eq("client_id", clientId).is("archived_at", null).order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const requirements = useQuery({
    queryKey: ["client-requirements", clientId],
    enabled: !!client.data && allows(access, "requirements.view"),
    queryFn: async () => {
      const { data, error } = await supabase.from("client_requirements").select("id, requirement_ref, sector, title, description, budget_min, budget_max, currency, location, quantity, specifications, deadline, priority, status, created_at").eq("client_id", clientId).is("archived_at", null).order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const opportunityMatches = useQuery({
    queryKey: ["client-opportunity-matches", clientId, requirements.data?.map(item => item.id).join(",")],
    enabled: !!client.data && allows(access, "requirements.view") && Boolean(requirements.data?.length),
    queryFn: async () => {
      const requirementIds = (requirements.data ?? []).map(item => item.id);
      if (!requirementIds.length) return [];
      const { data, error } = await supabase.from("opportunity_matches")
        .select("id, requirement_id, opportunity_id, score, status, created_at, opportunities(opportunity_ref, title, status)")
        .in("requirement_id", requirementIds)
        .is("archived_at", null)
        .order("score", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const propertyMatches = useQuery({
    queryKey: ["client-property-matches", clientId, requirements.data?.map(item => item.id).join(",")],
    enabled: !!client.data && allows(access, "requirements.view") && allows(access, "properties.view") && Boolean(requirements.data?.length),
    queryFn: async () => {
      const requirementIds = (requirements.data ?? []).map(item => item.id);
      if (!requirementIds.length) return [];
      const { data, error } = await (supabase as any).from("property_requirement_matches")
        .select("id, requirement_id, property_id, score, reasons, status, properties(id, property_ref, name, category, location, asking_price, currency, verification_status)")
        .in("requirement_id", requirementIds)
        .order("score", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const websiteEnquiries = useQuery({
    queryKey: ["client-website-enquiries", clientId],
    enabled: !!client.data && allows(access, "website_enquiries.view"),
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("website_enquiries")
        .select("id, reference, service, status, received_at, converted_at")
        .eq("client_id", clientId)
        .order("received_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const communications = useQuery({
    queryKey: ["client-communications", clientId],
    enabled: !!client.data && allows(access, "clients.view"),
    queryFn: async () => {
      const { data, error } = await supabase.from("communications").select("id, channel, subject, body, occurred_at, status, created_by").eq("client_id", clientId).is("archived_at", null).order("occurred_at", { ascending: false }).limit(100);
      if (error) throw error;
      return data ?? [];
    },
  });

  const tasks = useQuery({
    queryKey: ["client-tasks", clientId],
    enabled: !!client.data && allows(access, "tasks.view"),
    queryFn: async () => {
      const { data, error } = await supabase.from("tasks").select("id, title, detail, due_date, status, assigned_to, created_at").eq("client_id", clientId).is("archived_at", null).order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const properties = useQuery({
    queryKey: ["client-properties", clientId],
    enabled: !!client.data && allows(access, "properties.view"),
    queryFn: async () => {
      const { data, error } = await supabase.from("properties").select("id, property_ref, name, category, location, asking_price, currency, status, created_at").eq("client_id", clientId).is("archived_at", null).order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const deals = useQuery({
    queryKey: ["client-deals", clientId],
    enabled: !!client.data && allows(access, "deals.view"),
    queryFn: async () => {
      const { data, error } = await supabase.from("deals").select("id, deal_ref, title, sector, stage, status, value, currency, commission_rate, expected_close, closed_at, close_outcome, notes, created_at").eq("client_id", clientId).is("archived_at", null).order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const verifications = useQuery({
    queryKey: ["client-verifications", clientId],
    enabled: !!client.data && allows(access, "verification.view"),
    queryFn: async () => {
      const { data, error } = await supabase.from("verifications").select("id, case_ref, case_kind, subject, sector, summary, findings, status, officer_id, decided_at, created_at").eq("client_id", clientId).is("archived_at", null).order("created_at", { ascending: false });
      if (error) throw error;
      const rows = data ?? [];
      const officerIds = [...new Set(rows.flatMap((row) => row.officer_id ? [row.officer_id] : []))];
      const officers = officerIds.length
        ? await supabase.from("profiles").select("id,full_name,email").in("id", officerIds)
        : { data: [], error: null };
      if (officers.error) throw officers.error;
      return rows.map((row) => ({ ...row, officer: officers.data?.find((person) => person.id === row.officer_id) ?? null }));
    },
  });

  const risks = useQuery({
    queryKey: ["client-risk-cases", clientId],
    enabled: !!client.data && allows(access, "risk.view"),
    queryFn: async () => {
      const { data, error } = await supabase.from("risk_cases").select("id, case_ref, case_kind, subject_name, description, allegation, verified_finding, resolution, severity, status, closed_at, created_at").eq("client_id", clientId).is("archived_at", null).order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const research = useQuery({
    queryKey: ["client-research", clientId],
    enabled: !!client.data && allows(access, "research.view"),
    queryFn: async () => {
      const { data, error } = await supabase.from("research_cases").select("id, case_ref, subject, research_question, related_party, findings, notes, status, officer_id, decided_at, created_at").eq("client_id", clientId).is("archived_at", null).order("created_at", { ascending: false });
      if (error) throw error;
      const rows = data ?? [];
      const officerIds = [...new Set(rows.flatMap((row) => row.officer_id ? [row.officer_id] : []))];
      const officers = officerIds.length
        ? await supabase.from("profiles").select("id, full_name, email").in("id", officerIds)
        : { data: [], error: null };
      if (officers.error) throw officers.error;
      return rows.map((row) => ({ ...row, officer: officers.data?.find((person) => person.id === row.officer_id) ?? null }));
    },
  });

  const documents = useQuery({
    queryKey: ["client-documents", clientId],
    enabled: !!client.data && allows(access, "documents.view"),
    queryFn: async () => {
      const { data, error } = await supabase.from("documents").select("id, document_ref, title, document_type, storage_path, mime_type, size_bytes, verification_status, confidential, version, status, created_at").eq("parent_type", "clients").eq("parent_id", clientId).is("archived_at", null).order("created_at", { ascending: false });
      if (error) throw error;
      return Promise.all((data ?? []).map(async (item: any) => {
        const { data: signed } = await supabase.storage.from("kalexi-vault").createSignedUrl(item.storage_path, 600);
        return { ...item, signedUrl: signed?.signedUrl ?? null };
      }));
    },
  });

  const registrationFiles = useQuery({
    queryKey: ["client-registration-attachments", client.data?.client_ref],
    enabled: !!client.data && allows(access, "clients.view"),
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("client_registration_attachments").select("id, file_name, file_path, file_type, file_category, uploaded_at").eq("client_ref", client.data!.client_ref).order("uploaded_at", { ascending: false });
      if (error) throw error;
      return Promise.all((data ?? []).map(async (item) => {
        const { data: signed } = await supabase.storage.from("client-registration-attachments").createSignedUrl(item.file_path, 600);
        return { ...item, signedUrl: signed?.signedUrl ?? null };
      }));
    },
  });

  const forms = useQuery({
    queryKey: ["client-forms", clientId],
    enabled: !!client.data && allows(access, "forms.view"),
    queryFn: async () => {
      const { data, error } = await supabase.from("forms").select("id, form_ref, title, purpose, status, opened_at, submitted_at, expires_at, created_at").eq("client_id", clientId).is("archived_at", null).order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const submissions = useQuery({
    queryKey: ["client-form-submissions", clientId],
    enabled: !!client.data && allows(access, "forms.view"),
    queryFn: async () => {
      const { data, error } = await supabase.from("form_submissions").select("id, form_id, answers, submitted_by_name, submitted_internally, review_note, status, created_at").eq("client_id", clientId).is("archived_at", null).order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const transactions = useQuery({
    queryKey: ["client-transactions", clientId],
    enabled: !!client.data && allows(access, "finance.view"),
    queryFn: async () => {
      const { data, error } = await supabase.from("transactions").select("id, transaction_ref, amount, currency, payment_method, payment_reference, purpose, commission_amount, occurred_on, status, created_at").eq("client_id", clientId).is("archived_at", null).order("occurred_on", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const invoices = useQuery({
    queryKey: ["client-invoices", clientId],
    enabled: !!client.data && allows(access, "finance.view"),
    queryFn: async () => {
      const { data, error } = await supabase.from("invoices").select("id, invoice_ref, amount, currency, due_date, narrative, status, created_at").eq("client_id", clientId).is("archived_at", null).order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const audit = useQuery({
    queryKey: ["client-audit", clientId],
    enabled: !!client.data && allows(access, "audit.view"),
    queryFn: async () => {
      const { data, error } = await supabase.from("audit_logs").select("id, actor_email, action, previous_value, new_value, metadata, created_at").eq("entity_type", "client").eq("entity_id", clientId).order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      return data ?? [];
    },
  });

  if (client.isLoading) return <AppShell><div className="rounded-xl border bg-card p-6 text-sm text-muted-foreground">Loading the complete client file…</div></AppShell>;

  if (!client.data) {
    return <AppShell><PageHeader title="Record not found" description="This client record is not available to your account." /><Button asChild variant="outline"><Link to="/clients">Back to client register</Link></Button></AppShell>;
  }

  const c = client.data;
  const fmtDate = (value: string | null | undefined) => value ? new Date(value).toLocaleString() : "—";
  const fmt = (value: unknown) => value === null || value === undefined || value === "" ? "—" : typeof value === "object" ? JSON.stringify(value, null, 2) : String(value);
  const openTasks = (tasks.data ?? []).filter((item) => !["completed", "closed", "cancelled"].includes(item.status.toLowerCase()));
  const overdueTasks = openTasks.filter((item) => item.due_date && new Date(item.due_date + "T23:59:59") < new Date());
  const activeRisks = (risks.data ?? []).filter((item) => !["closed", "resolved"].includes(item.status.toLowerCase()));
  const openVerifications = (verifications.data ?? []).filter((item) => !["closed", "approved", "verified", "completed"].includes(item.status.toLowerCase()));
  const kycVerified = ["verified", "approved", "complete", "completed"].includes(String(c.kyc_status ?? "").toLowerCase());
  const completenessFields = [c.full_name, c.phone, c.email, c.company_name, c.address, c.id_type, c.id_number, c.sector, c.client_type, c.requirement];
  const completeness = Math.round((completenessFields.filter((value) => String(value ?? "").trim().length > 0).length / completenessFields.length) * 100);

  const activeRequirements = (requirements.data ?? []).filter((item) => !["closed", "fulfilled", "cancelled"].includes(item.status.toLowerCase()));
  const activeDeals = (deals.data ?? []).filter((item) => !["closed", "cancelled", "completed"].includes(item.status.toLowerCase()));
  const acceptedMatches = (opportunityMatches.data ?? []).filter((item) => !["rejected", "dismissed", "archived"].includes(String(item.status).toLowerCase()));
  const hasFinancialRecord = Boolean((transactions.data?.length ?? 0) + (invoices.data?.length ?? 0));
  const journeySteps = [
    { title: "Client registered", state: "complete", detail: `Official record ${c.client_ref} created.` },
    { title: "Identity & due diligence", state: kycVerified ? "complete" : openVerifications.length ? "progress" : "attention", detail: kycVerified ? "KYC is marked verified." : openVerifications.length ? `${openVerifications.length} verification case(s) remain open.` : "Identity verification still needs to be recorded." },
    { title: "Requirements captured", state: requirements.isLoading ? "waiting" : requirements.data?.length ? "complete" : "attention", detail: requirements.isLoading ? "Checking the client requirement register." : requirements.data?.length ? `${activeRequirements.length} active requirement(s) linked.` : "Record what the client wants to buy, sell, lease or source." },
    { title: "Matching & property review", state: opportunityMatches.isLoading || propertyMatches.isLoading ? "waiting" : acceptedMatches.length || (propertyMatches.data?.length ?? 0) ? "complete" : requirements.data?.length ? "progress" : "waiting", detail: `${acceptedMatches.length} opportunity match(es) and ${propertyMatches.data?.length ?? 0} property match(es) are linked.` },
    { title: "Negotiation & deal", state: deals.isLoading ? "waiting" : deals.data?.length ? "complete" : requirements.data?.length ? "progress" : "waiting", detail: deals.isLoading ? "Checking the deal pipeline." : deals.data?.length ? `${activeDeals.length} active deal(s) in the pipeline.` : "Create a deal when the client and opportunity are ready for negotiation." },
    { title: "Financial records", state: transactions.isLoading || invoices.isLoading ? "waiting" : hasFinancialRecord ? "complete" : deals.data?.length ? "progress" : "waiting", detail: hasFinancialRecord ? "Client-linked transactions or invoices are recorded." : "Record invoices and payments against the client or deal when applicable." },
  ] as const;
  const nextJourneyStep = journeySteps.find((step) => step.state !== "complete");
  const journeyEvents: { id: string; label: string; detail: string; date: string; href?: string }[] = [];
  for (const item of requirements.data ?? []) journeyEvents.push({ id: `req-${item.id}`, label: "Requirement recorded", detail: `${item.requirement_ref} · ${item.title}`, date: item.created_at, href: `/requirements/${item.id}` });
  for (const item of websiteEnquiries.data ?? []) journeyEvents.push({ id: `enquiry-${item.id}`, label: "Website enquiry received", detail: `${item.reference || "Website enquiry"} · ${item.service || item.status}`, date: item.received_at || item.converted_at || c.created_at });
  for (const item of properties.data ?? []) journeyEvents.push({ id: `property-${item.id}`, label: "Property registered", detail: `${item.property_ref} · ${item.name}`, date: item.created_at, href: `/properties/${item.id}` });
  for (const item of deals.data ?? []) journeyEvents.push({ id: `deal-${item.id}`, label: "Deal opened", detail: `${item.deal_ref} · ${item.title}`, date: item.created_at, href: `/deals/${item.id}` });
  for (const item of communications.data ?? []) journeyEvents.push({ id: `communication-${item.id}`, label: "Client interaction", detail: `${item.channel} · ${item.subject || item.body?.slice(0, 100) || "Client interaction"}`, date: item.occurred_at });
  for (const item of verifications.data ?? []) journeyEvents.push({ id: `verification-${item.id}`, label: "Verification case opened", detail: `${item.case_ref} · ${item.subject}`, date: item.created_at });
  for (const item of transactions.data ?? []) journeyEvents.push({ id: `transaction-${item.id}`, label: "Financial transaction recorded", detail: `${item.transaction_ref} · ${formatMoney(item.amount, item.currency)}`, date: item.created_at });
  for (const item of tasks.data ?? []) journeyEvents.push({ id: `task-${item.id}`, label: "Follow-up task created", detail: item.title, date: item.created_at });
  journeyEvents.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  const assessment: { level: "Attention" | "In progress" | "Recorded"; message: string; detail: string }[] = [];
  if (!kycVerified) assessment.push({ level: "Attention", message: "Identity / KYC is not marked verified", detail: "Review identity information and complete the required verification checks before relying on this client record." });
  if (!risks.isLoading && activeRisks.some((item) => ["high", "critical"].includes(item.severity.toLowerCase()))) assessment.push({ level: "Attention", message: "High-severity risk case remains open", detail: "A risk officer should review the open case and record a documented outcome." });
  if (!tasks.isLoading && overdueTasks.length) assessment.push({ level: "Attention", message: "Overdue client follow-up tasks", detail: `${overdueTasks.length} open task(s) have passed their due date.` });
  if (!verifications.isLoading && openVerifications.length) assessment.push({ level: "In progress", message: "Verification work remains open", detail: `${openVerifications.length} verification case(s) are not yet closed or approved.` });
  if (!registrationFiles.isLoading && !documents.isLoading && !registrationFiles.data?.length && !documents.data?.length) assessment.push({ level: "In progress", message: "No registration or vault documents are linked", detail: "Check whether identification and supporting documents were supplied and attached to the correct client file." });
  if (!requirements.isLoading && !requirements.data?.length) assessment.push({ level: "In progress", message: "No structured requirement has been recorded", detail: "Convert the client's stated requirement into a structured requirement so matching and deal teams can work from consistent information." });
  if (!assessment.length) assessment.push({ level: "Recorded", message: "No outstanding warning is visible in the loaded records", detail: "This is a record-based indicator, not a guarantee that due diligence is complete or that the client is risk-free." });

  const DetailGrid = ({ items }: { items: [string, unknown][] }) => (
    <dl className="grid min-w-0 grid-cols-1 gap-x-6 sm:grid-cols-2 xl:grid-cols-3">
      {items.map(([label, value]) => (
        <div key={label} className="min-w-0 border-b py-3">
          <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
          <dd className="mt-1 break-words text-sm font-medium">{fmt(value)}</dd>
        </div>
      ))}
    </dl>
  );

  const Section = ({ title, description, count, children }: { title: string; description?: string; count?: number | undefined; children: ReactNode }) => (
    <section className="min-w-0 overflow-hidden rounded-xl border bg-card shadow-[var(--shadow-panel)]">
      <header className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-b px-4 py-4 sm:px-5">
        <div className="min-w-0">
          <h2 className="font-display text-base font-semibold">{title}</h2>
          {description ? <p className="mt-1 break-words text-xs text-muted-foreground">{description}</p> : null}
        </div>
        {count !== undefined ? <span className="shrink-0 rounded-full border bg-muted/50 px-2.5 py-1 text-xs font-semibold tabular-nums">{count}</span> : null}
      </header>
      <div className="min-w-0 p-4 sm:p-5">{children}</div>
    </section>
  );

  const Empty = ({ label }: { label: string }) => <p className="rounded-lg border border-dashed px-4 py-5 text-sm text-muted-foreground">{label}</p>;
  const LoadingOrError = ({ query, label }: { query: { isLoading: boolean; isError: boolean }; label: string }) => query.isLoading ? <p className="text-sm text-muted-foreground">Loading {label}…</p> : query.isError ? <p className="text-sm text-destructive">{label} could not be loaded. Check the module permissions and retry.</p> : null;

  return (
    <AppShell>
      <PageHeader
        title={c.full_name}
        description={`${c.client_ref} · ${c.client_type} · ${c.sector}`}
        actions={<div className="flex w-full flex-wrap gap-2 sm:w-auto">{allows(access, "clients.edit") ? <ClientEditor client={c} /> : null}<Button asChild variant="outline"><Link to="/clients/$clientId/acknowledgement" params={{ clientId }}>Registration acknowledgement</Link></Button></div>}
      />


      <ClientWorkflowPanel client={c as any} />

      <Section title="Client journey" description="A single operational view from registration through verification, requirements, matching, negotiation and payment">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {journeySteps.map((step, index) => (
            <div key={step.title} className="flex min-w-0 gap-3 rounded-xl border bg-muted/20 p-3">
              <div className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-bold ${step.state === "complete" ? "bg-emerald-100 text-emerald-700" : step.state === "attention" ? "bg-amber-100 text-amber-800" : step.state === "progress" ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"}`}>
                {step.state === "complete" ? "✓" : index + 1}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold">{step.title}</p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">{step.detail}</p>
                <p className={`mt-2 text-[10px] font-semibold uppercase tracking-wide ${step.state === "complete" ? "text-emerald-700" : step.state === "attention" ? "text-amber-700" : "text-muted-foreground"}`}>
                  {step.state === "complete" ? "Recorded" : step.state === "attention" ? "Action required" : step.state === "progress" ? "In progress" : "Waiting"}
                </p>
              </div>
            </div>
          ))}
        </div>
        {nextJourneyStep ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/20 bg-primary/[0.04] p-4">
            <div><p className="text-[10px] font-semibold uppercase tracking-wide text-primary">Next workflow step</p><p className="mt-1 font-semibold">{nextJourneyStep.title}</p><p className="mt-1 text-xs text-muted-foreground">{nextJourneyStep.detail}</p></div>
            <span className="rounded-full bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary">Continue client journey</span>
          </div>
        ) : null}
      </Section>

      <Section title="Recent client activity" description="A combined timeline of linked records and interactions" count={journeyEvents.length}>
        {!journeyEvents.length ? <Empty label="New client activity will appear here as requirements, properties, deals, tasks and communications are recorded." /> : (
          <div className="space-y-0">
            {journeyEvents.slice(0, 12).map((event, index) => (
              <div key={event.id} className="relative flex gap-3 pb-4 last:pb-0">
                <div className="relative flex w-4 shrink-0 justify-center"><span className="mt-1.5 h-2.5 w-2.5 rounded-full bg-primary"/>{index < Math.min(journeyEvents.length, 12) - 1 ? <span className="absolute top-4 h-full w-px bg-border"/> : null}</div>
                <div className="min-w-0 flex-1 rounded-lg border bg-card px-3 py-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-2"><p className="text-sm font-semibold">{event.href ? <Link to={event.href as any} className="text-primary hover:underline">{event.label}</Link> : event.label}</p><time className="text-[10px] text-muted-foreground">{fmtDate(event.date)}</time></div>
                  <p className="mt-1 break-words text-xs text-muted-foreground">{event.detail}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </Section>

      <div className="mb-5 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ["Profile completeness", `${completeness}%`, "Based on key profile fields"],
          ["KYC status", c.kyc_status ?? "Not set", "Current client record status"],
          ["Open requirements", requirements.data?.filter((item) => !["closed", "fulfilled", "cancelled"].includes(item.status.toLowerCase())).length ?? "—", "Structured client needs"],
          ["Active deals", deals.data?.filter((item) => !["closed", "cancelled", "completed"].includes(item.status.toLowerCase())).length ?? "—", "Deals linked to this client"],
        ].map(([label, value, note]) => (
          <Card key={label} className="min-w-0"><CardContent className="p-4"><p className="label-caps">{label}</p><p className="mt-2 break-words font-display text-2xl font-semibold capitalize">{value}</p><p className="mt-1 text-xs text-muted-foreground">{note}</p></CardContent></Card>
        ))}
      </div>

      <div className="grid min-w-0 grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.3fr)_minmax(280px,0.7fr)]">
        <Section title="Complete client profile" description="Identity, contact, company and registration details">
          <div className="mb-4 flex min-w-0 flex-wrap items-center gap-4">
            {photo.data ? <img src={photo.data} alt={`${c.full_name} profile`} className="h-24 w-24 shrink-0 rounded-xl border object-cover" /> : <div className="grid h-24 w-24 shrink-0 place-items-center rounded-xl border bg-muted text-2xl font-semibold text-muted-foreground">{c.full_name.split(/\s+/).map((part: string) => part[0]).slice(0, 2).join("").toUpperCase()}</div>}
            <div className="min-w-0"><p className="font-display text-lg font-semibold">{c.legal_name || c.full_name}</p><p className="ref-mono break-all text-xs text-muted-foreground">{c.client_ref}</p><div className="mt-2"><StatusPill value={c.status} /></div></div>
          </div>
          {photo.isError ? <p className="mb-3 text-xs text-destructive">The private profile photo could not be loaded.</p> : null}
          <DetailGrid items={[
            ["Client reference", c.client_ref], ["Full name", c.full_name], ["Legal name", c.legal_name],
            ["Client type", c.client_type], ["Sector", c.sector], ["Company", c.company_name],
            ["Phone", c.phone], ["Email", c.email], ["Address", c.address], ["Branch", c.branch],
            ["ID type", c.id_type], ["ID number", c.id_number], ["KYC status", c.kyc_status],
            ["Record status", c.status], ["Registered on", fmtDate(c.created_at)], ["Last updated", fmtDate(c.updated_at)],
            ["Registered by", registrar.data?.full_name], ["Registrar title", registrar.data?.job_title],
            ["Registrar department", registrar.data?.department], ["Registrar email", registrar.data?.email],
            ["Registrar phone", registrar.data?.phone], ["Verification reference", c.verification_ref],
          ]} />
          {c.kyc_details && Object.keys(c.kyc_details).length ? <div className="mt-4 min-w-0"><p className="label-caps">Additional KYC information</p><pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-muted/50 p-3 text-xs">{JSON.stringify(c.kyc_details, null, 2)}</pre></div> : null}
        </Section>

        <div className="min-w-0 space-y-5">
          <Section title="System assessment" description="Rule-based review of information currently recorded">
            <div className="mb-3 flex items-center justify-between gap-3"><span className="text-xs text-muted-foreground">Record completeness</span><strong className="tabular-nums">{completeness}%</strong></div>
            <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${completeness}%` }} /></div>
            <div className="mt-4 space-y-3">
              {assessment.map((item, index) => <div key={index} className="rounded-lg border p-3">
                <div className="flex flex-wrap items-center gap-2"><span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${item.level === "Attention" ? "bg-destructive/10 text-destructive" : item.level === "In progress" ? "bg-amber-500/10 text-amber-700 dark:text-amber-300" : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"}`}>{item.level}</span><strong className="min-w-0 break-words text-sm">{item.message}</strong></div>
                <p className="mt-2 text-xs leading-5 text-muted-foreground">{item.detail}</p>
              </div>)}
            </div>
            <p className="mt-4 border-t pt-3 text-[11px] leading-5 text-muted-foreground">This assessment is generated from available Kalexi records. It is an operational aid, not an automated legal, financial or identity verification decision. Restricted modules may not be included if your role lacks access.</p>
          </Section>

          <Section title="Stated requirement" description="Original requirement supplied during registration">
            <p className="whitespace-pre-wrap break-words text-sm leading-6">{c.requirement || "No requirement was supplied."}</p>
          </Section>

          <Section title="Client case progress" description="Live counts from modules your account can access">
            <div className="grid grid-cols-2 gap-3 text-sm">
              {[
                ["Contacts", contacts.data?.length], ["Requirements", requirements.data?.length],
                ["Open tasks", openTasks.length], ["Verification cases", verifications.data?.length],
                ["Risk cases", risks.data?.length], ["Research files", research.data?.length],
                ["Documents", (documents.data?.length ?? 0) + (registrationFiles.data?.length ?? 0)], ["Communications", communications.data?.length],
              ].map(([label, count]) => <div key={String(label)} className="rounded-lg border bg-muted/25 p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 font-display text-xl font-semibold tabular-nums">{count ?? "—"}</p></div>)}
            </div>
          </Section>
        </div>
      </div>

      <div className="mt-5 space-y-5">
        <Section title="Company affiliations" description="Registered companies, ownership and representatives" count={companies.data?.length}>
          <LoadingOrError query={companies} label="company affiliations" />
          {!companies.isLoading && !companies.isError && !companies.data?.length ? <Empty label="No company affiliation is linked to this client." /> : null}
          <div className="space-y-3">{companies.data?.map((item) => <div key={item.id} className="rounded-lg border p-4"><div className="flex flex-wrap items-center justify-between gap-2"><strong>{item.name}</strong><span className="ref-mono text-xs text-muted-foreground">{item.company_ref}</span></div><DetailGrid items={[["Registration number", item.registration_number], ["Country", item.country], ["Address", item.address], ["Status", item.status], ["Created", fmtDate(item.created_at)]]} />{([["Directors", item.directors], ["Representatives", item.representatives], ["Beneficial owners", item.beneficial_owners], ["Notes", item.notes]] as [string, unknown][]).map(([label, value]) => <div key={String(label)} className="mt-3 min-w-0"><p className="text-xs font-semibold text-muted-foreground">{label}</p><pre className="mt-1 whitespace-pre-wrap break-words text-xs">{fmt(value)}</pre></div>)}</div>)}</div>
        </Section>

        <Section title="Associated contacts" description="People connected to this client" count={contacts.data?.length}>
          <LoadingOrError query={contacts} label="contacts" />
          {!contacts.isLoading && !contacts.isError && !contacts.data?.length ? <Empty label="No additional contacts have been recorded." /> : null}
          <div className="grid min-w-0 gap-3 md:grid-cols-2">{contacts.data?.map((item) => <div key={item.id} className="min-w-0 rounded-lg border p-4"><strong className="break-words">{item.full_name}</strong><p className="mt-1 text-xs text-muted-foreground">{item.role || "Contact"} · {item.status}</p><p className="mt-2 break-words text-sm">{item.phone || "No phone"} · {item.email || "No email"}</p>{item.notes ? <p className="mt-2 whitespace-pre-wrap break-words text-xs text-muted-foreground">{item.notes}</p> : null}</div>)}</div>
        </Section>

        <Section title="Structured requirements" description="Budget, location, specifications and delivery expectations" count={requirements.data?.length}>
          <LoadingOrError query={requirements} label="requirements" />
          {!requirements.isLoading && !requirements.isError && !requirements.data?.length ? <Empty label="No structured requirements linked to this client." /> : null}
          <div className="space-y-3">{requirements.data?.map((item) => <div key={item.id} className="rounded-lg border p-4"><div className="flex flex-wrap items-center justify-between gap-2"><Link to="/requirements/$requirementId" params={{ requirementId: item.id }} className="break-words font-semibold text-primary hover:underline">{item.title}</Link><span className="ref-mono text-xs text-muted-foreground">{item.requirement_ref}</span></div><DetailGrid items={[["Sector", item.sector], ["Budget minimum", item.budget_min === null ? "—" : formatMoney(item.budget_min, item.currency)], ["Budget maximum", item.budget_max === null ? "—" : formatMoney(item.budget_max, item.currency)], ["Location", item.location], ["Quantity", item.quantity], ["Deadline", item.deadline], ["Priority", item.priority], ["Status", item.status]]} />{item.description ? <p className="mt-3 whitespace-pre-wrap break-words text-sm">{item.description}</p> : null}{item.specifications ? <p className="mt-2 whitespace-pre-wrap break-words text-xs text-muted-foreground">{item.specifications}</p> : null}</div>)}</div>
        </Section>

        {allows(access, "properties.view") ? <Section title="Matched registered properties" description="Property listings that fit the client's real-estate requirements" count={propertyMatches.data?.length}>
          <LoadingOrError query={propertyMatches} label="property matches" />
          {!propertyMatches.isLoading && !propertyMatches.isError && !propertyMatches.data?.length ? <Empty label="No registered property matches are linked to this client's requirements yet." /> : null}
          <div className="space-y-2">{propertyMatches.data?.map((match: any) => <div key={match.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
            <div className="min-w-0"><Link to="/properties/$propertyId" params={{ propertyId: match.property_id }} className="font-medium text-primary hover:underline">{match.properties?.name || "Registered property"}</Link><p className="ref-mono text-xs text-muted-foreground">{match.properties?.property_ref} · {match.properties?.category} · {match.properties?.location}</p><p className="mt-1 text-xs text-muted-foreground">{Array.isArray(match.reasons) ? match.reasons.join(" · ") : fmt(match.reasons)}</p></div>
            <div className="flex items-center gap-2"><span className="text-xs font-semibold">{match.score}% match</span><StatusPill value={match.status}/></div>
          </div>)}</div>
        </Section> : null}

        <Section title="Matched opportunities" description="Opportunities suggested from the client's structured requirements" count={opportunityMatches.data?.length}>
          <LoadingOrError query={opportunityMatches} label="opportunity matches" />
          {!opportunityMatches.isLoading && !opportunityMatches.isError && !opportunityMatches.data?.length ? <Empty label="No opportunity matches are recorded yet. Matches are generated when requirements are captured or refreshed." /> : null}
          <div className="space-y-2">{opportunityMatches.data?.map((item: any) => {
            const opportunity = item.opportunities as { opportunity_ref?: string; title?: string; status?: string } | null;
            return <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
              <div className="min-w-0"><Link to="/opportunities/$opportunityId" params={{ opportunityId: item.opportunity_id }} className="font-medium text-primary hover:underline">{opportunity?.title || "Matched opportunity"}</Link><p className="ref-mono text-xs text-muted-foreground">{opportunity?.opportunity_ref || item.opportunity_id}</p><p className="mt-1 text-xs text-muted-foreground">{Array.isArray(item.reasons) ? item.reasons.join(" · ") : fmt(item.reasons)}</p></div>
              <div className="flex items-center gap-2"><span className="text-xs font-semibold tabular-nums">{item.score}% match</span><StatusPill value={item.status}/></div>
            </div>;
          })}</div>
        </Section>

        {allows(access, "properties.view") ? <Section title="Linked properties and assets" description="Property records linked to this client" count={properties.data?.length}>
          <LoadingOrError query={properties} label="properties" />
          {!properties.isLoading && !properties.isError && !properties.data?.length ? <Empty label="No properties are currently linked to this client." /> : null}
          <div className="space-y-2">{properties.data?.map((item) => <div key={item.id} className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-lg border p-3"><div className="min-w-0"><Link to="/properties/$propertyId" params={{ propertyId: item.id }} className="break-words font-medium text-primary hover:underline">{item.name}</Link><p className="ref-mono break-words text-xs text-muted-foreground">{item.property_ref} · {item.category} · {item.location}</p></div><div className="flex shrink-0 items-center gap-2"><span className="text-sm">{item.asking_price === null ? "—" : formatMoney(item.asking_price, item.currency)}</span><StatusPill value={item.status} /></div></div>)}</div>
        </Section> : null}

        <Section title="Deal history" description="Pipeline stage, value and closing information" count={deals.data?.length}>
          <LoadingOrError query={deals} label="deal history" />
          {!deals.isLoading && !deals.isError && !deals.data?.length ? <Empty label="No deals are linked to this client." /> : null}
          <div className="space-y-3">{deals.data?.map((item) => <div key={item.id} className="rounded-lg border p-4"><div className="flex flex-wrap items-center justify-between gap-2"><div className="min-w-0"><Link to="/deals/$dealId" params={{ dealId: item.id }} className="font-semibold text-primary hover:underline">{item.title}</Link><p className="ref-mono text-xs text-muted-foreground">{item.deal_ref}</p></div><StatusPill value={item.status} /></div><DetailGrid items={[["Sector", item.sector], ["Stage", item.stage], ["Value", item.value === null ? "—" : formatMoney(item.value, item.currency)], ["Commission rate", item.commission_rate === null ? "—" : `${item.commission_rate}%`], ["Expected close", item.expected_close], ["Closed at", fmtDate(item.closed_at)], ["Outcome", item.close_outcome]]} />{item.notes ? <p className="mt-2 whitespace-pre-wrap break-words text-xs text-muted-foreground">{item.notes}</p> : null}</div>)}</div>
        </Section>

        <Section title="Verification and KYC cases" description="Due diligence cases and recorded findings" count={verifications.data?.length}>
          <LoadingOrError query={verifications} label="verification cases" />
          {!verifications.isLoading && !verifications.isError && !verifications.data?.length ? <Empty label="No verification cases are linked to this client." /> : null}
          <div className="space-y-3">{verifications.data?.map((item) => <div key={item.id} className="rounded-lg border p-4"><div className="flex flex-wrap items-center justify-between gap-2"><strong>{item.subject}</strong><StatusPill value={item.status} /></div><p className="ref-mono mt-1 text-xs text-muted-foreground">{item.case_ref} · {item.case_kind}</p><DetailGrid items={[["Sector", item.sector], ["Created", fmtDate(item.created_at)], ["Decision date", fmtDate(item.decided_at)]]} />{item.summary ? <p className="mt-2 whitespace-pre-wrap break-words text-sm">{item.summary}</p> : null}{item.findings ? <p className="mt-2 whitespace-pre-wrap break-words text-xs text-muted-foreground">Findings: {item.findings}</p> : null}</div>)}</div>
        </Section>

        <Section title="Risk and investigation history" description="Reported matters, severity and recorded resolutions" count={risks.data?.length}>
          <LoadingOrError query={risks} label="risk cases" />
          {!risks.isLoading && !risks.isError && !risks.data?.length ? <Empty label="No risk cases are linked to this client. Absence of a case is not proof of no risk." /> : null}
          <div className="space-y-3">{risks.data?.map((item) => <div key={item.id} className="rounded-lg border p-4"><div className="flex flex-wrap items-center justify-between gap-2"><strong>{item.case_ref} · {item.subject_name}</strong><div className="flex items-center gap-2"><StatusPill value={item.severity} /><StatusPill value={item.status} /></div></div><p className="mt-2 whitespace-pre-wrap break-words text-sm">{item.description}</p><DetailGrid items={[["Case type", item.case_kind], ["Created", fmtDate(item.created_at)], ["Closed", fmtDate(item.closed_at)]]} />{item.allegation ? <p className="mt-2 text-xs">Allegation: {item.allegation}</p> : null}{item.verified_finding ? <p className="mt-2 whitespace-pre-wrap break-words text-xs">Verified finding: {item.verified_finding}</p> : null}{item.resolution ? <p className="mt-2 whitespace-pre-wrap break-words text-xs">Resolution: {item.resolution}</p> : null}</div>)}</div>
        </Section>

        <Section title="Research and intelligence files" description="Research questions, sources and findings attached to the client" count={research.data?.length}>
          <LoadingOrError query={research} label="research files" />
          {!research.isLoading && !research.isError && !research.data?.length ? <Empty label="No research cases are linked to this client." /> : null}
          <div className="space-y-3">{research.data?.map((item) => <div key={item.id} className="rounded-lg border p-4"><div className="flex flex-wrap items-center justify-between gap-2"><strong>{item.subject}</strong><StatusPill value={item.status} /></div><p className="ref-mono text-xs text-muted-foreground">{item.case_ref} · {fmtDate(item.created_at)}</p>{item.research_question ? <p className="mt-2 whitespace-pre-wrap break-words text-sm">{item.research_question}</p> : null}{item.related_party ? <p className="mt-2 text-xs">Related party: {item.related_party}</p> : null}{item.officer ? <p className="mt-2 text-xs text-muted-foreground">Reviewed by: {item.officer.full_name} · {item.officer.email}</p> : item.officer_id ? <p className="mt-2 text-xs text-muted-foreground">Reviewer ID: {item.officer_id}</p> : null}{item.decided_at ? <p className="text-xs text-muted-foreground">Decision date: {fmtDate(item.decided_at)}</p> : null}{item.findings ? <p className="mt-2 whitespace-pre-wrap break-words text-sm">{item.findings}</p> : null}{item.notes ? <p className="mt-2 whitespace-pre-wrap break-words text-xs text-muted-foreground">{item.notes}</p> : null}</div>)}</div>
        </Section>

        <Section title="Registration attachments" description="Private files uploaded during client registration" count={registrationFiles.data?.length}>
          <LoadingOrError query={registrationFiles} label="registration attachments" />
          {!registrationFiles.isLoading && !registrationFiles.isError && !registrationFiles.data?.length ? <Empty label="No registration attachments were found." /> : null}
          <div className="grid gap-3 sm:grid-cols-2">{registrationFiles.data?.map((item) => <div key={item.id} className="min-w-0 rounded-lg border p-3">
            {item.signedUrl && item.file_type.startsWith("image/") ? <a href={item.signedUrl} target="_blank" rel="noreferrer" className="mb-3 block"><img src={item.signedUrl} alt={item.file_name} className="h-44 w-full rounded-md bg-muted object-contain" /></a> : null}
            <div className="min-w-0"><p className="break-words text-sm font-medium">{item.file_name}</p><p className="text-xs text-muted-foreground">{item.file_category} · {item.file_type} · {fmtDate(item.uploaded_at)}</p></div>
            {item.signedUrl ? <a href={item.signedUrl} target="_blank" rel="noreferrer" className="mt-2 inline-block text-sm font-semibold text-primary hover:underline">Open / download file</a> : <span className="mt-2 block text-xs text-muted-foreground">Private file unavailable</span>}
          </div>)}</div>
        </Section>

        <Section title="Document vault records" description="Documents formally registered against this client" count={documents.data?.length}>
          <LoadingOrError query={documents} label="vault documents" />
          {!documents.isLoading && !documents.isError && !documents.data?.length ? <Empty label="No document-vault records are linked to this client." /> : null}
          <div className="space-y-2">{documents.data?.map((item) => <div key={item.id} className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-lg border p-3"><div className="min-w-0"><p className="break-words text-sm font-medium">{item.title}</p><p className="ref-mono text-xs text-muted-foreground">{item.document_ref} · {item.document_type} · v{item.version}</p><p className="mt-1 text-xs text-muted-foreground">{item.verification_status} · {item.confidential ? "Confidential" : "Standard"} · {fmtDate(item.created_at)}</p></div>{item.signedUrl ? <a href={item.signedUrl} target="_blank" rel="noreferrer" className="text-sm font-semibold text-primary hover:underline">Open file</a> : <span className="text-xs text-muted-foreground">File unavailable</span>}</div>)}</div>
        </Section>

        <Section title="Forms and client submissions" description="Forms issued and answers submitted by or for this client" count={(forms.data?.length ?? 0) + (submissions.data?.length ?? 0)}>
          <LoadingOrError query={forms} label="client forms" /><LoadingOrError query={submissions} label="form submissions" />
          <div className="space-y-2">{forms.data?.map((item) => <div key={item.id} className="rounded-lg border p-3"><div className="flex flex-wrap justify-between gap-2"><strong className="text-sm">{item.title}</strong><StatusPill value={item.status} /></div><p className="ref-mono text-xs text-muted-foreground">{item.form_ref} · created {fmtDate(item.created_at)}</p><p className="mt-1 text-xs text-muted-foreground">Opened: {fmtDate(item.opened_at)} · Submitted: {fmtDate(item.submitted_at)} · Expires: {fmtDate(item.expires_at)}</p>{item.purpose ? <p className="mt-2 text-xs">{item.purpose}</p> : null}</div>)}</div>
          <div className="mt-3 space-y-2">{submissions.data?.map((item) => <div key={item.id} className="rounded-lg border p-3"><div className="flex flex-wrap justify-between gap-2"><strong className="text-sm">{item.submitted_by_name || "Client submission"}</strong><StatusPill value={item.status} /></div><p className="text-xs text-muted-foreground">{fmtDate(item.created_at)} · {item.submitted_internally ? "Entered internally" : "Submitted externally"}</p><pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded bg-muted/40 p-3 text-xs">{JSON.stringify(item.answers, null, 2)}</pre>{item.review_note ? <p className="mt-2 text-xs">Review note: {item.review_note}</p> : null}</div>)}</div>
          {!forms.isLoading && !submissions.isLoading && !forms.data?.length && !submissions.data?.length ? <Empty label="No forms or submissions are linked to this client." /> : null}
        </Section>

        <Section title="Communications and interaction history" description="Calls, emails, meetings and internal notes recorded against the client" count={communications.data?.length}>
          <LoadingOrError query={communications} label="communications" />
          {!communications.isLoading && !communications.isError && !communications.data?.length ? <Empty label="No communications have been logged." /> : null}
          <div className="space-y-2">{communications.data?.map((item) => <div key={item.id} className="rounded-lg border p-3"><div className="flex flex-wrap justify-between gap-2"><strong className="text-sm">{item.subject || item.channel}</strong><span className="text-xs capitalize text-muted-foreground">{item.channel} · {item.status}</span></div><p className="mt-1 text-xs text-muted-foreground">{fmtDate(item.occurred_at)}</p><p className="mt-2 whitespace-pre-wrap break-words text-sm">{item.body}</p></div>)}</div>
        </Section>

        <Section title="Tasks and follow-ups" description="Assigned work and due dates for this client" count={tasks.data?.length}>
          <LoadingOrError query={tasks} label="client tasks" />
          {!tasks.isLoading && !tasks.isError && !tasks.data?.length ? <Empty label="No tasks are linked to this client." /> : null}
          <div className="space-y-2">{tasks.data?.map((item) => <div key={item.id} className="flex min-w-0 flex-wrap items-start justify-between gap-3 rounded-lg border p-3"><div className="min-w-0"><p className="break-words text-sm font-semibold">{item.title}</p>{item.detail ? <p className="mt-1 whitespace-pre-wrap break-words text-xs text-muted-foreground">{item.detail}</p> : null}<p className="mt-1 text-xs text-muted-foreground">Due: {item.due_date || "Not set"} · Assigned: {item.assigned_to || "Unassigned"}</p></div><StatusPill value={item.status} /></div>)}</div>
        </Section>

        <Section title="Financial history" description="Client-linked transactions and invoices. Visible only to finance-authorised users." count={(transactions.data?.length ?? 0) + (invoices.data?.length ?? 0)}>
          <LoadingOrError query={transactions} label="transactions" /><LoadingOrError query={invoices} label="invoices" />
          <div className="space-y-2">{transactions.data?.map((item) => <div key={item.id} className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-lg border p-3"><div className="min-w-0"><p className="text-sm font-semibold">{item.transaction_ref} · {item.purpose}</p><p className="text-xs text-muted-foreground">{item.occurred_on} · {item.payment_method || "Method not recorded"} · {item.payment_reference || "No payment reference"}</p><p className="text-xs text-muted-foreground">Commission: {item.commission_amount === null ? "—" : formatMoney(item.commission_amount, item.currency)}</p></div><div className="flex shrink-0 items-center gap-2"><strong className="text-sm">{formatMoney(item.amount, item.currency)}</strong><StatusPill value={item.status} /></div></div>)}</div>
          <div className="mt-3 space-y-2">{invoices.data?.map((item) => <div key={item.id} className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-lg border p-3"><div className="min-w-0"><p className="text-sm font-semibold">{item.invoice_ref}</p><p className="text-xs text-muted-foreground">{item.narrative || "Invoice"} · Due {item.due_date || "Not set"}</p></div><div className="flex shrink-0 items-center gap-2"><strong className="text-sm">{formatMoney(item.amount, item.currency)}</strong><StatusPill value={item.status} /></div></div>)}</div>
          {!transactions.isLoading && !invoices.isLoading && !transactions.data?.length && !invoices.data?.length ? <Empty label="No transactions or invoices are linked to this client." /> : null}
        </Section>

        {allows(access, "audit.view") ? <Section title="Audit trail" description="Recorded administrative changes for this client" count={audit.data?.length}>
          <LoadingOrError query={audit} label="audit history" />
          {!audit.isLoading && !audit.isError && !audit.data?.length ? <Empty label="No client-specific audit entries were found." /> : null}
          <div className="space-y-2">{audit.data?.map((item) => <div key={item.id} className="rounded-lg border p-3"><div className="flex flex-wrap justify-between gap-2"><strong className="text-sm">{item.action}</strong><span className="text-xs text-muted-foreground">{fmtDate(item.created_at)}</span></div><p className="mt-1 text-xs text-muted-foreground">{item.actor_email || "System actor"}</p>{item.metadata ? <pre className="mt-2 whitespace-pre-wrap break-words text-xs">{fmt(item.metadata)}</pre> : null}{item.previous_value ? <details className="mt-2"><summary className="cursor-pointer text-xs font-semibold">Previous values</summary><pre className="mt-2 whitespace-pre-wrap break-words rounded bg-muted/40 p-2 text-xs">{JSON.stringify(item.previous_value, null, 2)}</pre></details> : null}{item.new_value ? <details className="mt-2"><summary className="cursor-pointer text-xs font-semibold">New values</summary><pre className="mt-2 whitespace-pre-wrap break-words rounded bg-muted/40 p-2 text-xs">{JSON.stringify(item.new_value, null, 2)}</pre></details> : null}</div>)}</div>
        </Section> : null}

        <MediaGallery parentType="clients" parentId={clientId} title="Client photos, videos & media" />
      </div>
    </AppShell>
  );
}
