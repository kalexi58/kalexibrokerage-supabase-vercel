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
  const getBranding = useServerFn(getCompanyBranding);
  const branding = useQuery({
    queryKey: ["company-branding"],
    queryFn: () => getBranding({ data: undefined }),
    staleTime: 60_000,
  });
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
  const progress = Math.max(0, Math.min(100, Number(feature?.progress ?? 0)));
  const circumference = 2 * Math.PI * 54;
  const progressOffset = circumference - (progress / 100) * circumference;

  useEffect(() => {
    if (!active) return;
    const main = document.querySelector<HTMLElement>(".workspace-main");
    const previous = main?.style.overflowY;
    if (main) main.style.overflowY = "hidden";
    return () => {
      if (main) main.style.overflowY = previous ?? "";
    };
  }, [active]);

  if (!active || !feature) return null;

  return (
    <div className="fixed inset-x-0 bottom-[42px] top-[56px] z-[80] flex items-center justify-center overflow-hidden overscroll-none bg-white/30 px-4 py-5 text-slate-800 backdrop-blur-[7px] md:bottom-[42px] md:left-[17rem] md:top-[62px] md:px-8">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_45%,rgba(255,255,255,.58),rgba(222,238,245,.20)_60%,rgba(255,255,255,.12))]" />
        <div className="absolute inset-0 opacity-[0.20] [background-image:linear-gradient(rgba(30,80,100,.12)_1px,transparent_1px),linear-gradient(90deg,rgba(30,80,100,.12)_1px,transparent_1px)] [background-size:44px_44px]" />
        <div className="absolute -left-24 top-1/4 h-64 w-64 rounded-full bg-cyan-300/20 blur-3xl animate-pulse" />
        <div className="absolute -right-20 bottom-0 h-72 w-72 rounded-full bg-amber-200/25 blur-3xl animate-pulse [animation-delay:700ms]" />
        <svg viewBox="0 0 1000 520" preserveAspectRatio="xMidYMid meet" className="absolute bottom-0 left-1/2 h-[64%] w-[min(100%,1000px)] -translate-x-1/2 opacity-[0.62]">
          <g fill="none" stroke="#7896A3" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
            <path d="M65 455H935" strokeWidth="5" />
            <path d="M330 455V190H650V455M365 235H615M365 290H615M365 345H615M365 400H615" />
            <path d="M310 190H670L635 155H345Z" fill="#D9E8EB" />
            <path d="M680 455V290H860V455M710 325H830M710 370H830M710 415H830" />
            <path d="M145 455V115M145 115H760M145 115L95 155M760 115L815 155M720 115V255" stroke="#B18B48" strokeWidth="6" />
            <path d="M695 255H745V285H695Z" fill="#D9B56B" stroke="#A47B38" />
            <path d="M170 455L245 380M765 455L830 390" strokeDasharray="8 9" />
          </g>
          <g stroke="#476C7C" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" fill="none">
            <g className="animate-[kalexi-worker-1_3.8s_ease-in-out_infinite]">
              <circle cx="250" cy="350" r="13" fill="#D8B17A" stroke="none" />
              <path d="M250 366V414M250 380L226 400L214 386M250 380L274 398L286 382M250 414L232 451M250 414L270 451" />
              <path d="M234 343Q250 324 266 343" stroke="#C38A35" strokeWidth="7" />
            </g>
            <g className="animate-[kalexi-worker-2_4.4s_ease-in-out_infinite]">
              <circle cx="765" cy="365" r="13" fill="#D8B17A" stroke="none" />
              <path d="M765 381V425M765 392L738 407L727 394M765 392L790 407L805 392M765 425L748 455M765 425L784 455" />
              <path d="M749 358Q765 339 781 358" stroke="#C38A35" strokeWidth="7" />
            </g>
          </g>
          <g fill="#C99A50" stroke="#A77A37" strokeWidth="1.5">
            <rect x="190" y="425" width="38" height="22" rx="2" />
            <rect x="232" y="425" width="38" height="22" rx="2" />
            <rect x="274" y="425" width="38" height="22" rx="2" />
            <rect x="690" y="425" width="38" height="22" rx="2" />
            <rect x="732" y="425" width="38" height="22" rx="2" />
          </g>
          <g className="animate-[kalexi-crane-load_3.2s_ease-in-out_infinite]" transform="translate(0 0)">
            <rect x="700" y="285" width="34" height="26" rx="2" fill="#E2BD76" stroke="#A77A37" strokeWidth="2" />
          </g>
          <g fill="#B7C9CD" opacity=".85">
            <path d="M80 455L110 420L140 455Z" /><path d="M860 455L890 420L920 455Z" />
          </g>
        </svg>
        <style>{`
          @keyframes kalexi-worker-1 { 0%,100% { transform: translate(0,0) rotate(0deg); } 50% { transform: translate(4px,-5px) rotate(-3deg); } }
          @keyframes kalexi-worker-2 { 0%,100% { transform: translate(0,0) rotate(0deg); } 50% { transform: translate(-4px,-4px) rotate(3deg); } }
          @keyframes kalexi-crane-load { 0%,100% { transform: translate(0,0); } 50% { transform: translate(-12px,10px); } }
        `}</style>
      </div>

      <section className="relative z-10 w-full max-w-2xl rounded-[28px] border border-white/90 bg-white/78 px-5 py-6 text-center shadow-[0_22px_80px_rgba(30,64,80,.18)] backdrop-blur-xl sm:px-10 sm:py-8" role="status" aria-live="polite">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-2 shadow-sm">
          <img src={branding.data?.logoUrl ?? "/favicon.png"} alt="Kalexi Brokerage logo" className="h-full w-full object-contain" />
        </div>
        <p className="text-[10px] font-semibold uppercase tracking-[.25em] text-slate-500">Kalexi Brokerage · Workspace update</p>
        <h2 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">Under development</h2>
        <p className="mt-2 text-base font-semibold text-slate-700">{feature.name}</p>
        <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-slate-600">{feature.description || "This workspace is being developed and refined. It will be available when the work is complete."}</p>

        <div className="mx-auto mt-5 flex max-w-lg flex-col items-center justify-center gap-4 sm:flex-row sm:gap-6">
          <div className="relative h-36 w-36 shrink-0">
            <svg viewBox="0 0 128 128" className="h-full w-full -rotate-90">
              <circle cx="64" cy="64" r="54" fill="none" stroke="#E5E7EB" strokeWidth="10" />
              <circle cx="64" cy="64" r="54" fill="none" stroke="#1593A5" strokeWidth="10" strokeLinecap="round" strokeDasharray={circumference} strokeDashoffset={progressOffset} className="transition-[stroke-dashoffset] duration-1000 ease-out" />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-4xl font-bold tracking-tight text-slate-900 tabular-nums">{progress}%</span>
              <span className="mt-1 text-[10px] font-semibold uppercase tracking-[.16em] text-slate-500">Complete</span>
            </div>
          </div>
          <div className="w-full min-w-0 text-left">
            <div className="mb-2 flex items-center justify-between gap-3 text-xs font-semibold text-slate-600">
              <span>Development progress</span><span className="tabular-nums text-slate-900">{progress}%</span>
            </div>
            <div className="h-3 overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-label={`${feature.name} development progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
              <div className="h-full rounded-full bg-gradient-to-r from-cyan-600 via-teal-500 to-amber-400 transition-all duration-1000" style={{ width: `${progress}%` }} />
            </div>
            <div className="mt-3 flex items-center gap-2 text-xs font-medium text-slate-600">
              <span className="relative flex h-2.5 w-2.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-60" /><span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-amber-500" /></span>
              Construction team at work
            </div>
            <p className="mt-2 text-xs leading-5 text-slate-500">The rest of Kalexi System remains available. Use the sidebar to move to another workspace.</p>
          </div>
        </div>
      </section>
    </div>
  );
}
