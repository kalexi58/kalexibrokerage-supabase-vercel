import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";
import { allows } from "@/lib/rbac";
import { enableNotificationSound, isNotificationSoundEnabled, playNotificationSound } from "@/lib/notification-sound";

function localDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function DailyOperationsBriefing() {
  const announcedDays = useRef(new Set<string>());
  const { data: session } = useSession();
  const day = localDateKey(new Date());
  const canViewObjectives = allows(session?.access, "objectives.view");
  const canViewCalendar = allows(session?.access, "clients.view");
  const canViewTasks = allows(session?.access, "tasks.view");

  const briefing = useQuery({
    queryKey: ["daily-operations-briefing", session?.userId, day],
    enabled: Boolean(session?.userId && (canViewObjectives || canViewCalendar || canViewTasks)),
    queryFn: async () => {
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      const end = new Date(start);
      end.setDate(end.getDate() + 1);

      const [objectivesResult, eventsResult, tasksResult] = await Promise.all([
        canViewObjectives
          ? supabase
              .from("objectives")
              .select("id,title,target_date,progress,status")
              .is("archived_at", null)
              .in("status", ["planned", "in_progress"])
              .order("target_date", { ascending: true })
              .limit(10)
          : Promise.resolve({ data: [], error: null }),
        canViewCalendar
          ? supabase
              .from("calendar_events")
              .select("id,title,starts_at,location")
              .gte("starts_at", start.toISOString())
              .lt("starts_at", end.toISOString())
              .order("starts_at", { ascending: true })
              .limit(10)
          : Promise.resolve({ data: [], error: null }),
        canViewTasks
          ? supabase
              .from("tasks")
              .select("id,title,due_date,status")
              .eq("assigned_to", session!.userId)
              .eq("due_date", day)
              .is("archived_at", null)
              .order("due_date", { ascending: true })
              .limit(10)
          : Promise.resolve({ data: [], error: null }),
      ]);

      const error = objectivesResult.error ?? eventsResult.error ?? tasksResult.error;
      if (error) throw error;

      return {
        objectives: objectivesResult.data ?? [],
        events: eventsResult.data ?? [],
        tasks: (tasksResult.data ?? []).filter(
          (task) => !["completed", "complete", "done"].includes(task.status.toLowerCase()),
        ),
      };
    },
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    retry: 1,
  });

  useEffect(() => {
    if (!session?.userId || !briefing.data) return;
    const storageKey = `kalexi-daily-briefing-${session.userId}-${day}`;
    if (announcedDays.current.has(storageKey)) return;
    try {
      if (window.localStorage.getItem(storageKey)) {
        announcedDays.current.add(storageKey);
        return;
      }
    } catch (error) {
      console.warn("[daily briefing] Could not read the reminder preference.", error);
    }

    const { objectives, events, tasks } = briefing.data;
    const lines = [
      `${objectives.length} active company objective${objectives.length === 1 ? "" : "s"}`,
      `${events.length} calendar event${events.length === 1 ? "" : "s"} today`,
      `${tasks.length} task${tasks.length === 1 ? "" : "s"} due today`,
    ];
    const objectiveTitles = objectives.slice(0, 3).map((objective) => objective.title);
    const eventTitles = events.slice(0, 3).map((event) => event.title);
    const taskTitles = tasks.slice(0, 3).map((task) => task.title);
    const details = [
      ...objectiveTitles.map((title) => `Objective: ${title}`),
      ...eventTitles.map((title) => `Event: ${title}`),
      ...taskTitles.map((title) => `Due: ${title}`),
    ];

    announcedDays.current.add(storageKey);
    try {
      window.localStorage.setItem(storageKey, "shown");
    } catch (error) {
      console.warn("[daily briefing] Could not store the reminder date.", error);
    }
    if (isNotificationSoundEnabled()) playNotificationSound();
    toast.custom((toastId) => (
      <section className="w-[min(92vw,460px)] overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-2xl">
        <div className="flex items-start justify-between gap-3 bg-gradient-to-r from-slate-950 via-blue-950 to-indigo-900 px-5 py-4 text-white"><div><p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-blue-200">Kalexi · Daily briefing</p><h2 className="mt-1 text-xl font-semibold">Your day, at a glance</h2><p className="mt-1 text-xs text-blue-100">{new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Kampala" }).format(new Date())}</p></div><button type="button" aria-label="Dismiss briefing" onClick={() => toast.dismiss(toastId)} className="rounded-lg px-2 py-1 text-lg text-white/80 hover:bg-white/10">×</button></div>
        <div className="grid grid-cols-3 gap-2 border-b p-4"><div className="rounded-xl bg-muted/60 p-3"><p className="text-2xl font-semibold tabular-nums">{events.length}</p><p className="text-[11px] text-muted-foreground">Today’s events</p></div><div className="rounded-xl bg-muted/60 p-3"><p className="text-2xl font-semibold tabular-nums">{objectives.length}</p><p className="text-[11px] text-muted-foreground">Active goals</p></div><div className="rounded-xl bg-muted/60 p-3"><p className="text-2xl font-semibold tabular-nums">{tasks.length}</p><p className="text-[11px] text-muted-foreground">Tasks due</p></div></div>
        <div className="max-h-64 space-y-4 overflow-y-auto p-4">
          {events.length > 0 && <div><p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Today’s programme</p><div className="space-y-2">{events.map((event) => <div key={event.id} className="rounded-lg border p-3"><p className="text-sm font-semibold">{event.title}</p><p className="mt-1 text-xs text-muted-foreground">{new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Kampala" }).format(new Date(event.starts_at))}{event.location ? " · " + event.location : " · Location not specified"}</p></div>)}</div></div>}
          {objectives.length > 0 && <div><p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Company objectives</p><div className="space-y-2">{objectives.slice(0, 4).map((objective) => <div key={objective.id} className="rounded-lg border p-3"><div className="flex justify-between gap-3"><p className="text-sm font-medium">{objective.title}</p><span className="text-xs tabular-nums text-muted-foreground">{objective.progress ?? 0}%</span></div><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: Math.max(0, Math.min(100, objective.progress ?? 0)) + "%" }} /></div><p className="mt-1 text-[11px] text-muted-foreground">Target: {objective.target_date ?? "No deadline set"}</p></div>)}</div></div>}
          {tasks.length > 0 && <div><p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Tasks requiring attention</p>{tasks.slice(0, 4).map((task) => <p key={task.id} className="border-b py-2 text-sm">{task.title}</p>)}</div>}
          {!events.length && !objectives.length && !tasks.length && <p className="py-5 text-center text-sm text-muted-foreground">No scheduled items or due tasks were found for today. Keep the momentum going.</p>}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/30 p-3"><button type="button" onClick={() => { window.location.assign("/calendar"); toast.dismiss(toastId); }} className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground">Open company calendar</button><div className="flex items-center gap-2">{!isNotificationSoundEnabled() && <button type="button" onClick={enableNotificationSound} className="text-xs text-muted-foreground underline">Enable sound</button>}<button type="button" onClick={() => toast.dismiss(toastId)} className="rounded-lg border px-3 py-2 text-xs font-medium">Dismiss</button></div></div>
      </section>
    ), { duration: 30_000, position: "top-center" });
  }, [briefing.data, day, session?.userId]);

  useEffect(() => {
    if (briefing.isError && briefing.error) {
      console.error("[daily briefing] Could not load company reminders.", briefing.error);
    }
  }, [briefing.error, briefing.isError]);

  return null;
}
