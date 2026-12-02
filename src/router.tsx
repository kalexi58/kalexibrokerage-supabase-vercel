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
  });
};
