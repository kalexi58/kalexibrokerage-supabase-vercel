import { AppShell } from "@/components/AppShell";
import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useQuery } from "@tanstack/react-query";
import { getCompanyBranding, getCompanyDocumentSignature } from "@/lib/brand.functions";
import { DocumentExportToolbar } from "@/components/DocumentExportToolbar";
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  BriefcaseBusiness,
  Building2,
  CalendarDays,
  CheckCircle2,
  CircleDollarSign,
  ClipboardList,
  Download,
  Printer,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";

export const Route = createFileRoute("/_authenticated/intelligence")({
  component: () => <AppShell><IntelligenceDashboard /></AppShell>,
});

type Report = {
  id: string;
  report_date: string;
  generated_at: string;
  report_type: string;
  status: string;
  summary: Record<string, any> | null;
  findings: any;
};

function numberValue(value: unknown): number {
  const result = Number(value ?? 0);
  return Number.isFinite(result) ? result : 0;
}

function money(value: unknown, currency = "UGX"): string {
  return new Intl.NumberFormat("en-UG", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
    notation: "compact",
  }).format(numberValue(value));
}

function count(value: unknown): string {
  return new Intl.NumberFormat("en-UG", {
    maximumFractionDigits: 0,
  }).format(numberValue(value));
}

function titleCase(value: string): string {
  return value
    .replace(/_/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function asArray(value: any): any[] {
  return Array.isArray(value) ? value : [];
}

function IntelligenceDashboard() {
  const companyBranding = useQuery({ queryKey: ["company-branding"], queryFn: () => getCompanyBranding({ data: undefined }), staleTime: 60_000 });
  const companySignature = useQuery({ queryKey: ["company-document-signature"], queryFn: () => getCompanyDocumentSignature({ data: undefined }), staleTime: 60_000 });
  const [reports, setReports] = useState<Report[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [analysing, setAnalysing] = useState(false);
  const [selectedPrintReport, setSelectedPrintReport] = useState<Report | null>(null);

  const loadReports = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    else setLoading(true);

    setError("");

    try {
      const { data: sessionData, error: sessionError } =
        await supabase.auth.getSession();

      if (sessionError) throw sessionError;

      if (!sessionData.session) {
        setError(
          "Your session is not available. Sign in to Kalexi Brokerage and reopen Intelligence."
        );
        setReports([]);
        return;
      }

      const { data, error: rpcError } = await supabase.rpc(
        "get_intelligence_reports",
        { p_limit: 50 }
      );

      if (rpcError) throw rpcError;

      setReports((data ?? []) as Report[]);
      setLastUpdated(new Date());
    } catch (e: any) {
      setError(
        e?.message ||
          "Could not load intelligence reports. Check the database connection and report permissions."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  const latestReport = reports[0] ?? null;
  const operationalReport =
    reports.find((report) => report.report_type === "operational_intelligence") ??
    latestReport;
  const trendReport =
    reports.find((report) => report.report_type === "daily_trend_analysis") ?? null;
  const marketReport =
    reports.find((report) => report.report_type === "property_market_intelligence") ?? null;
  const summary = operationalReport?.summary ?? {};
  const marketSummary = marketReport?.summary ?? {};

  const pipeline = asArray(summary["deal_pipeline"]);
  const demand = asArray(summary["sector_location_demand"] ?? summary["demand"]);
  const findings = asArray(operationalReport?.findings);
  const trendFindings = asArray(trendReport?.findings);
  const marketPrices = asArray(marketSummary["property_price_statistics_by_area"]);
  const marketCompletedDeals = asArray(marketSummary["completed_deal_value_statistics_by_area"]);
  const marketSellers = asArray(marketSummary["seller_activity"]);
  const marketSupply = asArray(marketSummary["verified_supply_by_area"]);
  const marketBuyers = asArray(marketSummary["buyer_demand_by_area"]);
  const marketAreas = asArray(marketSummary["area_activity"]);
  const marketMomentum = asArray(marketSummary["observed_area_momentum"]);

  const totalPipelineValue = pipeline.reduce(
    (sum, item) => sum + numberValue(item.total_deal_value),
    0
  );

  const totalOpenRequirements = demand.reduce(
    (sum, item) =>
      sum + numberValue(item.open_requirements ?? item.requirement_count),
    0
  );

  const totalDemandBudget = demand.reduce(
    (sum, item) =>
      sum + numberValue(
        item.maximum_budget_total ?? item.total_maximum_budget
      ),
    0
  );

  const programmes = useMemo(() => {
    const items: {
      title: string;
      priority: "High" | "Medium" | "Opportunity" | "Monitor";
      owner: string;
      evidence: string;
      action: string;
    }[] = [];

    const pendingKyc = numberValue(summary["clients_pending_kyc"]);
    if (pendingKyc > 0) {
      items.push({
        title: "Client verification clearance",
        priority: "High",
        owner: "Verification team",
        evidence: count(pendingKyc) + " client records are awaiting KYC review.",
        action:
          "Assign a verification owner to each pending file, identify missing documents and clear the queue before progressing restricted transactions.",
      });
    }

    const missingCloseDates = numberValue(
      summary["active_deals_missing_expected_close"],
    );
    if (missingCloseDates > 0) {
      items.push({
        title: "Deal closure discipline",
        priority: "Medium",
        owner: "Deals team",
        evidence: count(missingCloseDates) + " active deals have no expected close date.",
        action:
          "Confirm a realistic close date, responsible owner and next action for every active deal, then review overdue milestones weekly.",
      });
    }

    if (totalOpenRequirements > 0) {
      const leadDemand = demand[0];
      const segment = leadDemand
        ? String(leadDemand.sector ?? "unspecified sector") + " in " + String(leadDemand.location ?? "an unspecified location")
        : "the open client requirement queue";
      items.push({
        title: "Demand fulfilment programme",
        priority: "Opportunity",
        owner: "Brokerage team",
        evidence: count(totalOpenRequirements) + " open requirements are recorded, led by " + segment + ".",
        action:
          "Prioritise verified inventory matching the recorded sector, location and budget. Assign each requirement to an owner and track time-to-match.",
      });
    }

    const missingCommission = numberValue(
      summary["non_test_transactions_without_commission"],
    );
    const missingDealLinks = numberValue(
      summary["non_test_transactions_without_deal"],
    );
    if (missingCommission > 0 || missingDealLinks > 0) {
      items.push({
        title: "Transaction record quality",
        priority: "Medium",
        owner: "Finance team",
        evidence: count(missingCommission) + " transactions lack a commission amount and " + count(missingDealLinks) + " are not linked to a deal.",
        action:
          "Reconcile each genuine transaction against its agreement and deal record. Record only verified commission values and document transactions that legitimately sit outside a deal.",
      });
    }

    if (!items.length) {
      items.push({
        title: "Maintain operational discipline",
        priority: "Monitor",
        owner: "Management",
        evidence:
          "The latest operational report returned no active programme triggers.",
        action:
          "Continue daily data capture and review the historical trend panel for new changes or emerging exceptions.",
      });
    }

    return items;
  }, [summary, totalOpenRequirements, demand]);

  const criticalFindings = findings.filter(
    (item) =>
      String(item.severity ?? "").toLowerCase() === "high" ||
      String(item.severity ?? "").toLowerCase() === "critical"
  ).length;

  const metrics = [
    {
      label: "Total clients",
      value: count(summary["clients_total"]),
      icon: Users,
      note: "Recorded client accounts",
    },
    {
      label: "Active deals",
      value: count(summary["active_deals"]),
      icon: BriefcaseBusiness,
      note: "Deals currently in progress",
    },
    {
      label: "Open requirements",
      value: count(summary["open_requirements"] ?? totalOpenRequirements),
      icon: ClipboardList,
      note: "Unfulfilled client demand",
    },
    {
      label: "Pipeline value",
      value: money(totalPipelineValue),
      icon: CircleDollarSign,
      note: "Value recorded in deal pipeline",
    },
    {
      label: "KYC pending",
      value: count(summary["clients_pending_kyc"]),
      icon: ShieldCheck,
      note: "Clients needing compliance review",
    },
    {
      label: "High-risk findings",
      value: count(criticalFindings),
      icon: AlertTriangle,
      note: "High or critical report findings",
    },
  ];

  const maxPipeline = Math.max(
    1,
    ...pipeline.map((item) => numberValue(item.total_deal_value))
  );

  const reportRows = useMemo(() => reports, [reports]);

  function exportReport() {
    const payload = {
      exported_at: new Date().toISOString(),
      latest_report: latestReport,
      report_history: reports,
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `kalexi-intelligence-${new Date()
      .toISOString()
      .slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function runLearningCycle() {
    setAnalysing(true);
    setError("");
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      if (!sessionData.session) {
        throw new Error("Sign in to Kalexi before running the learning cycle.");
      }
      const { error: analysisError } = await supabase.rpc("run_intelligence_learning_cycle");
      if (analysisError) throw analysisError;
      await loadReports(true);
    } catch (e: any) {
      setError(
        e?.message ||
          "The learning cycle could not be completed. Check your research permissions and database connection.",
      );
    } finally {
      setAnalysing(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[1600px] min-w-0 space-y-5 bg-slate-50 p-0 text-slate-900">
      <style>{`@media print { body * { visibility: hidden !important; } .intelligence-print-root, .intelligence-print-root * { visibility: visible !important; } .intelligence-print-root { display: block !important; position: absolute !important; inset: 0 !important; width: 100% !important; padding: 28px !important; background: #fff !important; color: #102a43 !important; } }`}</style>
      <header className="relative isolate flex flex-col justify-between gap-5 overflow-hidden rounded-3xl border border-[#24566b] bg-gradient-to-br from-[#0b2036] via-[#123e55] to-[#087b80] p-6 text-white shadow-[0_20px_55px_rgba(8,47,73,0.22)] sm:p-8 lg:flex-row lg:items-center">
        <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-28 h-80 w-80 rounded-full border border-cyan-100/20 bg-cyan-200/5 animate-[spin_52s_linear_infinite]" />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-32 right-1/4 h-72 w-72 rounded-full border border-teal-100/20 bg-teal-200/10 blur-sm animate-pulse" />
        <div className="relative z-10 min-w-0">
          <div className="mb-2 flex items-center gap-2 text-sm font-medium text-cyan-200">
            <Activity color="#0891B2" strokeWidth={2.2} size={17} />
            KALEXI BROKERAGE OPERATING SYSTEM
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Intelligence & Analytics
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-200">
            Business performance, deal pipeline, market demand, compliance
            risks and intelligence reporting in one place.
          </p>
        </div>

        <div className="relative z-10 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void runLearningCycle()}
            disabled={loading || refreshing || analysing}
            className="inline-flex items-center gap-2 rounded-xl border border-cyan-100/20 bg-cyan-300 px-4 py-2.5 text-sm font-bold text-[#092c3d] shadow-lg shadow-black/10 transition hover:-translate-y-0.5 hover:bg-cyan-200 disabled:opacity-50"
          >
            <Sparkles size={16} className={analysing ? "animate-pulse" : ""} />
            {analysing ? "Learning…" : "Run learning cycle"}
          </button>
          <button
            type="button"
            onClick={() => void loadReports(true)}
            disabled={loading || refreshing}
            className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white shadow-sm backdrop-blur hover:bg-white/20 disabled:opacity-50"
          >
            <RefreshCw
              size={16}
              className={refreshing ? "animate-spin" : ""}
            />
            Refresh
          </button>
          <button
            type="button"
            onClick={exportReport}
            disabled={!reports.length}
            className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white backdrop-blur hover:bg-white/20 disabled:opacity-50"
          >
            <Download size={16} />
            Export JSON
          </button>
        </div>
      </header>

      {error && (
        <section
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 shrink-0" size={19} />
            <div>
              <p className="font-semibold">Intelligence data unavailable</p>
              <p className="mt-1 break-words">{error}</p>
              <p className="mt-2">
                Check the Supabase connection, sign-in session, and the
                get_intelligence_reports database function.
              </p>
            </div>
          </div>
        </section>
      )}

      <section className="flex flex-col justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-blue-50 p-3 text-blue-700">
            <BarChart3 size={22} />
          </div>
          <div>
            <p className="font-semibold">Business intelligence overview</p>
            <p className="text-sm text-slate-500">
              {latestReport
                ? `Latest report: ${latestReport.report_type.replace(/_/g, " ")}`
                : "Waiting for the first intelligence report"}
            </p>
          </div>
        </div>
        <div className="text-sm text-slate-500">
          <span className="inline-flex items-center gap-2">
            <span
              className={`h-2 w-2 rounded-full ${
                latestReport ? "bg-emerald-500" : "bg-amber-500"
              }`}
            />
            {latestReport ? "Report loaded" : "No report loaded"}
          </span>
          <p className="mt-1">
            Updated{" "}
            {lastUpdated
              ? lastUpdated.toLocaleString()
              : "not yet"}
          </p>
        </div>
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold">Key business metrics</h2>
          <span className="text-xs text-slate-500">
            Source: latest operational report
          </span>
        </div>

        {loading ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }).map((_, index) => (
              <div
                key={index}
                className="h-32 animate-pulse rounded-2xl bg-slate-200"
              />
            ))}
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {metrics.map((metric) => {
              const Icon = metric.icon;
              return (
                <article
                  key={metric.label}
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium text-slate-500">
                        {metric.label}
                      </p>
                      <p className="mt-3 break-words text-2xl font-bold tracking-tight">
                        {metric.value}
                      </p>
                    </div>
                    <div className="rounded-xl bg-blue-50 p-3 text-blue-700">
                      <Icon size={21} />
                    </div>
                  </div>
                  <p className="mt-3 text-xs text-slate-500">
                    {metric.note}
                  </p>
                </article>
              );
            })}
          </div>
        )}
      </section>


      <section className="overflow-hidden rounded-3xl border border-[#d9e7ec] bg-white shadow-[0_16px_45px_rgba(15,57,77,0.08)]">
        <div className="flex flex-col justify-between gap-4 bg-gradient-to-r from-[#eff8fa] via-white to-[#eef8f5] p-5 sm:flex-row sm:items-center sm:p-6">
          <div>
            <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-teal-200 bg-white px-3 py-1 text-[11px] font-bold uppercase tracking-[0.16em] text-teal-800">
              <Building2 size={13} /> Market intelligence
            </div>
            <h2 className="text-xl font-bold tracking-tight text-[#12364b]">Property supply, buyer demand and district activity</h2>
            <p className="mt-1 max-w-3xl text-sm text-slate-600">Analysis from verified Kalexi listings, recorded seller activity and open buyer requirements. These figures describe company records, not Uganda's entire property market.</p>
          </div>
          <span className="inline-flex w-fit items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 shadow-sm">
            <span className={marketReport ? "h-2 w-2 rounded-full bg-emerald-500" : "h-2 w-2 rounded-full bg-amber-500"} />
            {marketReport ? "Market report loaded" : "Awaiting first market analysis"}
          </span>
        </div>

        <div className="grid gap-3 border-y border-slate-100 bg-[#f8fbfc] p-4 sm:grid-cols-2 xl:grid-cols-4 sm:p-5">
          {[
            {label:"Verified property listings",value:count(marketSummary["verified_property_listings"]),note:"Active property records"},
            {label:"Listings with asking prices",value:count(marketSummary["priced_verified_property_listings"]),note:"Used for price ranges"},
            {label:"Verified supply opportunities",value:count(marketSummary["verified_supply_opportunities"]),note:"Supply and sale records"},
            {label:"Open buyer requirements",value:count(marketSummary["open_buyer_requirements"]),note:"Land and real-estate demand"}
          ].map((item)=>(
            <article key={item.label} className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm transition duration-300 hover:-translate-y-0.5 hover:shadow-md">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{item.label}</p>
              <p className="mt-3 text-3xl font-bold tracking-tight text-[#12364b]">{item.value}</p>
              <p className="mt-1 text-xs text-slate-500">{item.note}</p>
            </article>
          ))}
        </div>

        {marketReport ? (
          <div className="grid gap-5 p-5 xl:grid-cols-2 sm:p-6">
            <article className="min-w-0 rounded-2xl border border-slate-200 p-4 sm:p-5">
              <div className="mb-4">
                <h3 className="font-bold text-[#12364b]">Asking prices by district / area</h3>
                <p className="text-xs text-slate-500">Verified listings only, grouped by currency</p>
              </div>
              {marketPrices.length ? (
                <div className="space-y-3">
                  {marketPrices.map((item,index)=>(
                    <div key={String(item.location)+String(item.currency)+index} className="rounded-xl bg-slate-50 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-semibold text-slate-800">{item.location}</p>
                        <span className="text-xs text-slate-500">{count(item.priced_listing_count)} priced records · {item.currency}</span>
                      </div>
                      <div className="mt-3 grid grid-cols-3 gap-2">
                        <div><p className="text-[10px] uppercase text-slate-500">Lowest</p><p className="mt-1 text-sm font-bold">{money(item.lowest_asking_price,item.currency)}</p></div>
                        <div><p className="text-[10px] uppercase text-slate-500">Average</p><p className="mt-1 text-sm font-bold text-teal-800">{money(item.average_asking_price,item.currency)}</p></div>
                        <div><p className="text-[10px] uppercase text-slate-500">Highest</p><p className="mt-1 text-sm font-bold">{money(item.highest_asking_price,item.currency)}</p></div>
                      </div>
                      <p className="mt-2 text-[11px] text-slate-500">Confidence: {item.sample_confidence} · {count(item.seller_count)} recorded sellers</p>
                    </div>
                  ))}
                </div>
              ) : <EmptyState text="No verified, priced property listings are available yet." />}
            </article>

            <article className="min-w-0 rounded-2xl border border-slate-200 p-4 sm:p-5">
              <div className="mb-4">
                <h3 className="font-bold text-[#12364b]">Completed deal values</h3>
                <p className="text-xs text-slate-500">Closed deals with a completed outcome and linked property area</p>
              </div>
              {marketCompletedDeals.length ? (
                <div className="space-y-3">
                  {marketCompletedDeals.map((item,index)=>(
                    <div key={String(item.location)+String(item.currency)+index} className="rounded-xl border border-emerald-100 bg-emerald-50/50 p-4">
                      <div className="flex items-center justify-between gap-2"><p className="font-semibold">{item.location}</p><span className="text-xs text-slate-500">{count(item.completed_deal_count)} completed deals</span></div>
                      <div className="mt-3 grid grid-cols-3 gap-2">
                        <div><p className="text-[10px] uppercase text-slate-500">Lowest</p><p className="mt-1 text-sm font-bold">{money(item.lowest_completed_deal_value,item.currency)}</p></div>
                        <div><p className="text-[10px] uppercase text-slate-500">Average</p><p className="mt-1 text-sm font-bold text-emerald-800">{money(item.average_completed_deal_value,item.currency)}</p></div>
                        <div><p className="text-[10px] uppercase text-slate-500">Highest</p><p className="mt-1 text-sm font-bold">{money(item.highest_completed_deal_value,item.currency)}</p></div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : <EmptyState text="No completed deals with a verified closing outcome and linked area are available. Asking prices are shown separately above." />}
            </article>

            <article className="min-w-0 rounded-2xl border border-slate-200 p-4 sm:p-5">
              <div className="mb-4">
                <h3 className="font-bold text-[#12364b]">Buyer demand by district / area</h3>
                <p className="text-xs text-slate-500">Open land and real-estate requirements with recorded budgets</p>
              </div>
              {marketBuyers.length ? (
                <div className="space-y-3">
                  {marketBuyers.map((item,index)=>(
                    <div key={String(item.location)+String(item.currency)+index} className="rounded-xl border border-emerald-100 bg-emerald-50/50 p-4">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-semibold text-slate-800">{item.location}</p>
                        <span className="rounded-full bg-white px-2.5 py-1 text-xs font-bold text-emerald-800">{count(item.open_buyer_requirements)} buyers</span>
                      </div>
                      <p className="mt-3 text-xs text-slate-500">Recorded budget range</p>
                      <p className="text-sm font-bold">{money(item.lowest_minimum_budget,item.currency)} – {money(item.highest_maximum_budget,item.currency)}</p>
                      <p className="mt-1 text-xs text-slate-500">Average budget ceiling: {money(item.average_maximum_budget,item.currency)}</p>
                    </div>
                  ))}
                </div>
              ) : <EmptyState text="No open real-estate or land buyer requirements were found." />}
            </article>

            <article className="min-w-0 rounded-2xl border border-slate-200 p-4 sm:p-5">
              <div className="mb-4">
                <h3 className="font-bold text-[#12364b]">Seller activity</h3>
                <p className="text-xs text-slate-500">Clients with verified property listings</p>
              </div>
              {marketSellers.length ? (
                <div className="space-y-2">
                  {marketSellers.map((seller,index)=>(
                    <div key={String(seller.seller_client_id)+index} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 px-4 py-3">
                      <div><p className="font-semibold text-slate-800">{seller.seller_name}</p><p className="text-xs text-slate-500">{asArray(seller.listed_areas).join(", ")}</p></div>
                      <span className="rounded-lg bg-white px-3 py-2 text-xs font-bold text-slate-700">{count(seller.listing_count)} listings</span>
                    </div>
                  ))}
                </div>
              ) : <EmptyState text="Seller names appear when verified listings are linked to client records." />}
            </article>

            <article className="min-w-0 rounded-2xl border border-slate-200 p-4 sm:p-5">
              <div className="mb-4">
                <h3 className="font-bold text-[#12364b]">Verified supply by district / area</h3>
                <p className="text-xs text-slate-500">Active supply opportunities and their asking prices</p>
              </div>
              {marketSupply.length ? (
                <div className="space-y-3">
                  {marketSupply.map((item,index)=>(
                    <div key={String(item.location)+String(item.currency)+index} className="rounded-xl border border-cyan-100 bg-cyan-50/40 p-4">
                      <div className="flex items-center justify-between gap-2"><p className="font-semibold">{item.location}</p><span className="text-xs font-semibold text-cyan-900">{count(item.opportunity_count)} opportunities</span></div>
                      <p className="mt-2 text-xs text-slate-500">Recorded price range</p>
                      <p className="font-bold">{money(item.lowest_asking_price,item.currency)} – {money(item.highest_asking_price,item.currency)}</p>
                      {asArray(item.seller_names).length ? <p className="mt-1 text-xs text-slate-500">Listed by: {asArray(item.seller_names).join(", ")}</p> : null}
                    </div>
                  ))}
                </div>
              ) : <EmptyState text="No verified supply opportunities were found." />}
            </article>

            <article className="min-w-0 rounded-2xl border border-slate-200 p-4 sm:p-5 xl:col-span-2">
              <div className="mb-4">
                <h3 className="font-bold text-[#12364b]">District activity and growth signals</h3>
                <p className="text-xs text-slate-500">Current activity plus changes between dated Kalexi snapshots</p>
              </div>
              {marketAreas.length ? (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {marketAreas.map((area,index)=>(
                    <div key={String(area.location)+String(area.currency)+index} className="rounded-xl border border-slate-100 bg-slate-50 p-4">
                      <div className="mb-3 flex items-center justify-between gap-2"><p className="font-semibold">{area.location}</p><span className="text-xs text-slate-500">{count(area.activity_score)} records</span></div>
                      <div className="grid grid-cols-3 gap-2 text-center text-xs">
                        <div className="rounded-lg bg-cyan-50 p-2"><p className="font-bold text-cyan-900">{count(area.verified_property_listings)}</p><p className="text-slate-500">Listings</p></div>
                        <div className="rounded-lg bg-blue-50 p-2"><p className="font-bold text-blue-900">{count(area.verified_opportunities)}</p><p className="text-slate-500">Supply</p></div>
                        <div className="rounded-lg bg-emerald-50 p-2"><p className="font-bold text-emerald-900">{count(area.open_buyer_requirements)}</p><p className="text-slate-500">Demand</p></div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : <EmptyState text="Area activity will appear after verified property and buyer records are analysed." />}
              {marketMomentum.length ? (
                <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {marketMomentum.map((item,index)=>(
                    <div key={String(item.location)+String(item.metric_type)+index} className="rounded-xl border border-slate-200 p-4">
                      <p className="font-semibold">{item.location}</p>
                      <p className="mt-1 text-xs text-slate-500">{titleCase(String(item.metric_type || "market metric"))}</p>
                      <div className="mt-3 flex items-end justify-between gap-3">
                        <p className="text-xl font-bold">{count(item.current_value)}</p>
                        <span className={"rounded-full px-2.5 py-1 text-xs font-bold "+(item.observed_direction==="increasing"?"bg-emerald-100 text-emerald-800":item.observed_direction==="decreasing"?"bg-rose-100 text-rose-800":"bg-slate-200 text-slate-700")}>{item.change_percent==null?item.observed_direction:String(item.change_percent)+"%"}</span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500">Previous: {count(item.previous_value)} · {item.currency}</p>
                    </div>
                  ))}
                </div>
              ) : <p className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50 p-5 text-sm text-slate-600">Two comparable daily market snapshots are required before area growth signals can be calculated. The system will not invent growth rates.</p>}
            </article>

            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 xl:col-span-2">
              <p className="font-bold">Data quality and interpretation</p>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {asArray(marketSummary["data_limitations"]).map((limitation,index)=><li key={index}>{String(limitation)}</li>)}
              </ul>
              <p className="mt-3 text-xs text-amber-800">Asking prices and buyer budgets are not proof of completed sale prices. Area labels follow the locations entered in Kalexi records.</p>
            </div>
          </div>
        ) : (
          <div className="p-6">
            <EmptyState text="No property-market analysis has been saved yet. Run the learning cycle to build the first report from verified properties, supply opportunities and open buyer requirements." />
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-blue-50 p-3 text-blue-700">
              <Sparkles size={21} />
            </div>
            <div>
              <h2 className="font-bold">Business improvement programmes</h2>
              <p className="text-sm text-slate-500">
                Practical initiatives generated from current company records and operational exceptions
              </p>
            </div>
          </div>
          <span className="text-xs text-slate-500">
            {count(programmes.length)} active recommendations
          </span>
        </div>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {programmes.map((programme) => (
            <article key={programme.title} className="min-w-0 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">{programme.title}</h3>
                <span className={"rounded-full px-2.5 py-1 text-xs font-semibold " + (
                  programme.priority === "High"
                    ? "bg-red-50 text-red-700"
                    : programme.priority === "Medium"
                      ? "bg-amber-50 text-amber-800"
                      : programme.priority === "Opportunity"
                        ? "bg-emerald-50 text-emerald-800"
                        : "bg-slate-200 text-slate-700"
                )}>
                  {programme.priority}
                </span>
              </div>
              <p className="mt-3 text-xs font-medium uppercase tracking-wide text-slate-500">
                {programme.owner}
              </p>
              <p className="mt-2 text-sm text-slate-700">{programme.evidence}</p>
              <p className="mt-3 border-t border-slate-200 pt-3 text-sm leading-6 text-slate-600">
                {programme.action}
              </p>
            </article>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-indigo-50 p-3 text-indigo-700">
              <TrendingUp size={21} />
            </div>
            <div>
              <h2 className="font-bold">Learning and historical trend analysis</h2>
              <p className="text-sm text-slate-500">
                Daily snapshots compared with the previous saved business baseline
              </p>
            </div>
          </div>
          <span className="text-xs text-slate-500">
            {trendReport
              ? count(trendReport.summary?.metrics_compared) + " metrics compared"
              : "No trend report yet"}
          </span>
        </div>
        {trendReport ? (
          trendFindings.length ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {trendFindings.slice(0, 9).map((item, index) => {
                const key = String(item.metric_key ?? "business metric");
                const label = key.startsWith("table_count.")
                  ? titleCase(key.split(".")[1] ?? "records") + " records"
                  : titleCase(key.split(".").slice(0, 2).join(" "));
                const direction = String(item.finding_type ?? "unchanged");
                return (
                  <article key={key + "-" + index} className="min-w-0 rounded-xl border border-slate-200 p-4">
                    <p className="text-sm font-semibold">{label}</p>
                    <p className="mt-2 text-xl font-bold tabular-nums">
                      {count(item.current_value)}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                      <span>Previous: {count(item.previous_value)}</span>
                      <span className="font-semibold capitalize">{direction}</span>
                    </div>
                    <p className="mt-2 text-xs text-slate-500">
                      Change: {numberValue(item.change) > 0 ? "+" : ""}{count(item.change)}
                      {item.change_percent == null ? "" : " · " + Number(item.change_percent).toFixed(1) + "%"}
                    </p>
                  </article>
                );
              })}
            </div>
          ) : (
            <p className="rounded-xl border border-dashed p-5 text-sm text-slate-500">
              Historical snapshots are available, but no metric changes were returned for this comparison.
            </p>
          )
        ) : (
          <p className="rounded-xl border border-dashed p-5 text-sm text-slate-500">
            No trend report has been generated yet. Run the learning cycle to capture the latest snapshot, compare it with historical records and update these insights.
          </p>
        )}
        <p className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500">
          This is historical pattern analysis, not a self-training predictive model. Forecasts remain disabled until they can be validated against real outcomes.
        </p>
      </section>

      <section className="grid gap-6 xl:grid-cols-2">
        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-5 flex items-center gap-3">
            <div className="rounded-xl bg-indigo-50 p-3 text-indigo-700">
              <Building2 color="#DB2777" strokeWidth={2.2} size={21} />
            </div>
            <div>
              <h2 className="font-bold">Deal pipeline</h2>
              <p className="text-sm text-slate-500">
                Recorded deal value by category
              </p>
            </div>
          </div>

          {pipeline.length ? (
            <div className="space-y-5">
              {pipeline.map((item, index) => {
                const value = numberValue(item.total_deal_value);
                const percent = Math.max(
                  3,
                  Math.min(100, (value / maxPipeline) * 100)
                );
                return (
                  <div key={`${item.category ?? "deal"}-${index}`}>
                    <div className="mb-2 flex items-start justify-between gap-3 text-sm">
                      <div>
                        <p className="font-semibold">
                          {item.sector ?? item.category ?? "Uncategorised"}
                        </p>
                        <p className="text-xs text-slate-500">
                          {count(item.deal_count)} deals
                          {item.status ? ` · ${item.status}` : ""}
                        </p>
                      </div>
                      <p className="shrink-0 font-semibold">
                        {money(value, item.currency || "UGX")}
                      </p>
                    </div>
                    <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-blue-600 transition-all"
                        style={{ width: `${percent}%` }}
                      />
                    </div>
                  </div>
                );
              })}
              <div className="border-t border-slate-100 pt-4">
                <p className="text-sm text-slate-500">
                  Total recorded pipeline
                </p>
                <p className="mt-1 text-xl font-bold">
                  {money(totalPipelineValue)}
                </p>
              </div>
            </div>
          ) : (
            <EmptyState text="No deal pipeline breakdown was found in the latest report." />
          )}
        </article>

        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-5 flex items-center gap-3">
            <div className="rounded-xl bg-emerald-50 p-3 text-emerald-700">
              <ClipboardList size={21} />
            </div>
            <div>
              <h2 className="font-bold">Client demand</h2>
              <p className="text-sm text-slate-500">
                Open requirements and recorded budget ceilings
              </p>
            </div>
          </div>

          {demand.length ? (
            <div className="space-y-4">
              {demand.map((item, index) => (
                <div
                  key={`${item.category ?? "demand"}-${item.location ?? ""}-${index}`}
                  className="rounded-xl border border-slate-100 bg-slate-50 p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold">
                        {item.sector ?? item.category ?? "Uncategorised demand"}
                      </p>
                      <p className="mt-1 text-sm text-slate-500">
                        {item.location || "Location not specified"}
                      </p>
                    </div>
                    <span className="rounded-lg bg-white px-2.5 py-1 text-xs font-semibold text-slate-700">
                      {count(item.open_requirements ?? item.requirement_count)}{" "}
                      open
                    </span>
                  </div>
                  <p className="mt-3 text-sm text-slate-600">
                    Maximum recorded budget
                  </p>
                  <p className="font-bold">
                    {money(
                      item.maximum_budget_total ??
                        item.total_maximum_budget
                    )}
                  </p>
                </div>
              ))}
              <p className="text-sm text-slate-500">
                Combined recorded budget ceilings:{" "}
                <span className="font-semibold text-slate-900">
                  {money(totalDemandBudget)}
                </span>
              </p>
            </div>
          ) : (
            <EmptyState text="No demand breakdown was found in the latest report." />
          )}
        </article>
      </section>

      <section className="grid gap-6 xl:grid-cols-3">
        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-2">
          <div className="mb-5 flex items-center gap-3">
            <div className="rounded-xl bg-amber-50 p-3 text-amber-700">
              <AlertTriangle size={21} />
            </div>
            <div>
              <h2 className="font-bold">Risk and data quality</h2>
              <p className="text-sm text-slate-500">
                Findings recorded in the latest intelligence report
              </p>
            </div>
          </div>

          {findings.length ? (
            <div className="space-y-3">
              {findings.map((finding, index) => {
                const severity = String(
                  finding.severity ?? "info"
                ).toLowerCase();
                const high =
                  severity === "high" || severity === "critical";
                const medium = severity === "medium";
                return (
                  <div
                    key={`${finding.issue ?? finding.title ?? "finding"}-${index}`}
                    className="flex items-start gap-3 rounded-xl border border-slate-100 p-4"
                  >
                    <div
                      className={`mt-0.5 rounded-lg p-2 ${
                        high
                          ? "bg-red-50 text-red-700"
                          : medium
                            ? "bg-amber-50 text-amber-700"
                            : "bg-blue-50 text-blue-700"
                      }`}
                    >
                      {high ? (
                        <AlertTriangle size={18} />
                      ) : (
                        <ShieldCheck color="#9333EA" strokeWidth={2.2} size={18} />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-semibold">
                          {titleCase(
                            String(
                              finding.issue ??
                                finding.title ??
                                finding.type ??
                                "Report finding"
                            )
                          )}
                        </p>
                        <span
                          className={`rounded-full px-2 py-1 text-xs font-semibold ${
                            high
                              ? "bg-red-50 text-red-700"
                              : medium
                                ? "bg-amber-50 text-amber-700"
                                : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {titleCase(severity)}
                        </span>
                      </div>
                      {finding.description && (
                        <p className="mt-1 text-sm text-slate-600">
                          {finding.description}
                        </p>
                      )}
                      <p className="mt-1 text-xs text-slate-500">
                        Affected records:{" "}
                        {count(finding.affected_records)}
                      </p>
                      {finding.recommended_action ? (
                        <p className="mt-2 rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-900">
                          Recommended action: {finding.recommended_action}
                        </p>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <EmptyState text="No findings are recorded in the latest report, or the report has no findings field." />
          )}
        </article>

        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center gap-3">
            <div className="rounded-xl bg-violet-50 p-3 text-violet-700">
              <Activity color="#0891B2" strokeWidth={2.2} size={21} />
            </div>
            <div>
              <h2 className="font-bold">Forecasting status</h2>
              <p className="text-sm text-slate-500">Model readiness</p>
            </div>
          </div>

          {summary["forecasting_enabled"] === true ? (
            <div className="rounded-xl bg-emerald-50 p-4 text-emerald-800">
              <CheckCircle2 color="#16A34A" strokeWidth={2.2} size={22} />
              <p className="mt-2 font-semibold">Forecasting enabled</p>
              <p className="mt-1 text-sm">
                Forecast results should be validated against actual outcomes.
              </p>
            </div>
          ) : (
            <div className="rounded-xl bg-amber-50 p-4 text-amber-900">
              <CalendarDays color="#7C3AED" strokeWidth={2.2} size={22} />
              <p className="mt-2 font-semibold">
                {trendReport ? "Historical learning active" : "Building historical baseline"}
              </p>
              <p className="mt-1 text-sm">
                {trendReport
                  ? "Kalexi now compares daily business snapshots and flags observed changes. Predictive forecasts remain disabled, so no future results are presented as facts."
                  : "Daily snapshots are being collected. Run the learning cycle to compare the latest records with the previous snapshot and produce evidence-based operational signals."}
              </p>
            </div>
          )}

          <div className="mt-5 space-y-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">Saved reports</span>
              <span className="font-semibold">{count(reports.length)}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">Latest report date</span>
              <span className="font-semibold">
                {operationalReport?.report_date ?? "Not available"}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">Report status</span>
              <span className="font-semibold">
                {latestReport?.status ?? "No report"}
              </span>
            </div>
          </div>
        </article>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col justify-between gap-2 border-b border-slate-100 p-5 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-bold">Intelligence report history</h2>
            <p className="mt-1 text-sm text-slate-500">
              Latest saved reports returned by the secure database function
            </p>
          </div>
          <span className="text-sm text-slate-500">
            {count(reports.length)} reports
          </span>
        </div>

        {reportRows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[650px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-3 font-semibold">Report</th>
                  <th className="px-5 py-3 font-semibold">Report date</th>
                  <th className="px-5 py-3 font-semibold">Generated</th>
                  <th className="px-5 py-3 font-semibold">Status</th>
                  <th className="px-5 py-3 font-semibold">Report</th>
                </tr>
              </thead>
              <tbody>
                {reportRows.map((report) => (
                  <tr key={report.id} className="border-t border-slate-100">
                    <td className="px-5 py-4 font-medium">
                      {titleCase(report.report_type || "Report")}
                    </td>
                    <td className="px-5 py-4 text-slate-600">
                      {report.report_date || "Not recorded"}
                    </td>
                    <td className="px-5 py-4 text-slate-600">
                      {report.generated_at
                        ? new Date(report.generated_at).toLocaleString()
                        : "Not recorded"}
                    </td>
                    <td className="px-5 py-4">
                      <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
                        {report.status || "Unknown"}
                      </span>
                    </td>
                    <td className="px-5 py-4">
                      <button type="button" onClick={() => setSelectedPrintReport(report)} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:border-cyan-300 hover:bg-cyan-50">
                        <Printer size={14} /> Print / Save PDF
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-6">
            <EmptyState text="No saved intelligence reports are available for this account yet." />
          </div>
        )}
      </section>

      {selectedPrintReport ? <div className="no-print mb-4 flex justify-end"><DocumentExportToolbar /></div> : null}
      {selectedPrintReport ? (
        <section className="intelligence-print-root document-print-root hidden">
          <div className="mb-4 flex items-center justify-between border-b pb-4"><div className="flex items-center gap-3"><img src={companyBranding.data?.logoUrl ?? "/favicon.png"} alt="Kalexi Brokerage logo" className="h-12 w-12 object-contain"/><p className="text-xs font-bold uppercase tracking-[0.2em] text-cyan-800">Kalexi Brokerage Ltd · Intelligence Division</p></div></div>
          <h1 className="mt-3 text-3xl font-bold">{titleCase(selectedPrintReport.report_type || "Intelligence report")}</h1>
          <p className="mt-2 border-b pb-4 text-sm text-slate-500">
            Report date: {selectedPrintReport.report_date || "Not recorded"} · Generated: {selectedPrintReport.generated_at ? new Date(selectedPrintReport.generated_at).toLocaleString() : "Not recorded"} · Status: {selectedPrintReport.status || "Unknown"}
          </p>
          <h2 className="mt-6 text-lg font-bold">Report summary and metrics</h2>
          <pre className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-4 text-xs">{JSON.stringify(selectedPrintReport.summary ?? {}, null, 2)}</pre>
          <h2 className="mt-6 text-lg font-bold">Findings and analysis</h2>
          <pre className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-4 text-xs">{JSON.stringify(selectedPrintReport.findings ?? [], null, 2)}</pre>
          <div className="mt-8 grid grid-cols-2 gap-8 border-t pt-5"><div><p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">Authorised by Kalexi Brokerage Ltd</p>{companySignature.data?.signatureUrl ? <img src={companySignature.data.signatureUrl} alt="Company authorised signature" className="h-12 max-w-48 object-contain object-left"/> : <div className="h-12 w-48 border-b border-slate-400"/>}<p className="border-t pt-1 text-[10px] text-slate-500">Authorised signatory</p></div><div><p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">Report prepared</p><div className="h-12 w-48 border-b border-slate-400"/><p className="border-t pt-1 text-[10px] text-slate-500">Prepared by</p></div></div><p className="mt-5 border-t pt-3 text-xs text-slate-500">Internal business intelligence · Source: Kalexi Brokerage operating records</p>
        </section>
      ) : null}
      <footer className="flex flex-col gap-2 border-t border-slate-200 pt-4 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between">
        <span>Kalexi Brokerage · Internal business intelligence</span>
        <span>
          Metrics reflect saved reports and may not be real-time transaction
          totals.
        </span>
      </footer>
    </div>
  );
}

function EmptyState({ text }: { text: string }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center">
      <BarChart3 className="mx-auto text-slate-400" size={25} />
      <p className="mt-2 text-sm text-slate-500">{text}</p>
    </div>
  );
}

