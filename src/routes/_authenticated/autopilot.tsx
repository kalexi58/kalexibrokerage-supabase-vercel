import { AppShell } from "@/components/AppShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useSession } from "@/hooks/useSession";
import { supabase } from "@/integrations/supabase/client";
import { allows } from "@/lib/rbac";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Activity,
  ArrowRight,
  Bot,
  Building2,
  CheckCircle2,
  CircleAlert,
  Clock3,
  Megaphone,
  MessageCircle,
  ShieldCheck,
  TrendingUp,
  Users,
  Wallet,
  Workflow,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";

export const Route = createFileRoute("/_authenticated/autopilot")({
  component: () => (
    <AppShell>
      <AutopilotControlCentre />
    </AppShell>
  ),
});

type MetricKey = "properties" | "enquiries" | "deals" | "agents" | "transactions";

const metricDefinitions: {
  key: MetricKey;
  label: string;
  table: MetricKey extends never ? never : "properties" | "website_enquiries" | "deals" | "agents" | "transactions";
  description: string;
  icon: typeof Building2;
}[] = [
  { key: "properties", label: "Property records", table: "properties", description: "Existing property inventory", icon: Building2 },
  { key: "enquiries", label: "Website enquiries", table: "website_enquiries", description: "Customer enquiries captured", icon: MessageCircle },
  { key: "deals", label: "Sales pipeline", table: "deals", description: "Recorded business opportunities", icon: TrendingUp },
  { key: "agents", label: "Agent records", table: "agents", description: "Registered agent records", icon: Users },
  { key: "transactions", label: "Transactions", table: "transactions", description: "Recorded transaction entries", icon: Wallet },
];

const departments = [
  { title: "Marketing & Advertising", description: "Prepare property campaigns, creative variations and performance reports.", icon: Megaphone, phase: "Phase 2", href: "/media" },
  { title: "Sales & Lead Management", description: "Capture enquiries, qualify demand, assign agents and track follow-ups.", icon: TrendingUp, phase: "Phase 1", href: "/website-enquiries" },
  { title: "Customer Reception", description: "Connect website and WhatsApp enquiries to one controlled intake process.", icon: MessageCircle, phase: "Phase 1", href: "/website-enquiries" },
  { title: "Property Intelligence", description: "Use existing listings and requirements for matching and content drafts.", icon: Building2, phase: "Phase 2", href: "/properties" },
  { title: "Agent Operations", description: "Coordinate assignments, reminders, activity and performance.", icon: Users, phase: "Phase 2", href: "/agents" },
  { title: "Finance Monitoring", description: "Summarise cash flow, receivables and commissions without approving payments.", icon: Wallet, phase: "Phase 3", href: "/finance" },
  { title: "Risk & Verification", description: "Flag missing information and inconsistencies for staff review.", icon: ShieldCheck, phase: "Phase 3", href: "/verification" },
  { title: "CEO Intelligence", description: "Bring operational, sales and financial indicators into one management view.", icon: Activity, phase: "Phase 1", href: "/intelligence" },
];

async function getVisibleMetric(table: "properties" | "website_enquiries" | "deals" | "agents" | "transactions") {
  const { count, error } = await supabase.from(table).select("id", { count: "exact", head: true });
  return error ? null : count ?? 0;
}

function AutopilotControlCentre() {
  const { data: session } = useSession();
  const canView = allows(session?.access, "autopilot.view");
  const metricsQuery = useQuery({
    queryKey: ["autopilot-foundation-metrics"],
    enabled: canView,
    staleTime: 60_000,
    queryFn: async () => {
      const values = await Promise.all([
        getVisibleMetric("properties"),
        getVisibleMetric("website_enquiries"),
        getVisibleMetric("deals"),
        getVisibleMetric("agents"),
        getVisibleMetric("transactions"),
      ]);
      return Object.fromEntries(metricDefinitions.map((item, index) => [item.key, values[index]])) as Record<MetricKey, number | null>;
    },
  });

  if (!canView) {
    return (
      <div className="mx-auto max-w-3xl py-12">
        <Card>
          <CardHeader>
            <CardTitle>Autopilot access restricted</CardTitle>
            <CardDescription>Your account does not currently have permission to view AI & Automation. Ask a Super Admin to grant autopilot.view if this access is required.</CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  const metrics = metricsQuery.data;

  return (
    <div className="mx-auto max-w-7xl space-y-6 pb-10">
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#102b50] via-[#174875] to-[#087e83] p-6 text-white shadow-lg sm:p-8">
        <div className="relative z-10 max-w-3xl space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge className="border-white/20 bg-white/10 text-white hover:bg-white/10">Foundation workspace</Badge>
            <Badge className="border-amber-200/30 bg-amber-300/15 text-amber-100 hover:bg-amber-300/15">Integrations not connected</Badge>
          </div>
          <div className="flex items-center gap-3">
            <div className="rounded-xl border border-white/20 bg-white/10 p-3"><Bot className="h-8 w-8" /></div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-100">Kalexi Brokerage Ltd</p>
              <h1 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">Kalexi Autopilot</h1>
            </div>
          </div>
          <p className="max-w-2xl text-sm leading-6 text-blue-50 sm:text-base">
            One controlled operating layer for marketing, customer acquisition, sales, agent coordination and management intelligence.
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <Button asChild className="bg-white text-[#12395e] hover:bg-blue-50">
              <Link to="/website-enquiries">Open sales enquiries <ArrowRight className="ml-2 h-4 w-4" /></Link>
            </Button>
            <Button asChild variant="outline" className="border-white/40 bg-white/5 text-white hover:bg-white/15 hover:text-white">
              <Link to="/properties">Review property inventory</Link>
            </Button>
          </div>
        </div>
        <Bot className="pointer-events-none absolute -bottom-12 -right-8 h-64 w-64 text-white/10" />
      </section>

      <Card className="border-amber-300/60 bg-amber-50/70 dark:bg-amber-950/15">
        <CardContent className="flex gap-3 p-4">
          <CircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-400" />
          <div className="space-y-1">
            <p className="font-semibold">No campaigns or automated messages are running from this module.</p>
            <p className="text-sm text-muted-foreground">This first release is a control-centre foundation. AI, n8n, Meta Ads and WhatsApp credentials have not yet been connected. Advertising must remain approval-based until spending limits, account permissions and tracking are tested.</p>
          </div>
        </CardContent>
      </Card>

      <section className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-xl font-semibold">Kalexi operating snapshot</h2>
            <p className="text-sm text-muted-foreground">Live counts from existing Kalexi records visible to your account.</p>
          </div>
          <Button variant="outline" size="sm" onClick={() => void metricsQuery.refetch()} disabled={metricsQuery.isFetching}>
            <Activity className={`mr-2 h-4 w-4 ${metricsQuery.isFetching ? "animate-pulse" : ""}`} /> Refresh
          </Button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {metricDefinitions.map((item) => {
            const Icon = item.icon;
            const value = metrics?.[item.key];
            return (
              <Card key={item.key}>
                <CardContent className="p-4">
                  <div className="flex items-center justify-between">
                    <div className="rounded-lg bg-primary/10 p-2 text-primary"><Icon className="h-5 w-5" /></div>
                    <Badge variant="outline">Live data</Badge>
                  </div>
                  <p className="mt-4 text-2xl font-bold tabular-nums">
                    {metricsQuery.isLoading ? "…" : value === null || value === undefined ? "Restricted" : value.toLocaleString("en-UG")}
                  </p>
                  <p className="text-sm font-medium">{item.label}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{item.description}</p>
                </CardContent>
              </Card>
            );
          })}
        </div>
        {metricsQuery.isError ? <p className="text-sm text-destructive">Some company indicators could not be loaded. Check your database access and try again.</p> : null}
      </section>

      <section className="space-y-3">
        <div>
          <h2 className="text-xl font-semibold">Automation departments</h2>
          <p className="text-sm text-muted-foreground">One roadmap, connected to the modules Kalexi already uses.</p>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {departments.map((department) => {
            const Icon = department.icon;
            return (
              <Card key={department.title} className="transition-shadow hover:shadow-md">
                <CardContent className="flex gap-3 p-4">
                  <div className="h-fit rounded-xl bg-primary/10 p-3 text-primary"><Icon className="h-5 w-5" /></div>
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-semibold">{department.title}</h3>
                      <Badge variant="secondary">{department.phase}</Badge>
                    </div>
                    <p className="text-sm leading-5 text-muted-foreground">{department.description}</p>
                    <Button asChild variant="link" className="h-auto p-0">
                      <Link to={department.href as never}>Open existing module <ArrowRight className="ml-1 h-3.5 w-3.5" /></Link>
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Workflow className="h-5 w-5 text-primary" /> First automation workflow</CardTitle>
            <CardDescription>Property-to-customer acquisition pipeline</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {[
              ["1", "Approved property selected", "Use existing property records and public-facing fields only."],
              ["2", "Ad drafts generated", "Prepare copy and creative variations for review."],
              ["3", "CEO or authorised manager approves", "Confirm listing, audience, budget and campaign duration."],
              ["4", "Campaign launched and measured", "Track spend, enquiries, inspections and qualified leads."],
              ["5", "Lead routed to sales", "Create or update the enquiry and assign an authorised agent."],
              ["6", "Outcome recorded", "Measure inspection, negotiation and completed transaction."],
            ].map(([number, title, description]) => (
              <div key={number} className="flex gap-3">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">{number}</div>
                <div className="space-y-0.5">
                  <p className="text-sm font-semibold">{title}</p>
                  <p className="text-xs leading-5 text-muted-foreground">{description}</p>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-primary" /> Cost and approval guardrails</CardTitle>
            <CardDescription>Rules to prevent automation from creating avoidable losses.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 text-emerald-600" /><span>Advertising stays off until an authorised person approves the campaign and spending cap.</span></div>
            <div className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 text-emerald-600" /><span>AI drafts content; a person approves public property claims and campaign creatives.</span></div>
            <div className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 text-emerald-600" /><span>Owner price and confidential client information must never enter public ad content.</span></div>
            <div className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 text-emerald-600" /><span>AI may analyse finance records but cannot approve payments or move money.</span></div>
            <div className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 text-emerald-600" /><span>Every automated action must be logged, permission-checked and pausable.</span></div>
            <div className="rounded-lg bg-muted p-3">
              <p className="font-semibold">Budget limit: not configured</p>
              <p className="mt-1 text-xs text-muted-foreground">A hard monthly API cap and separate advertising cap must be set before activation. This page does not assume or authorise a spending amount.</p>
            </div>
          </CardContent>
        </Card>
      </section>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Clock3 className="h-5 w-5 text-primary" /> Integration checklist</CardTitle>
          <CardDescription>Connect each service through server-side secrets. Never paste API keys into this page or a browser field.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          {[
            ["Workflow engine", "n8n instance and signed webhook", "Not connected"],
            ["AI provider", "Server-side model API key and usage cap", "Not connected"],
            ["Meta advertising", "Business app, ad account and approved permissions", "Not connected"],
            ["WhatsApp", "Business Platform number and message templates", "Not connected"],
          ].map(([title, detail, status]) => (
            <div key={title} className="flex items-start justify-between gap-3 rounded-lg border p-3">
              <div><p className="text-sm font-semibold">{title}</p><p className="mt-1 text-xs text-muted-foreground">{detail}</p></div>
              <Badge variant="outline" className="shrink-0">{status}</Badge>
            </div>
          ))}
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4">
        <div><p className="font-semibold">Next milestone: connect the workflow engine</p><p className="text-sm text-muted-foreground">After the foundation is reviewed, connect n8n and implement the first lead intake workflow.</p></div>
        <Badge variant="secondary"><Clock3 className="mr-1 h-3 w-3" /> Setup required</Badge>
      </div>
    </div>
  );
}
