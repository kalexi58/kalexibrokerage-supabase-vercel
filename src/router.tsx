import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  const queryClient = new QueryClient();

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
    // Keep the browser address fixed at the app root while route state stays internal.
    rewrite: {
      output: ({ url }) => {
        const keepPublicUrl =
          url.pathname === "/" ||
          url.pathname === "/maintenance" ||
          url.pathname === "/reset-password" ||
          url.pathname.startsWith("/api/") ||
          url.pathname.startsWith("/client-register/") ||
          url.pathname.startsWith("/verify/") ||
          url.pathname.startsWith("/agent/verify/") ||
          url.pathname.startsWith("/r/") ||
          url.pathname.startsWith("/f/") ||
          url.pathname.startsWith("/join/");
        if (keepPublicUrl) return undefined;

        // Return the rewritten URL object, not the relative string "/".
        // TanStack Router parses string rewrite results with new URL(result),
        // which throws for a relative path during SSR.
        url.pathname = "/";
        return url;
      },
    },
  });

  return router;
};
