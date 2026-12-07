import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Activity, CheckCircle2, CircleAlert, Clock3, ServerCog } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { CompanyBrand } from "@/components/CompanyBrand";
import { MaintenanceNotice } from "@/components/MaintenanceNotice";
import { AppShell, PageHeader } from "@/components/AppShell";
import { NoAccess } from "@/components/records";
import { BrandedLoadingScreen, ErrorState } from "@/components/LoadingStates";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useSession } from "@/hooks/useSession";
import {
  getMaintenanceAccess,
  getMaintenanceHealth,
  getMaintenanceSettings,
  getMaintenanceStatus,
  getSystemPageErrors,
  getDatabaseStorageUsage,
  getFeatureReleaseSettings,
  saveFeatureRelease,
  saveMaintenanceSettings,
} from "@/lib/maintenance.functions";
import { lookupLoginIdentity, signInWithPhone, type LoginIdentity } from "@/lib/auth.functions";

export const Route = createFileRoute("/maintenance")({
  head: () => ({
    meta: [
      { title: "System Maintenance — Kalexi Brokerage" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: () => <MaintenanceRoute />,
});

function formatStorageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "Unavailable";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function toLocalDateTime(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
}

export function MaintenanceAdminPage() {
  const session = useSession();

  if (session.isPending) {
    return <BrandedLoadingScreen message="Verifying administrator permissions…" />;
  }

  if (session.isError) {
    return (
      <AppShell>
        <ErrorState
          title="Administrator permissions could not be verified"
          description="Check your connection and retry."
          onRetry={() => void session.refetch()}
        />
      </AppShell>
    );
  }

  if (!session.data?.access.isSuperAdmin) {
    return (
      <AppShell>
        <PageHeader title="System maintenance" />
        <NoAccess module="System maintenance" />
      </AppShell>
    );
  }

  return (
    <AppShell>
      <MaintenanceRoute embedded />
    </AppShell>
  );
}

function MaintenanceRoute({ embedded = false }: { embedded?: boolean }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const session = useSession();
  const [loginMethod, setLoginMethod] = useState<"email" | "phone">("email");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [identity, setIdentity] = useState<LoginIdentity | null>(null);
  const [loginStep, setLoginStep] = useState<"identity" | "password">("identity");
  const [signingIn, setSigningIn] = useState(false);
  const [preview, setPreview] = useState(false);
  const [message, setMessage] = useState("");
  const [estimatedCompletionTime, setEstimatedCompletionTime] = useState("");
  const [appVersion, setAppVersion] = useState("1.0.0");
  const [releaseNotes, setReleaseNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [featureKey, setFeatureKey] = useState("");
  const [featureName, setFeatureName] = useState("");
  const [featureRoute, setFeatureRoute] = useState("");
  const [featureDescription, setFeatureDescription] = useState("");
  const [featureProgress, setFeatureProgress] = useState(0);
  const [featureStatus, setFeatureStatus] = useState<"under_development" | "ready" | "hidden">("under_development");
  const [savingFeature, setSavingFeature] = useState(false);
  const [editingFeatureKey, setEditingFeatureKey] = useState<string | null>(null);
  const featureFormRef = useRef<HTMLElement | null>(null);

  const admin = session.data?.access.isSuperAdmin ?? false;
  const statusQuery = useQuery({
    queryKey: ["maintenance-status"],
    queryFn: () => getMaintenanceStatus({ data: undefined }),
    retry: 1,
    refetchInterval: 30_000,
  });
  const settingsQuery = useQuery({
    queryKey: ["maintenance-settings"],
    enabled: admin,
    queryFn: () => getMaintenanceSettings({ data: undefined }),
    retry: 2,
    refetchInterval: admin ? 60_000 : false,
  });
  const healthQuery = useQuery({
    queryKey: ["maintenance-health"],
    enabled: admin,
    queryFn: () => getMaintenanceHealth({ data: undefined }),
    refetchInterval: admin ? 60_000 : false,
  });
  const featureQuery = useQuery({
    queryKey: ["feature-release-settings"],
    enabled: admin,
    queryFn: () => getFeatureReleaseSettings({ data: undefined }),
    retry: 2,
    refetchInterval: admin ? 30_000 : false,
  });
  const systemPageErrorsQuery = useQuery({
    queryKey: ["maintenance-page-errors"],
    enabled: admin,
    queryFn: () => getSystemPageErrors({ data: undefined }),
    refetchInterval: admin ? 30_000 : false,
    refetchIntervalInBackground: false,
  });
  const routeChecksQuery = useQuery({
    queryKey: ["maintenance-route-checks"],
    enabled: admin,
    queryFn: async () => {
      const routes = [
        { name: "Dashboard", path: "/dashboard" },
        { name: "Finance", path: "/finance" },
        { name: "General ledger", path: "/finance/ledger" },
        { name: "Receipts", path: "/finance/receipts" },
        { name: "Approvals", path: "/finance/approvals" },
        { name: "Properties", path: "/properties" },
        { name: "District agent portal", path: "/agent-portal" },
        { name: "Company calendar", path: "/calendar" },
        { name: "Intelligence & analytics", path: "/intelligence" },
        { name: "Agent reward redemptions", path: "/agents/redemptions" },
        { name: "Clients", path: "/clients" },
        { name: "Document Studio", path: "/document-studio" },
        { name: "Staff Messenger", path: "/messenger" },
      ];
      return Promise.all(routes.map(async (route) => {
        try {
          const response = await fetch(route.path, { method: "GET", cache: "no-store" });
          return { ...route, httpStatus: response.status, reachable: response.ok, checkedAt: new Date().toISOString() };
        } catch (error) {
          return { ...route, httpStatus: null, reachable: false, checkedAt: new Date().toISOString(), error: error instanceof Error ? error.message : "Network request failed" };
        }
      }));
    },
    refetchInterval: admin ? 60_000 : false,
    refetchIntervalInBackground: false,
  });
  const storageQuery = useQuery({
    queryKey: ["database-storage-usage"],
    enabled: admin,
    queryFn: () => getDatabaseStorageUsage({ data: undefined }),
    refetchInterval: admin ? 30_000 : false,
    refetchIntervalInBackground: false,
  });
  const activityMessage = signingIn
    ? "Verifying sign-in details…"
    : saving
      ? "Saving maintenance settings…"
      : statusQuery.isLoading
        ? "Checking system status…"
        : admin && settingsQuery.isLoading
          ? "Loading maintenance settings…"
          : admin && settingsQuery.isFetching
            ? "Refreshing maintenance status…"
            : null;

  useEffect(() => {
    const settings = settingsQuery.data;
    if (!settings) return;
    setMessage(settings.maintenance_message ?? "");
    setEstimatedCompletionTime(toLocalDateTime(settings.estimated_completion_time));
    setAppVersion(settings.appVersion ?? "1.0.0");
    setReleaseNotes(settings.releaseNotes ?? "");
  }, [settingsQuery.data]);

  useEffect(() => {
    if (statusQuery.data && !statusQuery.data.maintenanceEnabled && !admin) {
      window.location.replace("/");
    }
  }, [admin, statusQuery.data]);

  async function signIn() {
    setSigningIn(true);
    try {
      if (loginMethod === "email" && loginStep === "identity") {
        const account = await lookupLoginIdentity({ data: { identifier: identifier.trim() } });
        if (!account) throw new Error("Account not found or not authorized.");
        setIdentity(account);
        setLoginStep("password");
        return;
      }

      if (loginMethod === "email") {
        const { error } = await supabase.auth.signInWithPassword({
          email: identifier.trim(),
          password,
        });
        if (error) throw error;
      } else {
        const { session: phoneSession } = await signInWithPhone({
          data: { phone: identifier.trim(), password },
        });
        const { error } = await supabase.auth.setSession(phoneSession);
        if (error) throw error;
      }

      await queryClient.invalidateQueries({ queryKey: ["session"] });
      await queryClient.invalidateQueries({ queryKey: ["maintenance-access"] });
      await queryClient.invalidateQueries({ queryKey: ["maintenance-settings"] });
      const access = await getMaintenanceAccess({ data: undefined });
      if (!access.isSuperAdmin) {
        await supabase.auth.signOut();
        throw new Error("Super Admin access is required during maintenance.");
      }
      await navigate({ to: "/admin", replace: true });
      setPassword("");
    } catch (error) {
      console.error("[maintenance] Administrator sign-in failed.", error);
      toast.error("Could not verify administrator access. Check your sign-in details.");
    } finally {
      setSigningIn(false);
    }
  }

  function changeLoginMethod(method: "email" | "phone") {
    setLoginMethod(method);
    setIdentifier("");
    setPassword("");
    setIdentity(null);
    setLoginStep("identity");
  }

  function changeAccount() {
    setPassword("");
    setIdentity(null);
    setLoginStep("identity");
  }

  async function signOut() {
    await supabase.auth.signOut();
    await queryClient.clear();
    window.location.reload();
  }

  async function publishFeatureUpdate() {
    setSavingFeature(true);
    try {
      await saveFeatureRelease({
        data: {
          featureKey: featureKey.trim().toLowerCase(),
          name: featureName.trim(),
          routePath: featureRoute.trim(),
          description: featureDescription.trim() || null,
          progress: featureProgress,
          status: featureStatus,
        },
      });
      await queryClient.invalidateQueries({ queryKey: ["feature-release-settings"] });
      await queryClient.invalidateQueries({ queryKey: ["public-feature-release-status"] });
      setEditingFeatureKey(null);
      toast.success("Feature update published. Users will see the latest progress automatically.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not publish the feature update.");
    } finally {
      setSavingFeature(false);
    }
  }

  function editFeature(feature: {
    feature_key: string;
    name: string;
    route_path: string;
    description: string | null;
    progress: number;
    status: "under_development" | "ready" | "hidden";
  }) {
    setFeatureKey(feature.feature_key);
    setFeatureName(feature.name);
    setFeatureRoute(feature.route_path);
    setFeatureDescription(feature.description ?? "");
    setFeatureProgress(feature.progress);
    setFeatureStatus(feature.status);
    setEditingFeatureKey(feature.feature_key);
    featureFormRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    window.requestAnimationFrame(() => document.getElementById("feature-name")?.focus());
    toast.success(`Editing ${feature.name}. Update the fields above and save your changes.`);
  }

  async function save(enabled: boolean) {
    const currentEnabled = settingsQuery.data?.maintenance_enabled ?? false;
    if (
      enabled !== currentEnabled &&
      !window.confirm(
        enabled
          ? "Enable maintenance mode? All non-administrator users will be blocked from the system."
          : "Disable maintenance mode and restore normal access?",
      )
    ) {
      return;
    }

    setSaving(true);
    try {
      const saved = await saveMaintenanceSettings({
        data: {
          maintenanceEnabled: enabled,
          maintenanceMessage: message.trim() || null,
          estimatedCompletionTime: estimatedCompletionTime
            ? new Date(estimatedCompletionTime).toISOString()
            : null,
          appVersion: appVersion.trim(),
          releaseNotes: releaseNotes.trim() || null,
        },
      });
      queryClient.setQueryData(["maintenance-settings"], (current: typeof settingsQuery.data) =>
        current ? { ...current, ...saved } : current,
      );
      await queryClient.invalidateQueries({ queryKey: ["maintenance-status"] });
      await queryClient.invalidateQueries({ queryKey: ["maintenance-settings"] });
      await queryClient.invalidateQueries({ queryKey: ["maintenance-health"] });
      toast.success(
        enabled === currentEnabled
          ? "Maintenance settings and release version saved."
          : enabled
            ? "Maintenance mode enabled."
            : "Maintenance mode disabled.",
      );
      if (!enabled) setPreview(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save maintenance settings.");
    } finally {
      setSaving(false);
    }
  }

  if (preview || (statusQuery.data?.maintenanceEnabled && !admin)) {
    return (
      <MaintenanceNotice
        available={preview || (statusQuery.data?.maintenanceEnabled ?? false)}
        message={message || statusQuery.data?.maintenanceMessage || null}
        estimatedCompletionTime={
          estimatedCompletionTime
            ? new Date(estimatedCompletionTime).toISOString()
            : (statusQuery.data?.estimatedCompletionTime ?? null)
        }
        onRetry={() => (preview ? setPreview(false) : void statusQuery.refetch())}
        retryLabel={preview ? "Return to settings" : "Check availability"}
      />
    );
  }

  if (!admin) {
    if (statusQuery.data && !statusQuery.data.maintenanceEnabled) return null;
    return (
      <main className="flex min-h-svh items-center justify-center bg-[#f6f8f7] px-4 py-8">
        <div className="w-full max-w-xl">
          <MaintenanceNotice
            available={statusQuery.data?.maintenanceEnabled ?? false}
            message={statusQuery.data?.maintenanceMessage ?? null}
            estimatedCompletionTime={statusQuery.data?.estimatedCompletionTime ?? null}
            onRetry={() => void statusQuery.refetch()}
          />
          <section className="mx-auto -mt-2 max-w-xl rounded-b-2xl border border-t-0 bg-white px-6 pb-7 text-center sm:px-12">
            <p className="mb-3 text-xs text-muted-foreground">Administrator access</p>
            {activityMessage ? <ActivityStatus message={activityMessage} /> : null}
            {session.data ? (
              <div>
                <p className="text-sm text-destructive">
                  Only an authorized Super Admin can access maintenance controls.
                </p>
                <Button variant="outline" className="mt-3" onClick={signOut}>
                  Sign out
                </Button>
              </div>
            ) : (
              <form
                className="mx-auto grid max-w-sm gap-3 text-left"
                onSubmit={(event) => {
                  event.preventDefault();
                  void signIn();
                }}
              >
                <div className="grid grid-cols-2 rounded-lg border p-1" aria-label="Sign-in method">
                  <button
                    type="button"
                    className={`rounded-md px-3 py-2 text-sm font-medium ${
                      loginMethod === "email" ? "bg-primary text-primary-foreground" : ""
                    }`}
                    aria-pressed={loginMethod === "email"}
                    onClick={() => changeLoginMethod("email")}
                  >
                    Email
                  </button>
                  <button
                    type="button"
                    className={`rounded-md px-3 py-2 text-sm font-medium ${
                      loginMethod === "phone" ? "bg-primary text-primary-foreground" : ""
                    }`}
                    aria-pressed={loginMethod === "phone"}
                    onClick={() => changeLoginMethod("phone")}
                  >
                    Phone number
                  </button>
                </div>
                {identity && loginStep === "password" ? (
                  <div className="flex items-center justify-between gap-3 rounded-md border p-3">
                    <div>
                      <p className="text-sm font-medium">{identity.fullName}</p>
                      <p className="text-xs text-muted-foreground">{identifier}</p>
                    </div>
                    <Button type="button" variant="ghost" size="sm" onClick={changeAccount}>
                      Change
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <Label htmlFor="maintenance-admin-identifier">
                      {loginMethod === "email" ? "Administrator email" : "Administrator phone"}
                    </Label>
                    <Input
                      id="maintenance-admin-identifier"
                      type={loginMethod === "email" ? "email" : "tel"}
                      autoComplete="username"
                      required
                      value={identifier}
                      onChange={(event) => setIdentifier(event.target.value)}
                    />
                  </div>
                )}
                {(loginMethod === "phone" || loginStep === "password") && (
                  <div className="space-y-1.5">
                    <Label htmlFor="maintenance-admin-password">Password</Label>
                    <Input
                      id="maintenance-admin-password"
                      type="password"
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                    />
                  </div>
                )}
                <Button type="submit" disabled={signingIn}>
                  {signingIn
                    ? "Verifying…"
                    : loginMethod === "email" && loginStep === "identity"
                      ? "Continue"
                      : "Sign in as administrator"}
                </Button>
              </form>
            )}
          </section>
        </div>
      </main>
    );
  }

  const settings = settingsQuery.data;
  const settingsContent = (
    <>
      {embedded ? (
        <PageHeader
          title="System maintenance"
          description="Review the current system status and configure controlled maintenance access."
        />
      ) : (
        <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <CompanyBrand markClassName="h-10 w-10" />
            <p className="mt-1 text-xs text-muted-foreground">Maintenance administration</p>
          </div>
          <Button variant="outline" onClick={signOut}>
            Sign out
          </Button>
        </header>
      )}

      <section className="min-w-0 rounded-2xl border bg-card p-4 shadow-sm sm:p-5 lg:p-6">
        {activityMessage ? <ActivityStatus message={activityMessage} /> : null}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-semibold">System status and controls</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Only Super Admins can change the global maintenance state.
            </p>
          </div>
          <span
            className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
              settings?.maintenance_enabled
                ? "bg-amber-100 text-amber-900"
                : "bg-emerald-100 text-emerald-900"
            }`}
            role="status"
          >
            {settingsQuery.isLoading
              ? "Checking status…"
              : settings?.maintenance_enabled
                ? "Maintenance enabled"
                : "Maintenance disabled"}
          </span>
        </div>

        {settingsQuery.isError ? (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
            <p className="text-sm text-destructive">Maintenance settings could not be loaded. No setting was changed.</p>
            <Button type="button" size="sm" variant="outline" disabled={settingsQuery.isFetching} onClick={() => void settingsQuery.refetch()}>
              {settingsQuery.isFetching ? "Retrying…" : "Retry settings"}
            </Button>
          </div>
        ) : null}

        <section
          aria-label="System health"
          className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
        >
          <HealthCard
            icon={ServerCog}
            label="Application"
            value={
              healthQuery.data?.application === "healthy"
                ? "Responding"
                : healthQuery.isError
                  ? "Unavailable"
                  : "Checking"
            }
            healthy={healthQuery.data?.application === "healthy"}
          />
          <HealthCard
            icon={Activity}
            label="Database"
            value={
              healthQuery.isFetching && !healthQuery.data
                ? "Checking"
                : healthQuery.data?.database === "healthy"
                  ? "Connected"
                  : healthQuery.isError || healthQuery.data?.database === "unavailable"
                    ? "Unavailable"
                    : "Checking"
            }
            healthy={healthQuery.data?.database === "healthy"}
          />
          <div className="rounded-lg border bg-background p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Application version
            </p>
            <p className="mt-2 truncate text-sm font-semibold">
              {healthQuery.data?.version ?? "Checking"}
            </p>
          </div>
          <div className="rounded-lg border bg-background p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Last health check
            </p>
            <p className="mt-2 text-sm font-semibold">
              {healthQuery.data
                ? new Date(healthQuery.data.checkedAt).toLocaleTimeString()
                : "Not checked"}
            </p>
            {healthQuery.data ? (
              <p className="mt-1 text-xs text-muted-foreground">
                Database response: {healthQuery.data.durationMs} ms
              </p>
            ) : null}
          </div>
          {healthQuery.isError ? (
            <p className="text-sm text-destructive sm:col-span-2 lg:col-span-4" role="alert">
              The application health check could not be completed. Retry to check again.
            </p>
          ) : null}
        </section>
        <section className="mt-5 rounded-xl border bg-background p-4" aria-label="Application route checks">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-semibold">Page availability checks</h2>
              <p className="mt-1 text-xs text-muted-foreground">Checks whether each page URL responds over HTTP. This detects missing routes and network failures; it does not replace browser-level testing of page features.</p>
            </div>
            <Button size="sm" variant="outline" disabled={routeChecksQuery.isFetching} onClick={() => void routeChecksQuery.refetch()}>
              {routeChecksQuery.isFetching ? "Checking…" : "Check pages"}
            </Button>
          </div>
          {routeChecksQuery.isError ? (
            <p className="mt-3 text-sm text-destructive">Page checks could not run. Retry after confirming the connection.</p>
          ) : (
            <div className="mt-3 divide-y">
              {(routeChecksQuery.data ?? []).map((route) => {
                const release = (featureQuery.data ?? []).find((feature: { route_path: string; status: string }) => feature.route_path === route.path);
                const statusLabel = release?.status === "under_development"
                  ? "Under development"
                  : release?.status === "hidden"
                    ? "Hidden"
                    : route.reachable
                      ? "Open · HTTP " + route.httpStatus
                      : route.httpStatus
                        ? "HTTP error " + route.httpStatus
                        : "Connection error";
                const healthy = release?.status === "under_development" || release?.status === "hidden" ? null : route.reachable;
                return (
                  <div key={route.path} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <div><p className="text-sm font-medium">{route.name}</p><p className="text-xs text-muted-foreground">{route.path}</p></div>
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${healthy === null ? "bg-amber-100 text-amber-900" : healthy ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"}`}>
                      {statusLabel}
                    </span>
                  </div>
                );
              })}
              {!routeChecksQuery.data?.length && routeChecksQuery.isLoading ? <p className="py-4 text-sm text-muted-foreground">Checking page endpoints…</p> : null}
            </div>
          )}
        </section>

        <section className="mt-5 rounded-xl border bg-background p-4" aria-label="Recent page errors">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-semibold">Recent page errors</h2>
              <p className="mt-1 text-xs text-muted-foreground">Runtime errors caught by the application are recorded here for Super Admin review.</p>
            </div>
            <Button size="sm" variant="outline" disabled={systemPageErrorsQuery.isFetching} onClick={() => void systemPageErrorsQuery.refetch()}>
              {systemPageErrorsQuery.isFetching ? "Refreshing…" : "Refresh errors"}
            </Button>
          </div>
          {systemPageErrorsQuery.isError ? (
            <p className="mt-3 text-sm text-destructive">Page error history could not be loaded.</p>
          ) : systemPageErrorsQuery.data?.length ? (
            <div className="mt-3 space-y-3">
              {systemPageErrorsQuery.data.map((entry) => {
                const details = (entry.new_value && typeof entry.new_value === "object" && !Array.isArray(entry.new_value) ? entry.new_value : {}) as Record<string, unknown>;
                return (
                  <details key={entry.id} className="rounded-lg border p-3">
                    <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 text-sm">
                      <span className="font-medium">{entry.entity_id || "Unknown route"}</span>
                      <span className="text-xs text-muted-foreground">{new Date(entry.created_at).toLocaleString()} · {entry.actor_email || "Authenticated user"}</span>
                    </summary>
                    <p className="mt-3 break-words text-sm text-destructive">{String(details.message ?? "No error message was recorded.")}</p>
                    {typeof details.stack === "string" && details.stack ? <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-3 text-[11px] text-muted-foreground">{details.stack}</pre> : null}
                  </details>
                );
              })}
            </div>
          ) : (
            <p className="mt-3 rounded-lg border border-dashed p-5 text-center text-sm text-muted-foreground">No page runtime errors have been recorded.</p>
          )}
        </section>

        <section className="mt-4 rounded-xl border bg-background p-4" aria-label="Live database storage">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-semibold">Live database storage</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Actual PostgreSQL database size against the current Free plan database quota of 500 MB.
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={storageQuery.isFetching}
              onClick={() => void storageQuery.refetch()}
            >
              {storageQuery.isFetching ? "Refreshing…" : "Refresh now"}
            </Button>
          </div>
          {storageQuery.data ? (
            <>
              <div className="mt-4 flex flex-wrap items-end justify-between gap-2">
                <div>
                  <p className="text-3xl font-semibold tabular-nums">
                    {formatStorageBytes(Number(storageQuery.data.used_bytes))}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    of {formatStorageBytes(Number(storageQuery.data.quota_bytes))} database quota used
                  </p>
                </div>
                <p className="text-2xl font-semibold tabular-nums">
                  {Number(storageQuery.data.used_percent).toFixed(2)}%
                </p>
              </div>
              <div
                className="mt-3 h-3 overflow-hidden rounded-full bg-muted"
                role="progressbar"
                aria-label="Database storage used"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Number(storageQuery.data.used_percent)}
              >
                <div
                  className={`h-full rounded-full transition-all ${Number(storageQuery.data.used_percent) >= 90 ? "bg-destructive" : Number(storageQuery.data.used_percent) >= 75 ? "bg-amber-500" : "bg-emerald-600"}`}
                  style={{ width: `${Math.min(100, Math.max(0, Number(storageQuery.data.used_percent)))}%` }}
                />
              </div>
              <div className="mt-3 flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
                <span>{formatStorageBytes(Number(storageQuery.data.remaining_bytes))} remaining</span>
                <span>Measured {new Date(storageQuery.data.measured_at).toLocaleString()}</span>
              </div>
              <p className="mt-3 text-xs text-muted-foreground">
                Refreshes every 30 seconds while this page is open. This measures live PostgreSQL database size, not the separate physical disk/WAL allocation shown in Supabase reports.
              </p>
            </>
          ) : (
            <p className="mt-4 text-sm text-muted-foreground">
              {storageQuery.isError
                ? "Live database storage could not be read. Refresh to retry."
                : "Measuring database storage…"}
            </p>
          )}
        </section>

        <div className="mt-6 grid gap-5">
          <div className="space-y-1.5">
            <Label htmlFor="maintenance-message">Optional message for users</Label>
            <textarea
              id="maintenance-message"
              maxLength={1000}
              rows={3}
              className="w-full rounded-md border bg-background p-3 text-sm"
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              placeholder="Optional additional information about this maintenance."
            />
            <p className="text-xs text-muted-foreground">
              This announcement is shown publicly while maintenance is enabled. Save changes below
              to publish an update.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="maintenance-estimate">Estimated completion (optional)</Label>
            <Input
              id="maintenance-estimate"
              type="datetime-local"
              value={estimatedCompletionTime}
              onChange={(event) => setEstimatedCompletionTime(event.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Leave blank if there is no reliable estimate.
            </p>
          </div>
        </div>

        <section ref={featureFormRef} className="mt-6 scroll-mt-6 rounded-xl border bg-background p-4">
          <div className="mb-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">Feature development tracker</h2>
              {editingFeatureKey ? <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700">Editing {editingFeatureKey}</span> : null}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Register a module route, describe what is being built, and publish its progress. Users opening a route marked Under development see a blurred screen with this progress bar. Mark it Ready to remove the overlay.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="feature-name">Feature name</Label>
              <Input id="feature-name" value={featureName} maxLength={120} onChange={(event) => {
                const nextName = event.target.value;
                const slug = nextName.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
                const previousSlug = featureName.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
                setFeatureName(nextName);
                if (!featureKey || featureKey === previousSlug) setFeatureKey(slug);
              }} placeholder="e.g. Property analytics" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="feature-key">Feature key</Label>
              <Input id="feature-key" value={featureKey} maxLength={120} onChange={(event) => setFeatureKey(event.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, "-"))} placeholder="property-analytics" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="feature-route">Module route</Label>
              <Input id="feature-route" value={featureRoute} maxLength={200} onChange={(event) => setFeatureRoute(event.target.value)} placeholder="/property-analytics" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="feature-status">Feature status</Label>
              <select id="feature-status" className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={featureStatus} onChange={(event) => setFeatureStatus(event.target.value as typeof featureStatus)}>
                <option value="under_development">Under development</option>
                <option value="ready">Ready</option>
                <option value="hidden">Hidden</option>
              </select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="feature-description">Message shown to users</Label>
              <textarea id="feature-description" maxLength={500} rows={2} className="w-full rounded-md border bg-background p-3 text-sm" value={featureDescription} onChange={(event) => setFeatureDescription(event.target.value)} placeholder="This module is being prepared and is not fully available yet." />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="feature-progress">Development progress</Label>
                <strong className="text-sm tabular-nums">{featureProgress}%</strong>
              </div>
              <input id="feature-progress" type="range" min={0} max={100} step={5} className="w-full accent-amber-500" value={featureProgress} onChange={(event) => setFeatureProgress(Number(event.target.value))} />
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button type="button" disabled={savingFeature || !featureKey.trim() || !featureName.trim() || !featureRoute.trim()} onClick={() => { void publishFeatureUpdate(); }}>
              {savingFeature ? "Publishing…" : editingFeatureKey ? "Save feature changes" : "Publish feature update"}
            </Button>
            <Button type="button" variant="outline" disabled={savingFeature} onClick={() => {
              setFeatureKey("");
              setFeatureName("");
              setFeatureRoute("");
              setFeatureDescription("");
              setFeatureProgress(0);
              setFeatureStatus("under_development");
              setEditingFeatureKey(null);
            }}>
              {editingFeatureKey ? "Cancel edit" : "Add another feature"}
            </Button>
          </div>
          <div className="mt-5 space-y-3">
            {featureQuery.isLoading ? <p className="text-sm text-muted-foreground">Loading feature progress…</p> : null}
            {featureQuery.isError ? <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/20 bg-destructive/5 p-3"><p className="text-sm text-destructive">Feature progress could not be loaded.</p><Button type="button" size="sm" variant="outline" onClick={() => void featureQuery.refetch()}>Retry loading features</Button></div> : null}
            {(featureQuery.data ?? []).map((feature: {
              id: string;
              feature_key: string;
              name: string;
              route_path: string;
              description: string | null;
              progress: number;
              status: "under_development" | "ready" | "hidden";
            }) => (
              <div key={feature.id} className="rounded-lg border bg-white p-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium">{feature.name}</p>
                    <p className="text-xs text-muted-foreground">{feature.route_path} · {feature.status.replaceAll("_", " ")}</p>
                  </div>
                  <Button type="button" size="sm" variant="outline" onClick={() => { editFeature(feature); }}>Edit</Button>
                </div>
                <div className="mt-3 flex items-center gap-3">
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-amber-500" style={{ width: `${feature.progress}%` }} />
                  </div>
                  <span className="w-10 text-right text-xs tabular-nums">{feature.progress}%</span>
                </div>
              </div>
            ))}
            {!featureQuery.isLoading && !featureQuery.isError && (featureQuery.data ?? []).length === 0 ? (
              <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">No features registered yet. Add one above to start tracking its development.</p>
            ) : null}
          </div>
        </section>

        <section className="mt-6 rounded-xl border bg-background p-4">
          <div className="mb-3">
            <h2 className="font-semibold">System release information</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Update the version label and release notes displayed inside Kalexi. This does not deploy new code; publish a deployment separately.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="app-version">Displayed system version</Label>
              <Input
                id="app-version"
                value={appVersion}
                maxLength={32}
                onChange={(event) => setAppVersion(event.target.value)}
                placeholder="e.g. 1.2.0"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="release-notes">Release notes (optional)</Label>
              <textarea
                id="release-notes"
                maxLength={2000}
                rows={3}
                className="w-full rounded-md border bg-background p-3 text-sm"
                value={releaseNotes}
                onChange={(event) => setReleaseNotes(event.target.value)}
                placeholder="What changed in this release?"
              />
            </div>
          </div>
        </section>

        <div className="mt-6 flex flex-wrap gap-2">
          {settings?.maintenance_enabled ? (
            <Button
              variant="destructive"
              disabled={saving || settingsQuery.isLoading || settingsQuery.isError}
              onClick={() => void save(false)}
            >
              {saving ? "Saving…" : "Disable maintenance"}
            </Button>
          ) : (
            <Button type="button"
              disabled={saving || settingsQuery.isLoading || settingsQuery.isError}
              onClick={() => void save(true)}
            >
              {saving ? "Saving…" : "Enable maintenance"}
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            disabled={saving || settingsQuery.isLoading || settingsQuery.isError || !settings}
            onClick={() => void save(settings?.maintenance_enabled ?? false)}
          >
            {saving ? "Saving…" : "Update release information"}
          </Button>
          <Button type="button" variant="outline" onClick={() => setPreview(true)}>
            Preview maintenance page
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={settingsQuery.isFetching || healthQuery.isFetching || featureQuery.isFetching || systemPageErrorsQuery.isFetching || storageQuery.isFetching || routeChecksQuery.isFetching}
            onClick={() => {
              void settingsQuery.refetch();
              void healthQuery.refetch();
              void featureQuery.refetch();
              void systemPageErrorsQuery.refetch();
              void storageQuery.refetch();
              void routeChecksQuery.refetch();
            }}
          >
            {settingsQuery.isFetching || healthQuery.isFetching || featureQuery.isFetching || systemPageErrorsQuery.isFetching || storageQuery.isFetching || routeChecksQuery.isFetching ? "Refreshing…" : "Refresh all status"}
          </Button>
        </div>

        <div className="mt-7 border-t pt-5 text-sm">
          <h2 className="font-semibold">Last change</h2>
          {settings?.maintenance_updated_at ? (
            <p className="mt-1 text-muted-foreground">
              {settings.updatedBy?.fullName ?? "Unknown administrator"}
              {settings.updatedBy?.email ? ` (${settings.updatedBy.email})` : ""}
              {" · "}
              {new Date(settings.maintenance_updated_at).toLocaleString()}
            </p>
          ) : (
            <p className="mt-1 text-muted-foreground">No maintenance changes recorded.</p>
          )}
        </div>

        <div className="mt-7 border-t pt-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold">Recent maintenance history</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Enable and disable actions recorded in the audit log.
              </p>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link to="/admin/audit">Open audit trail</Link>
            </Button>
          </div>
          {settingsQuery.isError ? (
            <p className="mt-4 text-sm text-destructive" role="alert">
              Maintenance history could not be loaded.
            </p>
          ) : settingsQuery.isLoading ? (
            <p className="mt-4 text-sm text-muted-foreground">Loading maintenance history…</p>
          ) : settings?.history.length ? (
            <ol className="mt-4 divide-y rounded-lg border">
              {settings.history.map((entry) => (
                <li
                  key={entry.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
                >
                  <span className="font-medium">
                    {entry.action === "system.maintenance_enabled"
                      ? "Maintenance enabled"
                      : entry.action === "system.maintenance_disabled"
                        ? "Maintenance disabled"
                        : "Maintenance announcement or estimate updated"}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {entry.actor_email ?? "Administrator"} ·{" "}
                    {new Date(entry.created_at).toLocaleString()}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-4 text-sm text-muted-foreground">
              No maintenance mode changes have been recorded.
            </p>
          )}
        </div>
      </section>
    </>
  );
  return embedded ? (
    <div className="mx-auto w-full max-w-[1600px] min-w-0">{settingsContent}</div>
  ) : (
    <main className="min-h-svh bg-[#f6f8f7] px-4 py-8 text-[#172625] sm:px-8">
      <div className="mx-auto max-w-3xl">{settingsContent}</div>
    </main>
  );
}

function HealthCard({
  icon: Icon,
  label,
  value,
  healthy,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  healthy: boolean | undefined;
}) {
  const StateIcon = healthy === false ? CircleAlert : healthy ? CheckCircle2 : Clock3;
  return (
    <div className="rounded-lg border bg-background p-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
        <Icon aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
      </div>
      <p className="mt-2 flex items-center gap-2 text-sm font-semibold">
        <StateIcon
          aria-hidden="true"
          className={`h-4 w-4 ${
            healthy === false
              ? "text-destructive"
              : healthy
                ? "text-emerald-600"
                : "text-muted-foreground"
          }`}
        />
        {value}
      </p>
    </div>
  );
}

function ActivityStatus({ message }: { message: string }) {
  return (
    <div
      className="mb-5 rounded-lg border border-[#dce7e3] bg-[#f8fbf9] px-4 py-3"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CompanyBrand markClassName="h-8 w-8" />
        <span className="text-xs font-medium text-[#52615d]">{message}</span>
      </div>
      <div
        className="mt-3 h-1.5 overflow-hidden rounded-full bg-[#e3ece8]"
        role="progressbar"
        aria-label={message}
        aria-valuetext="In progress"
      >
        <span className="maintenance-progress-indicator block h-full w-1/3 rounded-full bg-[#145453]" />
      </div>
    </div>
  );
}
