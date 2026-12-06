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
        <svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full opacity-[0.78]">
          <defs>
            <linearGradient id="site-sky" x1="0" x2="0" y1="0" y2="1"><stop stopColor="#E8F7FF" stopOpacity=".78"/><stop offset="1" stopColor="#F8FCF5" stopOpacity=".2"/></linearGradient>
            <linearGradient id="vest" x1="0" x2="1"><stop stopColor="#FBBF24"/><stop offset="1" stopColor="#F97316"/></linearGradient>
            <filter id="soft-dust"><feGaussianBlur stdDeviation="5"/></filter>
          </defs>
          <rect width="1440" height="900" fill="url(#site-sky)" opacity=".46"/>
          <g className="kalexi-site-skyline" opacity=".42" fill="#A8C9D2">
            <path d="M0 470V310h110v160M125 470V250h130v220M270 470V345h85v125M1110 470V280h120v190M1250 470V220h120v250M1380 470V330h60v140"/>
            <g fill="#EAF7FA"><path d="M145 280h18v24h-18zM180 280h18v24h-18zM215 280h18v24h-18zM1140 310h18v24h-18zM1175 310h18v24h-18zM1280 255h18v24h-18zM1320 255h18v24h-18z"/></g>
          </g>
          <path d="M0 690H1440" stroke="#7999A2" strokeWidth="5"/>
          <path d="M0 695H1440V900H0Z" fill="#DCE9DF" opacity=".46"/>
          <g className="kalexi-building-rise" stroke="#547987" strokeWidth="5" fill="none" strokeLinejoin="round">
            <path d="M420 690V235H920V690M455 275H885M455 365H885M455 455H885M455 545H885M455 635H885"/>
            <path d="M420 235L470 180H870L920 235" fill="#D8EDF0"/>
            <path d="M510 275V690M610 275V690M710 275V690M810 275V690" stroke="#A4C0C7" strokeWidth="3"/>
            <path d="M510 365H610V455H510zM710 365H810V455H710zM510 545H610V635H510zM710 545H810V635H710z" fill="#C6E5E9" opacity=".7"/>
          </g>
          <g className="kalexi-crane" fill="none" stroke="#C18B35" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round">
            <path d="M170 690V100M170 100H1160M170 100L85 165M1160 100L1240 165M230 100L330 35H1030"/>
            <path d="M1080 100V335" strokeWidth="4" strokeDasharray="8 8"/>
            <path d="M1055 335H1105L1090 370H1070Z" fill="#F4B942" strokeWidth="4"/>
          </g>
          <g className="kalexi-crane-load">
            <rect x="1018" y="370" width="104" height="62" rx="7" fill="#F59E0B" stroke="#A66B18" strokeWidth="4"/>
            <path d="M1034 390H1106M1034 407H1106" stroke="#FFF1C5" strokeWidth="6"/>
          </g>
          <g className="kalexi-worker-carry">
            <circle cx="250" cy="520" r="24" fill="#A96E45"/><path d="M225 515Q250 475 275 515" fill="#F59E0B" stroke="#B7791F" strokeWidth="5"/>
            <path d="M250 545L250 625" stroke="#155E75" strokeWidth="25" strokeLinecap="round"/>
            <path d="M250 560L208 590L188 572M250 560L294 578L312 557" stroke="#A96E45" strokeWidth="14" strokeLinecap="round" fill="none"/>
            <path d="M250 625L220 682M250 625L281 682" stroke="#1E3A5F" strokeWidth="18" strokeLinecap="round"/>
            <path d="M190 570L340 535" stroke="#B7791F" strokeWidth="12" strokeLinecap="round"/>
            <path d="M223 548L276 548L268 585H232Z" fill="url(#vest)" stroke="#FFF7D6" strokeWidth="3"/>
          </g>
          <g className="kalexi-worker-hammer">
            <circle cx="1010" cy="555" r="22" fill="#9B6546"/><path d="M986 550Q1010 512 1034 550" fill="#FBBF24" stroke="#B7791F" strokeWidth="5"/>
            <path d="M1010 580V650" stroke="#0E7490" strokeWidth="24" strokeLinecap="round"/>
            <path d="M1008 594L968 620L947 602M1012 594L1050 560" stroke="#9B6546" strokeWidth="13" strokeLinecap="round" fill="none"/>
            <path d="M1008 650L982 690M1012 650L1040 690" stroke="#1E3A5F" strokeWidth="17" strokeLinecap="round"/>
            <path d="M1047 548L1080 520" stroke="#A16207" strokeWidth="8" strokeLinecap="round"/>
            <path d="M1077 515L1097 500" stroke="#475569" strokeWidth="13" strokeLinecap="round"/>
            <path className="kalexi-hammer-flash" d="M1100 490l8 -19 8 19 19 -8 -9 19 18 9 -20 5 1 20 -15 -14 -15 14 2 -20 -20 -5 18 -9Z" fill="#FDE047" stroke="#F59E0B" strokeWidth="3"/>
          </g>
          <g className="kalexi-dust-cloud" fill="#D6A46B" opacity=".62" filter="url(#soft-dust)">
            <circle cx="160" cy="690" r="26"/><circle cx="195" cy="678" r="34"/><circle cx="235" cy="694" r="23"/>
          </g>
          <g className="kalexi-dust-cloud kalexi-dust-second" fill="#C6A27A" opacity=".55" filter="url(#soft-dust)">
            <circle cx="950" cy="692" r="25"/><circle cx="990" cy="678" r="33"/><circle cx="1030" cy="694" r="23"/>
          </g>
          <g className="kalexi-cable" fill="none" stroke="#2563EB" strokeWidth="7" strokeLinecap="round" strokeDasharray="14 12">
            <path d="M1160 610C1240 610 1230 760 1320 760S1380 670 1405 690"/>
          </g>
          <g className="kalexi-electric" stroke="#FACC15" strokeWidth="6" fill="none" strokeLinecap="round">
            <path d="M1305 590l-25 42h25l-12 38 45-54h-27l17-26Z"/>
          </g>
          <g className="kalexi-screen-float">
            <rect x="1165" y="470" width="175" height="118" rx="10" fill="#12344A" stroke="#60A5FA" strokeWidth="6"/>
            <rect x="1178" y="483" width="149" height="88" rx="4" fill="#CFFAFE"/>
            <path d="M1192 548L1218 523L1240 535L1270 500L1308 518" fill="none" stroke="#0D9488" strokeWidth="6"/>
            <circle cx="1196" cy="498" r="5" fill="#22C55E"/><circle cx="1214" cy="498" r="5" fill="#F59E0B"/>
            <path d="M1252 588V620M1220 620H1285" stroke="#475569" strokeWidth="8" strokeLinecap="round"/>
          </g>
          <g className="kalex-materials">
            <rect x="320" y="670" width="115" height="18" rx="3" fill="#D97706"/><rect x="335" y="645" width="115" height="18" rx="3" fill="#F59E0B"/>
            <rect x="900" y="670" width="90" height="18" rx="3" fill="#B45309"/><rect x="910" y="645" width="90" height="18" rx="3" fill="#D97706"/>
          </g>
        </svg>
        <style>{`
          @keyframes kalexi-worker-carry { 0%,100% { transform:translate(0,0); } 18% { transform:translate(36px,-3px); } 40% { transform:translate(86px,0); } 58% { transform:translate(128px,-4px); } 78% { transform:translate(72px,0); } }
          @keyframes kalexi-worker-hammer { 0%,35%,100% { transform:translate(0,0) rotate(0); } 42% { transform:translate(0,-8px) rotate(-18deg); } 50% { transform:translate(0,3px) rotate(22deg); } 58% { transform:translate(0,-5px) rotate(-12deg); } 66% { transform:translate(0,0) rotate(0); } }
          @keyframes kalexi-crane { 0%,100% { transform:translateX(0); } 50% { transform:translateX(18px); } }
          @keyframes kalexi-crane-load { 0%,100% { transform:translate(0,0); } 50% { transform:translate(-35px,90px); } }
          @keyframes kalexi-dust { 0%,100% { transform:translate(0,0) scale(.7); opacity:.18; } 45% { transform:translate(22px,-30px) scale(1.18); opacity:.68; } }
          @keyframes kalexi-cable { 0%,100% { stroke-dashoffset:0; opacity:.5; } 50% { stroke-dashoffset:104; opacity:1; } }
          @keyframes kalexi-electric { 0%,35%,60%,100% { opacity:.15; } 42%,52% { opacity:1; filter:drop-shadow(0 0 12px #FACC15); } }
          @keyframes kalexi-screen { 0%,100% { transform:translate(0,0) rotate(0); opacity:.8; } 50% { transform:translate(-24px,-14px) rotate(-3deg); opacity:1; } }
          @keyframes kalexi-flash { 0%,75%,100% { opacity:0; transform:scale(.3); } 82%,90% { opacity:1; transform:scale(1.2); } }
          .kalexi-worker-carry { animation:kalexi-worker-carry 9s ease-in-out infinite; }
          .kalexi-worker-hammer { transform-origin:1010px 620px; animation:kalexi-worker-hammer 2.1s ease-in-out infinite; }
          .kalexi-crane { animation:kalexi-crane 7s ease-in-out infinite; transform-origin:170px 100px; }
          .kalexi-crane-load { animation:kalexi-crane-load 5s ease-in-out infinite; }
          .kalexi-dust-cloud { animation:kalexi-dust 3.6s ease-in-out infinite; }
          .kalexi-dust-second { animation-delay:1.8s; }
          .kalexi-cable { animation:kalexi-cable 2.8s linear infinite; }
          .kalexi-electric { animation:kalexi-electric 2.8s linear infinite; }
          .kalexi-screen-float { transform-origin:1250px 530px; animation:kalexi-screen 4.2s ease-in-out infinite; }
          .kalexi-hammer-flash { transform-origin:1100px 510px; animation:kalexi-flash 2.1s ease-in-out infinite; }
          .kalexi-materials { animation:kalexi-worker-carry 12s ease-in-out infinite reverse; }
          @media (prefers-reduced-motion:reduce) { .kalexi-worker-carry,.kalexi-worker-hammer,.kalexi-crane,.kalexi-crane-load,.kalexi-dust-cloud,.kalexi-cable,.kalexi-electric,.kalexi-screen-float,.kalexi-hammer-flash,.kalexi-materials { animation:none !important; } }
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
