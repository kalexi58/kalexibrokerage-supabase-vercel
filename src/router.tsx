import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  const queryClient = new QueryClient();

  // Keep normal route URLs. TanStack Router already performs client-side
  // navigation without a full page reload; rewriting every protected URL to
  // "/" interferes with auth redirects and can leave sign-in bouncing.
  return createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
    defaultNotFoundComponent: () => (
      <main className="relative flex min-h-svh items-center justify-center overflow-hidden bg-background px-5 py-10">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid grid-cols-3 gap-4 p-8 opacity-50 blur-xl">{[1, 2, 3, 4, 5, 6].map((item) => <div key={item} className="min-h-32 rounded-xl border bg-muted" />)}</div>
        <section className="relative z-10 w-full max-w-lg rounded-xl border bg-card/90 p-6 text-center shadow-sm backdrop-blur-md">
          <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">KALEXI SYSTEM</p>
          <h1 className="mt-3 text-xl font-semibold">This page is not available</h1>
          <p className="mt-2 text-sm text-muted-foreground">The address may have changed, or this module may not be published yet. Your account is safe and no records have been changed.</p>
          <a href="/" className="mt-5 inline-flex rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">Return to sign in</a>
        </section>
      </main>
    ),
    defaultErrorComponent: ({ error, reset }) => (
      <main className="flex min-h-svh items-center justify-center bg-background px-5 py-10">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid grid-cols-3 gap-4 p-8 opacity-50 blur-xl">{[1, 2, 3, 4, 5, 6].map((item) => <div key={item} className="min-h-32 rounded-xl border bg-muted" />)}</div>
        <section className="relative z-10 w-full max-w-lg rounded-xl border border-destructive/30 bg-card/90 p-6 text-center shadow-sm backdrop-blur-md">
          <p className="text-xs font-semibold uppercase tracking-widest text-destructive">KALEXI SYSTEM · PAGE ERROR</p>
          <h1 className="mt-3 text-xl font-semibold">This module is temporarily unavailable</h1>
          <p className="mt-2 text-sm text-muted-foreground">The page encountered an application error. It has not been labelled as under development. Retry the page or return to the sign-in screen.</p>
          <p className="mt-3 break-words rounded-md bg-muted p-3 text-left text-xs text-muted-foreground">{error instanceof Error ? error.message : "An unexpected page error occurred."}</p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <button type="button" onClick={reset} className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">Retry page</button>
            <a href="/" className="rounded-md border px-4 py-2 text-sm font-medium">Return to sign in</a>
          </div>
        </section>
      </main>
    ),
  });
};
