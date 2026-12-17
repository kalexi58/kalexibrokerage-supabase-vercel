import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { createAgentReferralInvite, lookupReferral } from "@/lib/agents.functions";
import { KalexiMark } from "@/components/KalexiMark";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/r/$code")({
  head: () => ({
    meta: [
      { title: "Register with Kalexi Brokerage" },
      { name: "description", content: "Register with Kalexi Brokerage for property, energy, agriculture and business services." },
      { property: "og:title", content: "Register with Kalexi Brokerage" },
      { property: "og:description", content: "Register with Kalexi Brokerage for property, energy, agriculture and business services." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ReferralRegister,
});

function ReferralRegister() {
  const { code } = useParams({ from: "/r/$code" });
  const navigate = useNavigate();
  const ref = useQuery({ queryKey: ["ref", code], queryFn: () => lookupReferral({ data: { code } }) });
  const [busy, setBusy] = useState(false);

  async function continueToRegistration() {
    if (!ref.data) return;
    setBusy(true);
    try {
      const invite = await createAgentReferralInvite({ data: { code } });
      await navigate({ to: "/client-register/$token", params: { token: invite.token } });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not open the registration form.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background px-4 py-10">
      <span aria-hidden className="pointer-events-none absolute -right-20 top-0 h-72 w-72 rounded-full bg-primary/20 blur-3xl" />
      <div className="relative w-full max-w-xl rounded-xl border bg-card/90 p-6 shadow-[var(--shadow-panel)] backdrop-blur md:p-8">
        <div className="mb-6 flex items-center gap-3 border-b pb-5">
          <KalexiMark className="h-10 w-10" />
          <div>
            <p className="font-display font-semibold">KALEXI BROKERAGE LTD</p>
            <p className="text-xs uppercase tracking-[0.16em] text-muted-foreground">Secure client registration</p>
          </div>
        </div>

        {ref.isPending ? (
          <p className="text-sm text-muted-foreground">Verifying your referral link…</p>
        ) : ref.isError || !ref.data ? (
          <div className="space-y-3">
            <h1 className="font-display text-xl font-semibold">Referral link unavailable</h1>
            <p className="text-sm text-muted-foreground">This agent referral link is invalid or no longer active. Ask the agent to share a new link or contact Kalexi Brokerage.</p>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="rounded-lg bg-primary/10 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Referred by</p>
              <p className="mt-1 text-lg font-semibold">{ref.data.agentName}</p>
              <p className="mt-1 text-sm text-muted-foreground">Kalexi Brokerage agent</p>
            </div>
            <div className="space-y-2">
              <h1 className="font-display text-xl font-semibold">Complete your client registration</h1>
              <p className="text-sm leading-6 text-muted-foreground">The secure form collects your contact details, a required profile photograph and any supporting documents. Your information will be linked to the referring agent.</p>
            </div>
            <Button className="w-full" disabled={busy} onClick={continueToRegistration}>
              {busy ? "Preparing secure form…" : "Continue to registration"}
            </Button>
            <p className="text-center text-xs text-muted-foreground">A profile photograph is required to complete registration.</p>
          </div>
        )}
      </div>
    </main>
  );
}
