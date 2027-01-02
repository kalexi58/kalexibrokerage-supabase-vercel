import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/AppShell";
import { GlobalHolidaysPage } from "@/components/GlobalHolidaysPage";

export const Route = createFileRoute("/_authenticated/holidays")({
  component: () => <AppShell><GlobalHolidaysPage /></AppShell>,
});
