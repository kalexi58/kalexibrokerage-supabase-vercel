import type { ErrorComponentProps } from "@tanstack/react-router";
import { Component, type ErrorInfo } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { getCompanyBranding } from "@/lib/brand.functions";

import appCss from "../styles.css?url";
import { Toaster } from "../components/ui/sonner";
import { CalendarNotificationListener } from "@/components/CalendarNotificationListener";
import { useQuery } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import {
  getDevelopmentFeatureStatus,
  getMaintenanceAccess,
  getMaintenanceStatus,
} from "@/lib/maintenance.functions";
import { useInterfaceTheme } from "@/hooks/useInterfaceTheme";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          The application hit an error while starting this page. You can retry or return to sign in.
        </p>
        <p className="mt-3 break-words rounded-md bg-muted p-3 text-left text-xs text-muted-foreground">
          {error instanceof Error ? error.message : String(error ?? "Unknown application error")}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Kalexi Brokerage — Operations" },
      { name: "description", content: "Kalexi Brokerage management and operations workspace." },
      { name: "author", content: "Kalexi Brokerage Ltd" },
      { property: "og:title", content: "Kalexi Brokerage — Operations" },
      {
        property: "og:description",
        content: "Kalexi Brokerage management and operations workspace.",
      },
      { property: "og:type", content: "website" },
      { name: "theme-color", content: "#101b33" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/api/brand-icon" },
      { rel: "apple-touch-icon", href: "/api/brand-icon", sizes: "180x180" },
      { rel: "manifest", href: "/api/manifest" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600&family=Sora:wght@400;500;600&display=swap",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

class RootFeatureBoundary extends Component<
  { name: string; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, _info: ErrorInfo) {
    console.error(`[Kalexi startup] Optional root feature "${this.props.name}" failed and was isolated.`, error);
  }

  render() {
    if (this.state.failed) return null;
    return this.props.children;
  }
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      <RootFeatureBoundary name="interface theme"><InterfaceThemeSync /></RootFeatureBoundary>
      <RootFeatureBoundary name="company branding"><BrandingIconSync /></RootFeatureBoundary>
      <RootFeatureBoundary name="PWA registration"><PwaInstallRegistration /></RootFeatureBoundary>
      <RootFeatureBoundary name="PWA install prompt"><PwaInstallPrompt /></RootFeatureBoundary>
      <RootFeatureBoundary name="calendar notifications"><CalendarNotificationListener /></RootFeatureBoundary>
      <RootFeatureBoundary name="maintenance guard"><MaintenanceClientGuard /></RootFeatureBoundary>
      {/* The sign-in and route content must remain available if an optional global feature fails. */}
      <Outlet />
      <RootFeatureBoundary name="feature release overlay"><FeatureDevelopmentOverlay /></RootFeatureBoundary>
      <Toaster position="top-right" richColors />
    </QueryClientProvider>
  );
}

function InterfaceThemeSync() {
  useInterfaceTheme();
  return null;
}

function MaintenanceClientGuard() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const status = useQuery({
    queryKey: ["maintenance-status"],
    queryFn: () => getMaintenanceStatus({ data: undefined }),
    retry: 0,
    refetchInterval: 30_000,
  });
  const access = useQuery({
    queryKey: ["maintenance-access"],
    enabled: status.isError || status.data?.maintenanceEnabled === true,
    queryFn: async () => {
      try {
        return await getMaintenanceAccess({ data: undefined });
      } catch (error) {
        console.error("[maintenance] Could not verify maintenance access.", error);
        return { isSuperAdmin: false };
      }
    },
    retry: 0,
    refetchInterval: 30_000,
  });

  useEffect(() => {
    const admin = access.data?.isSuperAdmin ?? false;
    if (
      pathname !== "/maintenance" &&
      pathname !== "/" &&
      !admin &&
      status.data?.maintenanceEnabled
    ) {
      window.location.replace("/maintenance");
    }
  }, [access.data?.isSuperAdmin, pathname, status.data?.maintenanceEnabled]);

  return null;
}


function PwaInstallRegistration() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;

    let refreshing = false;
    let updateInterval: number | undefined;
    const hadController = Boolean(navigator.serviceWorker.controller);
    const onControllerChange = () => {
      // Reload an already-installed app once when a newly deployed worker
      // takes control, so old JavaScript bundles are replaced together.
      if (!hadController || refreshing) return;
      refreshing = true;
      window.location.reload();
    };

    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    void navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then((registration) => {
        void registration.update();
        // Keep long-running installed sessions aware of new deployments too.
        updateInterval = window.setInterval(() => void registration.update(), 15 * 60 * 1000);
      })
      .catch((error) => {
        console.error("[Kalexi PWA] Service worker update check failed.", error);
      });

    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      if (updateInterval !== undefined) window.clearInterval(updateInterval);
    };
  }, []);
  return null;
}



function BrandingIconSync() {
  const getBranding = useServerFn(getCompanyBranding);
  const branding = useQuery({
    queryKey: ["company-branding"],
    queryFn: () => getBranding({ data: undefined }),
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  });

  useEffect(() => {
    const iconUrl = branding.data?.logoUrl ?? "/favicon.png";
    const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]') ?? document.createElement("link");
    icon.rel = "icon";
    icon.removeAttribute("type");
    icon.href = iconUrl;
    document.head.appendChild(icon);
    const appleIcon = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]') ?? document.createElement("link");
    appleIcon.rel = "apple-touch-icon";
    appleIcon.href = iconUrl;
    document.head.appendChild(appleIcon);
  }, [branding.data?.logoUrl, branding.data?.updatedAt]);

  return null;
}

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

function PwaInstallPrompt() {
  const getBranding = useServerFn(getCompanyBranding);
  const { data: branding } = useQuery({
    queryKey: ["company-branding"],
    queryFn: () => getBranding({ data: undefined }),
    staleTime: 60_000,
  });
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);
  const [visible, setVisible] = useState(false);
  const [isIos, setIsIos] = useState(false);
  const [showIosSteps, setShowIosSteps] = useState(false);

  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (standalone) return;
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    setIsIos(ios);
    const canRemind = () => {
      try {
        return Number(window.localStorage.getItem("kalexi:pwa-install-dismissed-until") ?? 0) < Date.now();
      } catch { return true; }
    };
    const showAfterDelay = () => {
      if (!canRemind()) return;
      window.setTimeout(() => setVisible(true), 18_000);
    };
    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as InstallPromptEvent);
      showAfterDelay();
    };
    const onInstalled = () => { setVisible(false); setInstallEvent(null); };
    if (ios) showAfterDelay();
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  function dismiss() {
    try {
      window.localStorage.setItem("kalexi:pwa-install-dismissed-until", String(Date.now() + 7 * 24 * 60 * 60 * 1000));
    } catch { /* ignore unavailable storage */ }
    setVisible(false);
  }

  async function install() {
    if (installEvent) {
      await installEvent.prompt();
      const choice = await installEvent.userChoice;
      if (choice.outcome === "accepted") { setVisible(false); setInstallEvent(null); }
      return;
    }
    if (isIos) setShowIosSteps(true);
  }

  if (!visible) return null;
  return (
    <div className="fixed bottom-4 left-4 right-4 z-[120] mx-auto max-w-md rounded-2xl border border-border bg-background p-4 shadow-2xl sm:bottom-6 sm:left-auto sm:right-6">
      <div className="flex items-start gap-3">
        <img src={branding?.logoUrl ?? "/favicon.png"} alt="Kalexi app icon" className="h-12 w-12 shrink-0 rounded-xl border bg-white object-contain p-1" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">Install Kalexi System</p>
          <p className="mt-1 text-sm text-muted-foreground">Add the system to your device for quicker access and an app-like experience.</p>
        </div>
        <button type="button" onClick={dismiss} aria-label="Dismiss install reminder" className="rounded-md px-2 py-1 text-muted-foreground hover:bg-muted">×</button>
      </div>
      {showIosSteps ? <p className="mt-3 rounded-lg bg-muted p-3 text-sm">In Safari, tap Share, then choose “Add to Home Screen”, and confirm Add.</p> : null}
      <div className="mt-3 flex justify-end gap-2">
        <button type="button" onClick={dismiss} className="rounded-md border px-3 py-2 text-sm">Not now</button>
        <button type="button" onClick={() => void install()} className="rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground">{isIos ? "How to install" : "Install app"}</button>
      </div>
    </div>
  );
}

function FeatureDevelopmentOverlay() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const features = useQuery({
    queryKey: ["public-feature-release-status"],
    queryFn: () => getDevelopmentFeatureStatus({ data: undefined }),
    retry: 1,
    refetchInterval: 30_000,
  });
  const feature = (features.data ?? []).find((item: {
    route_path: string;
    status: string;
  }) => item.status === "under_development" &&
    (pathname === item.route_path || pathname.startsWith(`${item.route_path}/`)));
  const active = !!feature && pathname !== "/maintenance" && !pathname.startsWith("/admin/");

  useEffect(() => {
    if (!active) return;
    const htmlOverflow = document.documentElement.style.overflow;
    const bodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
    return () => {
      document.documentElement.style.overflow = htmlOverflow;
      document.body.style.overflow = bodyOverflow;
    };
  }, [active]);

  if (!active || !feature) return null;

  return (
    <div className="fixed inset-x-0 bottom-0 top-[56px] z-[80] flex items-center justify-center overflow-hidden overscroll-none bg-[#071426] px-4 py-6 text-white md:bottom-[42px] md:left-[17rem] md:top-[62px] md:px-8">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_40%,rgba(26,91,116,0.38),transparent_62%)]" />
        <div className="absolute inset-0 opacity-[0.13] [background-image:linear-gradient(rgba(148,190,210,.22)_1px,transparent_1px),linear-gradient(90deg,rgba(148,190,210,.22)_1px,transparent_1px)] [background-size:42px_42px]" />
        <div className="absolute -left-24 top-1/4 h-64 w-64 rounded-full bg-cyan-400/10 blur-3xl animate-pulse" />
        <div className="absolute -right-20 bottom-0 h-72 w-72 rounded-full bg-blue-500/10 blur-3xl animate-pulse [animation-delay:700ms]" />
        <svg viewBox="0 0 900 440" preserveAspectRatio="xMidYMid meet" className="absolute bottom-0 left-1/2 h-[48%] w-[min(100%,900px)] -translate-x-1/2 opacity-35">
          <path d="M40 390H860" stroke="#8BC8D7" strokeWidth="2" strokeDasharray="7 9" />
          <path d="M260 390V190H510V390M300 230H470M300 270H470M300 310H470M300 350H470" fill="none" stroke="#8BC8D7" strokeWidth="3" />
          <path d="M245 190H525L500 160H270Z" fill="#1B6177" stroke="#8BC8D7" strokeWidth="2" />
          <path d="M180 390V70M180 70H610M180 70L120 110M610 70L650 100M560 70V180" fill="none" stroke="#D4A85B" strokeWidth="5" strokeLinecap="round" />
          <path d="M540 180H580L580 205H540Z" fill="#D4A85B" className="animate-bounce" />
          <path d="M600 390V250H760V390M625 280H735M625 315H735M625 350H735" fill="none" stroke="#6AA8B9" strokeWidth="3" />
          <path d="M660 250V215H700V250" fill="none" stroke="#6AA8B9" strokeWidth="3" />
          <g fill="#D4A85B" opacity=".8"><rect x="90" y="360" width="55" height="30" rx="2" /><rect x="150" y="350" width="45" height="40" rx="2" /><rect x="780" y="365" width="38" height="25" rx="2" /></g>
          <path d="M210 390L250 350M520 390L560 350" stroke="#8BC8D7" strokeWidth="2" strokeDasharray="5 7" />
        </svg>
        <div className="absolute bottom-[18%] left-[12%] h-px w-24 animate-pulse bg-cyan-200/70" />
        <div className="absolute right-[14%] top-[22%] h-px w-32 animate-pulse bg-amber-200/60 [animation-delay:500ms]" />
      </div>
      <section className="relative z-10 w-full max-w-xl rounded-3xl border border-white/15 bg-[#0D2035]/90 px-6 py-8 text-center shadow-[0_24px_100px_rgba(0,0,0,.45)] backdrop-blur-xl sm:px-10 sm:py-10" role="status" aria-live="polite">
        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-amber-300/30 bg-amber-300/10 text-amber-200 shadow-[0_0_35px_rgba(245,190,92,.12)]">
          <svg viewBox="0 0 48 48" className="h-9 w-9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M8 40V18L24 8L40 18V40H8Z" /><path d="M17 40V27H31V40M15 20H18M23 20H26M31 20H34" /><path d="M5 43H43" /></svg>
        </div>
        <p className="text-[11px] font-semibold uppercase tracking-[.24em] text-amber-200">Kalexi System · Development workspace</p>
        <h2 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Under development</h2>
        <p className="mt-2 text-lg font-medium text-white/90">{feature.name}</p>
        <p className="mx-auto mt-4 max-w-md text-sm leading-7 text-slate-300">{feature.description || "Our team is building and refining this workspace. It will be available when development is complete."}</p>
        <div className="mx-auto mt-8 max-w-md text-left">
          <div className="mb-2 flex items-center justify-between text-xs text-slate-300"><span>Development progress</span><strong className="text-white tabular-nums">{feature.progress}%</strong></div>
          <div className="h-2 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-label={`${feature.name} development progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={feature.progress}>
            <div className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-amber-300 transition-all duration-700" style={{ width: `${feature.progress}%` }} />
          </div>
        </div>
        <div className="mt-7 inline-flex items-center gap-2 rounded-full border border-cyan-200/15 bg-cyan-200/5 px-4 py-2 text-xs text-cyan-100/80"><span className="h-2 w-2 animate-pulse rounded-full bg-amber-300" />Construction in progress</div>
        <p className="mt-5 text-[11px] leading-5 text-slate-400">Use the navigation menu to continue working in other available modules. This workspace will remain under development until it is released.</p>
      </section>
    </div>
  );
}
