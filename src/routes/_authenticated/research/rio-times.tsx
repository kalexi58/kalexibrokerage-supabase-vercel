import { AppShell } from "@/components/AppShell";
import { createFileRoute } from "@tanstack/react-router";
import RioTimesResearchPanel from "@/components/RioTimesResearchPanel";

export const Route = createFileRoute("/_authenticated/research/rio-times")({
  component: () => <AppShell><RioTimesResearchPage /></AppShell>,
});

function RioTimesResearchPage() {
  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 p-4 md:p-8">
      <header>
        <h1 className="text-3xl font-semibold">Rio Times Research</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Research and evidence workspace for Rio Times source material and related findings.
        </p>
      </header>
      <RioTimesResearchPanel />
    </div>
  );
}

