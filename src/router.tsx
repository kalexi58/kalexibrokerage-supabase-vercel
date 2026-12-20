import { useEffect } from "react";
import { QueryCache, QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { reportSystemPageError } from "@/lib/maintenance.functions";
import { routeTree } from "./routeTree.gen";

const ASSET_RECOVERY_KEY = "kalexi:asset-import-recovery";

async function repairStaleAppAssets() {
  const cleanup: Promise<unknown>[] = [];

  if ("serviceWorker" in navigator) {
    cleanup.push(
      navigator.serviceWorker.getRegistrations().then((registrations) =>
        Promise.all(registrations.map((registration) => registration.unregister()))
      )
    );
  }

  if ("caches" in window) {
    cleanup.push(
      caches.keys().then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
    );
  }

  // A cache cleanup failure should never prevent the user from trying a fresh page load.
  await Promise.allSettled(cleanup);

  const refreshedUrl = new URL(window.location.href);
  refreshedUrl.searchParams.set("__kalexi_asset_refresh", String(Date.now()));
  window.location.replace(refreshedUrl.toString());
}

// Vite emits this event when a lazy-loaded route chunk cannot be imported.
// Recover once automatically; if the same chunk still fails, leave the error
// visible instead of creating an endless reload loop.
if (typeof window !== "undefined") {
  window.addEventListener("vite:preloadError", (event) => {
    let previousAttempt = 0;
    try {
      previousAttempt = Number(window.sessionStorage.getItem(ASSET_RECOVERY_KEY) ?? 0);
    } catch {
      // Storage can be unavailable in private browsing; the error boundary still has a manual repair action.
    }

    // Always suppress Vite's raw preload rejection. If an automatic repair
    // was already attempted recently, leave the recovery screen visible so
    // the user can trigger a deliberate repair instead of looping reloads.
    event.preventDefault();
    if (previousAttempt && Date.now() - previousAttempt < 60_000) return;
    try {
      window.sessionStorage.setItem(ASSET_RECOVERY_KEY, String(Date.now()));
    } catch {
      // Ignore unavailable session storage.
    }
    void repairStaleAppAssets().catch(() => window.location.reload());
  });
}

function PageErrorFallback({ error, reset }: { error: unknown; reset: () => void }) {
  useEffect(() => {
    const routePath = typeof window !== "undefined" ? window.location.pathname : "unknown";
    const message = error instanceof Error ? error.message : String(error);
    const stack = error instanceof Error ? error.stack?.slice(0, 6000) ?? null : null;
    void reportSystemPageError({
      data: { routePath, message: message.slice(0, 1000), stack },
    }).catch((reportError) => {
      console.error("[Kalexi] Could not report the page error to Maintenance.", reportError);
    });
  }, [error]);

  return (
    <main className="relative flex min-h-svh items-center justify-center overflow-hidden bg-background px-5 py-10">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid grid-cols-3 gap-4 p-8 opacity-50 blur-xl">
        {[1, 2, 3, 4, 5, 6].map((item) => <div key={item} className="min-h-32 rounded-xl border bg-muted" />)}
      </div>
      <section className="relative z-10 w-full max-w-lg rounded-xl border border-destructive/30 bg-card/90 p-6 text-center shadow-sm backdrop-blur-md">
        <p className="text-xs font-semibold uppercase tracking-widest text-destructive">KALEXI SYSTEM · PAGE ERROR</p>
        <h1 className="mt-3 text-xl font-semibold">This module is temporarily unavailable</h1>
        <p className="mt-2 text-sm text-muted-foreground">The page encountered an application error. It has not been labelled as under development. Retry the page or return to the sign-in screen.</p>
        <p className="mt-3 break-words rounded-md bg-muted p-3 text-left text-xs text-muted-foreground">{error instanceof Error ? error.message : "An unexpected page error occurred."}</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <button type="button" onClick={reset} className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">Retry page</button>
          <button
            type="button"
            onClick={() => void repairStaleAppAssets()}
            className="rounded-md border border-primary/40 px-4 py-2 text-sm font-medium text-primary"
          >
            Clear cached app files and reload
          </button>
          <a href="/" className="rounded-md border px-4 py-2 text-sm font-medium">Return to sign in</a>
        </div>
      </section>
    </main>
  );
}

export const getRouter = () => {
  const queryClient = new QueryClient({
    queryCache: new QueryCache({
      onError: (error) => {
        if (typeof window === "undefined") return;
        const message = error instanceof Error ? error.message : String(error);
        const stack = error instanceof Error ? error.stack?.slice(0, 6000) ?? null : null;
        void reportSystemPageError({
          data: {
            routePath: window.location.pathname,
            message: ("Data request failed: " + message).slice(0, 1000),
            stack,
          },
        }).catch((reportError) => {
          console.error("[Kalexi] Could not report the data request error to Maintenance.", reportError);
        });
      },
    }),
  });

  // Keep normal route URLs. Rewriting protected URLs to "/" interferes with
  // authentication redirects and can leave users stuck during sign-in.
  return createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
    defaultNotFoundComponent: () => (
      <main className="relative flex min-h-svh items-center justify-center overflow-hidden bg-background px-5 py-10">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid grid-cols-3 gap-4 p-8 opacity-50 blur-xl">
          {[1, 2, 3, 4, 5, 6].map((item) => <div key={item} className="min-h-32 rounded-xl border bg-muted" />)}
        </div>
        <section className="relative z-10 w-full max-w-lg rounded-xl border bg-card/90 p-6 text-center shadow-sm backdrop-blur-md">
          <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">KALEXI SYSTEM</p>
          <h1 className="mt-3 text-xl font-semibold">This page is not available</h1>
          <p className="mt-2 text-sm text-muted-foreground">The address may have changed, or this module may not be published yet. Your account is safe and no records have been changed.</p>
          <a href="/" className="mt-5 inline-flex rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">Return to sign in</a>
        </section>
      </main>
    ),
    defaultErrorComponent: PageErrorFallback,
  });
};
