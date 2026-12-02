import type { ErrorComponentProps } from "@tanstack/react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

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
          Something went wrong on our end. You can try refreshing or head back home.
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
      { rel: "icon", href: "/favicon.png", type: "image/png" },
      { rel: "manifest", href: "/manifest.webmanifest" },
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

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      <InterfaceThemeSync />
      <PwaInstallRegistration />
      <CalendarNotificationListener />
      <MaintenanceClientGuard />
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
      <FeatureDevelopmentOverlay />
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


function FeatureDevelopmentOverlay() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const features = useQuery({
    queryKey: ["public-feature-release-status"],
    queryFn: () => getDevelopmentFeatureStatus({ data: undefined }),
    retry: 1,
    refetchInterval: 30_000,
  });
  if (pathname === "/maintenance" || pathname.startsWith("/admin/")) return null;

  const feature = (features.data ?? []).find((item: {
    route_path: string;
    status: string;
  }) => item.status === "under_development" &&
    (pathname === item.route_path || pathname.startsWith(`${item.route_path}/`)));

  if (!feature) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/45 p-5 backdrop-blur-md">
      <section
        className="w-full max-w-md rounded-2xl border border-white/20 bg-[#101b33]/95 p-7 text-center text-white shadow-2xl"
        role="status"
        aria-live="polite"
      >
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full border border-amber-300/40 bg-amber-300/10 text-amber-200">
          <span className="text-xl">⚙</span>
        </div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-amber-200">
          Under development
        </p>
        <h2 className="mt-2 text-2xl font-semibold">{feature.name}</h2>
        <p className="mt-3 text-sm leading-6 text-white/75">
          {feature.description || "This feature is being prepared and is not fully available yet."}
        </p>
        <div className="mt-7 text-left">
          <div className="mb-2 flex items-center justify-between text-xs text-white/75">
            <span>Development progress</span>
            <strong className="text-white">{feature.progress}%</strong>
          </div>
          <div
            className="h-2.5 overflow-hidden rounded-full bg-white/15"
            role="progressbar"
            aria-label={`${feature.name} development progress`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={feature.progress}
          >
            <div
              className="h-full rounded-full bg-amber-300 transition-all duration-500"
              style={{ width: `${feature.progress}%` }}
            />
          </div>
        </div>
        <p className="mt-5 text-xs text-white/55">
          Progress is updated by the Kalexi system administrator.
        </p>
      </section>
    </div>
  );
}
