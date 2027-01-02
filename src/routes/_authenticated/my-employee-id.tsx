import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AppShell, PageHeader } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { useSession } from "@/hooks/useSession";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/my-employee-id")({
  head: () => ({ meta: [{ title: "My Employee ID — Kalexi" }, { name: "robots", content: "noindex" }] }),
  component: MyEmployeeIdPage,
});

function MyEmployeeIdPage() {
  const { data: session } = useSession();
  const profile = useQuery({
    queryKey: ["my-employee-id", session?.userId],
    enabled: !!session?.userId,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("profiles")
        .select("employee_ref, full_name, job_title, department")
        .eq("id", session!.userId)
        .single();
      if (error) throw error;
      return data as { employee_ref: string; full_name: string; job_title: string | null; department: string | null };
    },
  });

  return (
    <AppShell>
      <PageHeader title="My Employee ID" description="Your permanent Kalexi staff identification reference." />
      {profile.isLoading ? <p className="text-sm text-muted-foreground">Loading your employee record…</p> :
        profile.isError ? <p role="alert" className="rounded-xl border p-4 text-sm text-destructive">Your employee ID could not be loaded. Contact management.</p> :
        <div className="max-w-xl rounded-2xl border bg-card p-6 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Employee identification</p>
          <p className="mt-2 text-3xl font-bold tracking-wider">{profile.data.employee_ref}</p>
          <p className="mt-3 font-medium">{profile.data.full_name}</p>
          <p className="text-sm text-muted-foreground">{profile.data.job_title || "Position not assigned"} · {profile.data.department || "Department not assigned"}</p>
          <Button className="mt-5" onClick={() => {
            void navigator.clipboard.writeText(profile.data.employee_ref)
              .then(() => toast.success("Employee ID copied."))
              .catch(() => toast.error("Copy was blocked by this browser."));
          }}>Copy employee ID</Button>
        </div>}
    </AppShell>
  );
}
