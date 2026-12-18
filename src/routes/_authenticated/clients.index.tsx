import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive } from "lucide-react";
import { toast } from "sonner";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { AppShell, PageHeader } from "@/components/AppShell";
import { useSession } from "@/hooks/useSession";
import { allows } from "@/lib/rbac";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { DataEmptyState, DataTableSkeleton, ErrorState } from "@/components/LoadingStates";

type ArchiveClientRpc = {
  rpc: (
    functionName: "archive_client",
    args: { _client_id: string; _reason: string },
  ) => PromiseLike<{ error: { message: string } | null }>;
};

export const Route = createFileRoute("/_authenticated/clients/")({
  head: () => ({
    meta: [
      { title: "Client Register â€” Kalexi Brokerage" },
      { name: "description", content: "Search and review officially registered Kalexi clients." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ClientsPage,
});

function ClientsPage() {
  const { data: session } = useSession();
  const archiveClientRpc = supabase as unknown as ArchiveClientRpc;
  const queryClient = useQueryClient();
  const access = session?.access;
  const [term, setTerm] = useState("");

  const archive = useMutation({
    mutationFn: async (input: { id: string; reason: string }) => {
      const { error } = await archiveClientRpc.rpc("archive_client", {
        _client_id: input.id,
        _reason: input.reason,
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      toast.success("Client archived. The record remains available to internal research.");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["clients"] }),
        queryClient.invalidateQueries({ queryKey: ["archive-records"] }),
      ]);
    },
    onError: (error: Error) => toast.error(`Client could not be archived: ${error.message}`),
  });

  const clients = useQuery({
    queryKey: ["clients", term],
    queryFn: async () => {
      let query = supabase
        .from("clients")
        .select(
          "id, client_ref, full_name, phone, company_name, sector, client_type, status, created_at",
        )
        .is("archived_at", null)
        .order("created_at", { ascending: false })
        .limit(100);
      const q = term.trim();
      if (q) {
        query = query.or(
          `client_ref.ilike.%${q}%,full_name.ilike.%${q}%,phone.ilike.%${q}%,company_name.ilike.%${q}%`,
        );
      }
      const { data, error } = await query;
      if (error) throw error;
      return data ?? [];
    },
  });

  return (
    <AppShell>
      <PageHeader
        title="Client register"
        description="Every client officially registered in Kalexi's records."
        actions={
          allows(access, "clients.create") ? (
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline">
                <Link to="/client-invitations">Invite a client</Link>
              </Button>
              <Button asChild>
                <Link to="/clients/new">Register new client</Link>
              </Button>
            </div>
          ) : null
        }
      />

      <div className="mb-4 w-full max-w-xl min-w-0">
        <Input
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          placeholder="Search Client ID, name, phone or company"
          maxLength={80}
        />
      </div>

      <div className="w-full min-w-0">
        {clients.isLoading ? (
          <Card className="p-4"><DataTableSkeleton rows={5} columns={4} /></Card>
        ) : clients.isError ? (
          <Card className="p-4">
            <ErrorState
              title="Client records could not be retrieved"
              description="Check your connection and retry. Your records have not been changed."
              onRetry={() => void clients.refetch()}
            />
          </Card>
        ) : clients.data && clients.data.length > 0 ? (
          <>
            <div className="grid min-w-0 gap-3 xl:hidden">
              {clients.data.map((c) => (
                <Card key={c.id} className="min-w-0 overflow-hidden p-4 shadow-[var(--shadow-panel)]">
                  <div className="flex min-w-0 items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link to="/clients/$clientId" params={{ clientId: c.id }} className="break-words font-semibold text-primary hover:underline">
                        {c.full_name}
                      </Link>
                      <p className="ref-mono mt-1 text-xs text-muted-foreground">{c.client_ref}</p>
                    </div>
                    <span className="shrink-0 rounded-full border px-2.5 py-1 text-xs capitalize">{c.status.replace(/_/g, " ")}</span>
                  </div>
                  <div className="mt-3 grid min-w-0 grid-cols-2 gap-3 text-sm">
                    <div className="min-w-0">
                      <p className="text-xs text-muted-foreground">Phone</p>
                      <p className="break-words font-medium">{c.phone}</p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs text-muted-foreground">Company</p>
                      <p className="break-words font-medium">{c.company_name ?? "—"}</p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs text-muted-foreground">Sector</p>
                      <p className="break-words">{c.sector}</p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs text-muted-foreground">Registered</p>
                      <p>{new Date(c.created_at).toLocaleDateString()}</p>
                    </div>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button asChild size="sm" className="flex-1">
                      <Link to="/clients/$clientId" params={{ clientId: c.id }}>Open full client file</Link>
                    </Button>
                    {allows(access, "clients.archive") ? (
                      <Button type="button" size="sm" variant="outline" disabled={archive.isPending} onClick={() => {
                        const reason = window.prompt(`Reason for archiving ${c.full_name} (${c.client_ref})?`);
                        if (reason === null) return;
                        if (reason.trim().length < 5) {
                          toast.error("Enter an archive reason of at least 5 characters.");
                          return;
                        }
                        archive.mutate({ id: c.id, reason: reason.trim() });
                      }}>
                        <Archive className="mr-1.5 h-4 w-4" aria-hidden="true" /> Archive
                      </Button>
                    ) : null}
                  </div>
                </Card>
              ))}
            </div>

            <Card className="hidden min-w-0 overflow-hidden shadow-[var(--shadow-panel)] xl:block">
              <div className="w-full overflow-x-auto">
                <table className="w-full min-w-[760px] text-sm">
                  <thead className="bg-muted/60 text-left">
                    <tr>
                      <th className="px-4 py-3 font-medium">Client ID</th>
                      <th className="px-4 py-3 font-medium">Name</th>
                      <th className="px-4 py-3 font-medium">Phone</th>
                      <th className="px-4 py-3 font-medium">Company</th>
                      <th className="px-4 py-3 font-medium">Sector</th>
                      <th className="px-4 py-3 font-medium">Registration status</th>
                      <th className="px-4 py-3 font-medium">Registered</th>
                      {allows(access, "clients.archive") ? <th className="px-4 py-3 font-medium">Actions</th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {clients.data.map((c) => (
                      <tr key={c.id} className="border-t hover:bg-muted/40">
                        <td className="px-4 py-3">
                          <Link to="/clients/$clientId" params={{ clientId: c.id }} className="ref-mono text-xs font-medium underline-offset-2 hover:underline">{c.client_ref}</Link>
                        </td>
                        <td className="max-w-[220px] px-4 py-3"><Link to="/clients/$clientId" params={{ clientId: c.id }} className="break-words font-medium hover:text-primary">{c.full_name}</Link></td>
                        <td className="px-4 py-3">{c.phone}</td>
                        <td className="max-w-[180px] break-words px-4 py-3">{c.company_name ?? "—"}</td>
                        <td className="px-4 py-3">{c.sector}</td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-medium capitalize ${c.status === "pending_verification" ? "border-amber-300 bg-amber-50 text-amber-800" : c.status === "verified" ? "border-emerald-300 bg-emerald-50 text-emerald-800" : c.status === "rejected" ? "border-red-300 bg-red-50 text-red-800" : "border-border bg-muted/40 text-foreground"}`}>
                            {c.status.replace(/_/g, " ")}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{new Date(c.created_at).toLocaleDateString()}</td>
                        {allows(access, "clients.archive") ? (
                          <td className="px-4 py-3">
                            <Button type="button" size="sm" variant="outline" disabled={archive.isPending} onClick={() => {
                              const reason = window.prompt(`Reason for archiving ${c.full_name} (${c.client_ref})?`);
                              if (reason === null) return;
                              if (reason.trim().length < 5) {
                                toast.error("Enter an archive reason of at least 5 characters.");
                                return;
                              }
                              archive.mutate({ id: c.id, reason: reason.trim() });
                            }}>
                              <Archive className="mr-1.5 h-4 w-4" aria-hidden="true" /> Archive
                            </Button>
                          </td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </>
        ) : (
          <Card>
            <DataEmptyState
              title={term ? "No clients match that search" : "No clients registered yet"}
              description={term ? "Try another client name, ID, phone number, or company." : "Registered client records will appear here."}
            />
          </Card>
        )}
      </div>
    </AppShell>
  );
}

