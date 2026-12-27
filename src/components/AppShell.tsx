import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Activity,
  Archive,
  ArrowLeft,
  BadgeCheck,
  BrainCircuit,
  BriefcaseBusiness,
  Building2,
  CalendarDays,
  ClipboardList,
  Compass,
  FileText,
  FlaskConical,
  FolderOpen,
  Gift,
  Handshake,
  Image,
  KeyRound,
  LayoutDashboard,
  LocateFixed,
  LogOut,
  Menu,
  MessageCircle,
  Network,
  Palette,
  ReceiptText,
  Search,
  Settings,
  ShieldAlert,
  Sparkles,
  Target,
  TrendingUp,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  Wallet,
  Wrench,
  X,
  type LucideIcon,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";
import { ROLE_LABEL, WORKSPACE_LABEL, navFor, primaryRole } from "@/lib/rbac";
import { StaffAvatar } from "@/components/StaffAvatar";
import { DailyOperationsBriefing } from "@/components/DailyOperationsBriefing";
import { KalexiMark } from "@/components/KalexiMark";
import { Button } from "@/components/ui/button";
import { GlobalSearch } from "@/components/GlobalSearch";
import { APP_VERSION_DISPLAY } from "@/lib/app-version";
import { getMaintenanceStatus } from "@/lib/maintenance.functions";
import { disableNotificationSound, enableNotificationSound, isNotificationSoundEnabled, playNotificationSound } from "@/lib/notification-sound";

const NAV_ICONS: Record<string, LucideIcon> = {
  "/my-availability": CalendarDays,
  "/holidays": CalendarDays,
  "/client-invitations": UserPlus,
  "/requirements/new": ClipboardList,
  "/document/templates": FileText,
  "/research/ubc": FlaskConical,
  "/research/rio-times": FlaskConical,
  "/research/rio-times-ddr": FlaskConical,
  "/intelligence-monitor": Activity,
  "/website-management": Building2,
  "/page-directory": Compass,
  "/calendar": CalendarDays,
  "/reception/scheduling": CalendarDays,
  "/dashboard": LayoutDashboard,
  "/messenger": MessageCircle,
  "/clients": Users,
  "/clients/new": UserPlus,
  "/requirements": ClipboardList,
  "/forms": FileText,
  "/properties": Building2,
  "/properties/new": Building2,
  "/land-watch": LocateFixed,
  "/partnerships": Handshake,
  "/opportunities": Sparkles,
  "/opportunities/new": Sparkles,
  "/matches": Activity,
  "/deals": BriefcaseBusiness,
  "/deals/new": BriefcaseBusiness,
  "/verification": BadgeCheck,
  "/risk": ShieldAlert,
  "/risk/search": Search,
  "/research": FlaskConical,
  "/intelligence": BrainCircuit,
  "/knowledge-graph": Network,
  "/documents": FolderOpen,
  "/media": Image,
  "/finance": Wallet,
  "/finance/receipts": ReceiptText,
  "/agents": Users,
  "/agents/redemptions": Gift,
  "/objectives": Target,
  "/company-strategy": Compass,
  "/investments": TrendingUp,
  "/archive": Archive,
  "/admin": Settings,
  "/employee-intelligence": Activity,
  "/brand": Palette,
  "/admin/maintenance": Wrench,
  "/admin/users": Users,
  "/admin/roles": KeyRound,
  "/admin/audit": ClipboardList,
};

const GROUP_ICONS: Record<string, LucideIcon> = {
  "My Workspace": CalendarDays,
  Company: CalendarDays,
  Reception: CalendarDays,
  Overview: LayoutDashboard,
  Clients: Users,
  Properties: Building2,
  Opportunities: Sparkles,
  Deals: BriefcaseBusiness,
  Verification: BadgeCheck,
  "Risk & Intelligence": BrainCircuit,
  Documents: FolderOpen,
  Transactions: Wallet,
  "Digital Agents": Gift,
  Objectives: Target,
  Archive,
  Administration: Settings,
};

const PAGE_TITLE_ICONS: [string, LucideIcon][] = [
  ["employee", Activity],
  ["performance", LayoutDashboard],
  ["dashboard", LayoutDashboard],
  ["client", Users],
  ["requirement", ClipboardList],
  ["property", Building2],
  ["opportun", Sparkles],
  ["match", Activity],
  ["deal", BriefcaseBusiness],
  ["verification", BadgeCheck],
  ["risk", ShieldAlert],
  ["research", FlaskConical],
  ["intelligence", BrainCircuit],
  ["document", FolderOpen],
  ["media", Image],
  ["receipt", ReceiptText],
  ["transaction", Wallet],
  ["finance", Wallet],
  ["agent", Gift],
  ["objective", Target],
  ["archive", Archive],
  ["admin", Settings],
  ["control centre", Settings],
  ["brand", Palette],
  ["maintenance", Wrench],
  ["account", Users],
  ["calendar", CalendarDays],
  ["audit", ClipboardList],
  ["search", Search],
];

function iconForPage(title: string): LucideIcon {
  const normalized = title.toLowerCase();
  return PAGE_TITLE_ICONS.find(([keyword]) => normalized.includes(keyword))?.[1] ?? Sparkles;
}

export function AppShell({ children }: { children: ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [messageSoundEnabled, setMessageSoundEnabled] = useState(false);
  const activitySessionId = useRef<string | null>(null);
  const lastActivityAt = useRef(Date.now());
  const { data: session } = useSession();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const systemStatus = useQuery({
    queryKey: ["maintenance-status"],
    queryFn: () => getMaintenanceStatus({ data: undefined }),
    staleTime: 60_000,
  });
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  useEffect(() => {
    setMessageSoundEnabled(isNotificationSoundEnabled());
  }, [session?.userId]);

  useEffect(() => {
    if (!session?.userId) return;
    const channel = supabase
      .channel(`workspace-message-alerts-${session.userId}`)
      .on("postgres_changes", {
        event: "INSERT",
        schema: "public",
        table: "staff_messages",
      }, (payload) => {
        const incoming = payload.new as { sender_id?: string };
        if (incoming.sender_id && incoming.sender_id !== session.userId) {
          playNotificationSound();
        }
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [session?.userId]);

  function toggleMessageSound() {
    if (messageSoundEnabled) {
      disableNotificationSound();
      setMessageSoundEnabled(false);
      return;
    }
    enableNotificationSound();
    setMessageSoundEnabled(true);
  }


  useEffect(() => {
    const userId = session?.userId;
    if (!userId) return;

    let mounted = true;
    let interval: ReturnType<typeof setInterval> | undefined;
    let sessionId: string | null = null;
    let lastVisibility = document.visibilityState === "visible";

    const recordInteraction = () => {
      lastActivityAt.current = Date.now();
    };

    const heartbeat = async () => {
      if (!sessionId) return;
      const visibleForInterval = lastVisibility;
      lastVisibility = document.visibilityState === "visible";
      const active = visibleForInterval && Date.now() - lastActivityAt.current < 5 * 60 * 1000;
      const { error } = await supabase.rpc("heartbeat_activity_session", {
        p_session_id: sessionId,
        p_is_visible: visibleForInterval,
        p_is_active: active,
      });
      if (error) console.error("[Kalexi activity heartbeat failed]", error);
    };

    const closeSession = async () => {
      if (!sessionId) return;
      const id = sessionId;
      sessionId = null;
      if (activitySessionId.current === id) activitySessionId.current = null;
      const visible = document.visibilityState === "visible";
      const active = Date.now() - lastActivityAt.current < 5 * 60 * 1000;
      const { error } = await supabase.rpc("end_activity_session", {
        p_session_id: id,
        p_is_visible: visible,
        p_is_active: active,
      });
      if (error) console.error("[Kalexi activity session could not be closed]", error);
    };

    const startSession = async () => {
      const { data, error } = await supabase.rpc("start_activity_session");
      if (error) {
        console.error("[Kalexi activity session could not be started]", error);
        return;
      }
      if (!mounted) {
        await supabase.rpc("end_activity_session", {
          p_session_id: data,
          p_is_visible: document.visibilityState === "visible",
          p_is_active: false,
        });
        return;
      }
      sessionId = data;
      activitySessionId.current = data;
      interval = setInterval(() => void heartbeat(), 60_000);
    };

    const onVisibilityChange = () => void heartbeat();
    const events = ["pointerdown", "keydown", "scroll", "touchstart"];
    events.forEach((event) => window.addEventListener(event, recordInteraction, { passive: true }));
    document.addEventListener("visibilitychange", onVisibilityChange);
    void startSession();

    return () => {
      mounted = false;
      if (interval) clearInterval(interval);
      events.forEach((event) => window.removeEventListener(event, recordInteraction));
      document.removeEventListener("visibilitychange", onVisibilityChange);
      void closeSession();
    };
  }, [session?.userId]);



  useEffect(() => {
    if (
      pathname !== "/" &&
      pathname !== "/maintenance" &&
      !pathname.startsWith("/client-register/") &&
      !pathname.startsWith("/verify/")
    ) {
      window.localStorage.setItem("kalexi:last-workspace", pathname);
    }
  }, [pathname]);

  const roles = session?.roles ?? [];
  const groups = navFor(session?.access);
  const role = primaryRole(roles);

  async function signOut() {
    if (activitySessionId.current) {
      const id = activitySessionId.current;
      activitySessionId.current = null;
      await supabase.rpc("end_activity_session", {
        p_session_id: id,
        p_is_visible: document.visibilityState === "visible",
        p_is_active: Date.now() - lastActivityAt.current < 5 * 60 * 1000,
      });
    }
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    navigate({ to: "/", replace: true });
  }

  return (
    <div className="relative flex h-svh min-h-0 overflow-hidden bg-background">
      <DailyOperationsBriefing />
      <aside className="no-print hidden w-[17rem] shrink-0 flex-col border-r border-sidebar-border bg-gradient-to-b from-sidebar via-sidebar to-navy text-sidebar-foreground md:flex md:h-svh">
        <div className="relative flex items-center gap-3 border-b border-sidebar-border px-5 py-5 after:absolute after:bottom-0 after:left-5 after:h-px after:w-12 after:bg-sidebar-primary/80">
          <KalexiMark className="h-9 w-9" />
          <div>
            <p className="font-display text-sm font-semibold leading-tight tracking-[0.16em]">KALEXI</p>
            <p className="text-[11px] tracking-[0.18em] text-sidebar-foreground/60">
              BROKERAGE LTD
            </p>
          </div>
        </div>

        <div className="mx-3 mt-4 rounded-lg border border-sidebar-border bg-sidebar-accent/45 px-3 py-3">
          <p className="text-[11px] uppercase tracking-[0.14em] text-sidebar-primary">
            {role ? WORKSPACE_LABEL[role] : "Workspace"}
          </p>
        </div>

        <div className="px-3 pb-3">
          <GlobalSearch />
        </div>

        <nav aria-label="Main navigation" className="flex-1 space-y-5 overflow-y-auto px-3 pb-4 pt-2">
          {groups.map((group) => (
            <div key={group.label} className="space-y-1.5">
              <p className="flex items-center gap-2 px-3 pb-1 text-[10px] uppercase tracking-[0.16em] text-sidebar-foreground/50">
                {(() => {
                  const GroupIcon = GROUP_ICONS[group.label] ?? Sparkles;
                  return <GroupIcon aria-hidden="true" className="h-3 w-3" />;
                })()}
                {group.label}
              </p>
              {group.items.map((item) => {
                const active =
                  item.to === "/dashboard" || item.to === "/admin"
                    ? pathname === item.to
                    : pathname.startsWith(item.to);
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    className={`group/nav-item relative flex items-center gap-2.5 rounded-lg border border-transparent px-3 py-2.5 text-[13px] transition-all duration-200 ${
                      active
                        ? "border-sidebar-border bg-sidebar-accent font-medium text-sidebar-foreground shadow-sm before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-full before:bg-sidebar-primary"
                        : "text-sidebar-foreground/75 hover:translate-x-0.5 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
                    }`}
                    aria-current={active ? "page" : undefined}
                  >
                    {(() => {
                      const ItemIcon = NAV_ICONS[item.to] ?? Sparkles;
                      return (
                        <ItemIcon
                          aria-hidden="true"
                          className={`h-4 w-4 shrink-0 transition-colors ${
                            active
                              ? "text-sidebar-primary"
                              : "text-sidebar-foreground/55 group-hover/nav-item:text-sidebar-primary"
                          }`}
                        />
                      );
                    })()}
                    {item.label}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="border-t border-sidebar-border bg-black/10 p-4">
          <div className="flex items-center gap-3">
            <StaffAvatar
              photoUrl={session?.profile?.photo_url}
              name={session?.profile?.full_name}
              className="h-9 w-9 text-xs"
            />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{session?.profile?.full_name}</p>
              <p className="truncate text-xs text-sidebar-foreground/60">
                {role ? ROLE_LABEL[role] : "No role assigned"}
              </p>
            </div>
          </div>
          <div className="mt-3 flex gap-2">
            <Link
              to="/account"
              className="flex-1 rounded-md border border-sidebar-border px-2 py-1.5 text-center text-xs text-sidebar-foreground/80 hover:bg-sidebar-accent"
            >
              <Users color="#0891B2" strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline h-3.5 w-3.5 shrink-0" />
              Account
            </Link>
            <Button
              variant="ghost"
              onClick={signOut}
              className="flex-1 rounded-md border border-sidebar-border px-2 py-1.5 text-xs text-sidebar-foreground/80 hover:bg-sidebar-accent"
            >
              <LogOut aria-hidden="true" className="mr-1.5 h-3.5 w-3.5" />
              Sign out
            </Button>
          </div>
        </div>
      </aside>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="no-print relative z-[90] flex shrink-0 items-center justify-between gap-3 border-b bg-card px-5 py-3 md:hidden">
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              aria-label={menuOpen ? "Close navigation" : "Open navigation"}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen(!menuOpen)}
            >
              {menuOpen ? <X color="#DC2626" strokeWidth={2.2} /> : <Menu />}
            </Button>
            <KalexiMark className="h-7 w-7" />
            <span className="font-display text-sm font-semibold">Kalexi</span>
          </div>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon" aria-label={messageSoundEnabled ? "Turn message sounds off" : "Turn message sounds on"} title={messageSoundEnabled ? "Message sounds on" : "Message sounds off"} onClick={toggleMessageSound}>
              {messageSoundEnabled ? <Volume2 className="h-4 w-4 text-primary"/> : <VolumeX className="h-4 w-4 text-muted-foreground"/>}
            </Button>
            <Button variant="outline" size="sm" onClick={signOut}>
              <LogOut aria-hidden="true" className="mr-1.5 h-4 w-4" />
              Sign out
            </Button>
          </div>
        </header>

        <header className="no-print relative z-[90] hidden h-[62px] shrink-0 items-center justify-between gap-5 border-b border-border/80 bg-card/90 px-6 backdrop-blur-xl md:flex">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Kalexi workspace</p>
            <p className="mt-0.5 truncate font-display text-sm font-semibold capitalize text-foreground">{pathname.split("/").filter(Boolean).at(-1)?.replace(/[-_]/g, " ") ?? "Overview"}</p>
          </div>
          <div className="flex min-w-0 flex-1 items-center justify-end gap-4">
            <div className="w-full max-w-[340px]"><GlobalSearch /></div>
            <Button variant="ghost" size="icon" aria-label={messageSoundEnabled ? "Turn message sounds off" : "Turn message sounds on"} title={messageSoundEnabled ? "Message sounds on" : "Message sounds off"} onClick={toggleMessageSound}>
              {messageSoundEnabled ? <Volume2 className="h-4 w-4 text-primary"/> : <VolumeX className="h-4 w-4 text-muted-foreground"/>}
            </Button>
            <div className="hidden items-center gap-2 rounded-full border border-border/80 bg-background px-3 py-1.5 xl:flex">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              <span className="text-xs font-medium text-muted-foreground">Secure workspace</span>
            </div>
            <div className="hidden min-w-0 text-right xl:block">
              <p className="max-w-[170px] truncate text-xs font-semibold text-foreground">{session?.profile?.full_name}</p>
              <p className="text-[11px] text-muted-foreground">{role ? ROLE_LABEL[role] : "Workspace user"}</p>
            </div>
          </div>
        </header>

        {menuOpen ? (
          <nav
            aria-label="Mobile navigation"
            className="no-print relative z-[90] max-h-[65svh] shrink-0 space-y-4 overflow-y-auto border-b bg-card p-4 md:hidden"
          >
            <GlobalSearch />
            {groups.map((g) => (
              <div key={g.label}>
                <p className="mb-1 flex items-center gap-2 text-xs font-semibold uppercase text-muted-foreground">
                  {(() => {
                    const GroupIcon = GROUP_ICONS[g.label] ?? Sparkles;
                    return <GroupIcon aria-hidden="true" className="h-3.5 w-3.5 text-primary" />;
                  })()}
                  {g.label}
                </p>
                <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                  {g.items.map((item) => (
                    <Button
                      asChild
                      key={item.to}
                      variant={pathname === item.to ? "default" : "ghost"}
                      className="h-auto min-h-11 justify-start whitespace-normal border border-transparent text-left transition-all hover:border-border"
                    >
                      <Link to={item.to} onClick={() => setMenuOpen(false)}>
                        {(() => {
                          const ItemIcon = NAV_ICONS[item.to] ?? Sparkles;
                          return <ItemIcon aria-hidden="true" className="mr-2 h-4 w-4 shrink-0" />;
                        })()}
                        {item.label}
                      </Link>
                    </Button>
                  ))}
                </div>
              </div>
            ))}
            <Button asChild variant="outline">
              <Link to="/account">
                <Users color="#0891B2" strokeWidth={2.2} aria-hidden="true" className="mr-2 h-4 w-4 shrink-0" />
                My account
              </Link>
            </Button>
          </nav>
        ) : null}

        <main className="workspace-main relative isolate min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-y-contain bg-[linear-gradient(135deg,#f8fbfd_0%,#f4f8fb_48%,#f9fbfd_100%)] px-3 py-4 sm:px-5 sm:py-5 lg:px-7 lg:py-6 xl:px-8">
          <style>{`
            @keyframes kalexi-seasonal-snow { from { background-position:0 -20px, 30px 10px, 70px -30px; } to { background-position:0 100vh, 30px calc(100vh + 20px), 70px calc(100vh + 40px); } }
            .kalexi-seasonal-christmas::before { content:""; position:absolute; inset:0; z-index:40; pointer-events:none; opacity:.34; background-image:radial-gradient(2px 2px at 20px 30px,rgba(255,255,255,.95) 98%,transparent),radial-gradient(2px 2px at 80px 100px,rgba(255,255,255,.9) 98%,transparent),radial-gradient(1.5px 1.5px at 140px 50px,rgba(255,255,255,.9) 98%,transparent); background-size:180px 180px,230px 230px,280px 280px; animation:kalexi-seasonal-snow 18s linear infinite; }
            .kalexi-seasonal-new-year::after { content:""; position:absolute; inset:0; z-index:40; pointer-events:none; opacity:.24; background:radial-gradient(circle at 12% 8%,rgba(250,204,21,.22),transparent 22%),radial-gradient(circle at 88% 12%,rgba(59,130,246,.18),transparent 24%); }
            @media (prefers-reduced-motion:reduce) { .kalexi-seasonal-christmas::before { animation:none; } }
            @keyframes kalexi-workspace-float { 0%,100% { transform:translate3d(0,0,0) scale(1); } 50% { transform:translate3d(18px,-18px,0) scale(1.05); } }
            @keyframes kalexi-workspace-enter { from { opacity:0; transform:translateY(8px); } to { opacity:1; transform:translateY(0); } }
            @keyframes kalexi-icon-sheen { from { transform:translateX(-160%) rotate(18deg); } to { transform:translateX(180%) rotate(18deg); } }
            .kalexi-workspace-content { animation:kalexi-workspace-enter .42s cubic-bezier(.2,.7,.2,1) both; perspective:1400px; transform-style:preserve-3d; }
            .kalexi-workspace-content .page-header > div:first-child > div:first-child { position:relative; overflow:hidden; isolation:isolate; }
            .kalexi-workspace-content .page-header > div:first-child > div:first-child::after { content:""; position:absolute; inset:-45% auto -45% -35%; width:32%; background:linear-gradient(90deg,transparent,rgba(255,255,255,.72),transparent); transform:translateX(-160%) rotate(18deg); pointer-events:none; }
            .kalexi-workspace-content .page-header:hover > div:first-child > div:first-child::after { animation:kalexi-icon-sheen .85s ease-out both; }
            .kalexi-workspace-content button svg, .kalexi-workspace-content a svg { transition:transform .2s ease, filter .2s ease; }
            .kalexi-workspace-content button:hover svg, .kalexi-workspace-content a:hover svg { transform:translateY(-1px) scale(1.08); filter:drop-shadow(0 2px 3px rgba(13,148,136,.18)); }
            .kalexi-workspace-content [data-slot="card"], .kalexi-workspace-content .rounded-2xl.border, .kalexi-workspace-content .rounded-xl.border { transition:transform .24s ease, box-shadow .24s ease, border-color .24s ease; transform-style:preserve-3d; }
            .kalexi-workspace-content [data-slot="card"]:hover, .kalexi-workspace-content .rounded-2xl.border:hover { transform:translateY(-2px) translateZ(4px) rotateX(.18deg); box-shadow:0 16px 36px rgba(15,47,70,.09); border-color:rgba(13,148,136,.24); }
            @media (prefers-reduced-motion:reduce) { .kalexi-workspace-content, .kalexi-workspace-content [data-slot="card"], .kalexi-workspace-content .rounded-2xl.border, .kalexi-workspace-content .rounded-xl.border, .kalexi-workspace-content button svg, .kalexi-workspace-content a svg { animation:none !important; transition:none !important; transform:none !important; filter:none !important; } }
          `}</style>
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
            <div className="absolute -right-32 -top-32 h-[28rem] w-[28rem] rounded-full bg-cyan-300/10 blur-3xl animate-[kalexi-workspace-float_19s_ease-in-out_infinite]" />
            <div className="absolute -bottom-40 left-[16%] h-[26rem] w-[26rem] rounded-full bg-blue-300/10 blur-3xl animate-[kalexi-workspace-float_23s_ease-in-out_infinite_reverse]" />
            <div className="absolute right-[28%] top-[28%] h-40 w-40 rounded-full border border-teal-500/[0.06] animate-[spin_54s_linear_infinite]" />
          </div>
          <div className="kalexi-workspace-content relative z-10 mx-auto w-full min-w-0 max-w-[1600px] [&>*]:min-w-0">
            {children}
          </div>
        </main>
        <footer className="no-print shrink-0 border-t border-border/80 bg-card/90 px-4 py-2.5 text-center text-[11px] tracking-wide text-muted-foreground">
          {systemStatus.data?.appVersion ? (
            <span title={systemStatus.data.releaseNotes ?? undefined}>
              Kalexi Systems · v{systemStatus.data.appVersion}
            </span>
          ) : APP_VERSION_DISPLAY}
        </footer>
      </div>
    </div>
  );
}

export function BackButton({ fallback = "/dashboard" }: { fallback?: string }) {
  const navigate = useNavigate();

  function goBack() {
    if (window.history.length > 1) {
      window.history.back();
      return;
    }
    navigate({ to: fallback, replace: true });
  }

  return (
    <Button variant="ghost" size="sm" onClick={goBack} aria-label="Go back">
      <ArrowLeft aria-hidden="true" className="mr-1.5 h-4 w-4" />
      Back
    </Button>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  icon,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  icon?: LucideIcon;
}) {
  const PageIcon = icon ?? iconForPage(title);
  return (
    <div className="page-header mb-7 flex flex-wrap items-end justify-between gap-4 border-b border-border/80 pb-6">
      <div className="flex min-w-0 items-center gap-3">
        <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-primary/15 bg-gradient-to-br from-primary/15 via-primary/5 to-transparent text-primary shadow-sm transition-transform duration-200 hover:-translate-y-0.5">
          <PageIcon aria-hidden="true" className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <h1 className="font-display text-[1.65rem] font-semibold tracking-tight text-foreground">{title}</h1>
          {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
        </div>
      </div>
      <div className="max-w-full [&>div]:flex-wrap">{actions}</div>
    </div>
  );
}


