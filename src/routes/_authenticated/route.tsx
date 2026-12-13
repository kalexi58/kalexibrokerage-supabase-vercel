import { createFileRoute, redirect, Outlet } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { BrandedLoadingScreen } from "@/components/LoadingStates";
import { fetchSession } from "@/hooks/useSession";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  pendingMs: 250,
  pendingComponent: () => (
    <BrandedLoadingScreen message="Verifying your session and maintenance access…" />
  ),
  beforeLoad: async ({ context }) => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw redirect({ to: "/" });

    const session = await context.queryClient.ensureQueryData({
      queryKey: ["session"],
      queryFn: fetchSession,
    });
    if (!session) throw redirect({ to: "/" });

    // Staff issued a temporary password must finish account setup before
    // opening any operational route. The account page remains reachable.
    if (session.profile?.must_change_password && location.pathname !== "/account") {
      throw redirect({ to: "/account" });
    }

    // Maintenance routing is handled by the isolated root maintenance guard.
    // Keep this authentication gate focused on validating the Supabase session.
    return { user: data.user };
  },
  component: () => <Outlet />,
});
