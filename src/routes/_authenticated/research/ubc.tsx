import { AppShell } from "@/components/AppShell";
import { createFileRoute } from "@tanstack/react-router";
import UbcResearchPanel from "@/components/UbcResearchPanel";

export const Route = createFileRoute("/_authenticated/research/ubc")({
  component: () => <AppShell><UbcResearchPage /></AppShell>,
});

function UbcResearchPage() {
  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 p-4 md:p-8">
      <header>
        <h1 className="text-3xl font-semibold">UBC Research</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Research and evidence workspace for UBC source material and public records.
        </p>
      </header>
      <UbcResearchPanel />
    </div>
  );
}
