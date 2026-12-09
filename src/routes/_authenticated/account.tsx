import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { MediaGallery } from "@/components/MediaGallery";
import { AvatarUploader } from "@/components/StaffAvatar";
import { AppShell, PageHeader } from "@/components/AppShell";
import { useRefreshSession, useSession } from "@/hooks/useSession";
import { completePasswordChange } from "@/lib/auth.functions";
import { ROLE_LABEL } from "@/lib/rbac";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { DEFAULT_INTERFACE_PREFERENCES } from "@/hooks/useInterfaceTheme";

type ThemeMode = "light" | "dark" | "system";
type Density = "comfortable" | "compact";
type Accent = "kalexi" | "ocean" | "forest" | "violet" | "gold";
type InterfacePreferences = {
  theme_mode: ThemeMode;
  density: Density;
  accent: Accent;
};

const preferenceKey = (userId?: string) => ["user-interface-preferences", userId];
const parseThemeMode = (value: string): ThemeMode =>
  value === "dark" || value === "system" ? value : "light";
const parseDensity = (value: string): Density =>
  value === "compact" ? "compact" : "comfortable";
const parseAccent = (value: string): Accent =>
  value === "ocean" || value === "forest" || value === "violet" || value === "gold"
    ? value
    : "kalexi";

export const Route = createFileRoute("/_authenticated/account")({
  head: () => ({
    meta: [
      { title: "My Account — Kalexi Brokerage" },
      { name: "description", content: "Manage your Kalexi staff account and password." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AccountPage,
});

function AccountPage() {
  const { data: session } = useSession();
  const refresh = useRefreshSession();
  const queryClient = useQueryClient();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [identityDraft, setIdentityDraft] = useState({ fullName: "", email: "", phone: "" });
  const [savingIdentity, setSavingIdentity] = useState(false);
  const [emailChangePending, setEmailChangePending] = useState(false);
  const [preferences, setPreferences] = useState<InterfacePreferences>(
    DEFAULT_INTERFACE_PREFERENCES,
  );
  const savedPreferences = useQuery({
    queryKey: preferenceKey(session?.userId),
    enabled: !!session?.userId,
    queryFn: async (): Promise<InterfacePreferences> => {
      if (!session) return DEFAULT_INTERFACE_PREFERENCES;
      const { data, error } = await supabase
        .from("user_preferences")
        .select("theme_mode, density, accent")
        .eq("user_id", session.userId)
        .maybeSingle();
      if (error) throw error;
      return {
        theme_mode: parseThemeMode(data?.theme_mode ?? "light"),
        density: parseDensity(data?.density ?? "comfortable"),
        accent: parseAccent(data?.accent ?? "kalexi"),
      };
    },
  });

  useEffect(() => {
    if (savedPreferences.data) setPreferences(savedPreferences.data);
  }, [savedPreferences.data]);

  const savePreferences = useMutation({
    mutationFn: async () => {
      if (!session) throw new Error("Sign in to save your preferences.");
      const { error } = await supabase.from("user_preferences").upsert({
        user_id: session.userId,
        ...preferences,
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: preferenceKey(session?.userId) });
      toast.success("Appearance preferences saved");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const change = useMutation({
    mutationFn: async () => {
      if (password.length < 10) throw new Error("Use at least 10 characters.");
      if (password !== confirm) throw new Error("Passwords do not match.");
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      await completePasswordChange();
    },
    onSuccess: () => {
      setPassword("");
      setConfirm("");
      refresh();
      toast.success("Password updated");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const p = session?.profile;

  useEffect(() => {
    if (p) setIdentityDraft({ fullName: p.full_name ?? "", email: p.email ?? "", phone: p.phone ?? "" });
  }, [p?.full_name, p?.email, p?.phone]);

  async function saveIdentity() {
    if (!session || !p) return;
    if (identityDraft.fullName.trim().length < 2 || !identityDraft.email.trim() || !identityDraft.phone.trim()) {
      toast.error("Enter your name, email and phone number.");
      return;
    }
    setSavingIdentity(true);
    try {
      const { error: profileError } = await supabase.from("profiles").update({
        full_name: identityDraft.fullName.trim(), phone: identityDraft.phone.trim(),
      }).eq("id", session.userId);
      if (profileError) throw profileError;
      if (identityDraft.email.trim().toLowerCase() !== (p.email ?? "").toLowerCase()) {
        const { error: emailError } = await supabase.auth.updateUser(
          { email: identityDraft.email.trim().toLowerCase() },
          { emailRedirectTo: new URL("/account", window.location.origin).toString() },
        );
        if (emailError) throw emailError;
        setEmailChangePending(true);
        toast.success("Profile saved. Confirm the email-change links before the new email becomes your sign-in address.");
      } else {
        toast.success("Your account details were updated.");
      }
      refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Account details could not be saved.");
    } finally {
      setSavingIdentity(false);
    }
  }

  return (
    <AppShell>
      <PageHeader title="My account" description="Your staff identity and sign-in security." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="shadow-[var(--shadow-panel)]">
          <CardContent className="space-y-4 p-6">
            <div>
              <p className="label-caps">Appearance</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Personal workspace settings do not change official document branding.
              </p>
            </div>
            {savedPreferences.error ? (
              <p role="alert" className="text-sm text-destructive">
                Could not load saved preferences: {savedPreferences.error.message}
              </p>
            ) : null}
            <div className="space-y-2">
              <Label htmlFor="theme-mode">Theme</Label>
              <select
                id="theme-mode"
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={preferences.theme_mode}
                onChange={(event) =>
                  setPreferences((current) => ({
                    ...current,
                    theme_mode: parseThemeMode(event.target.value),
                  }))
                }
              >
                <option value="light">Light</option>
                <option value="dark">Dark</option>
                <option value="system">System</option>
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="interface-density">Layout density</Label>
              <select
                id="interface-density"
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={preferences.density}
                onChange={(event) =>
                  setPreferences((current) => ({
                    ...current,
                    density: parseDensity(event.target.value),
                  }))
                }
              >
                <option value="comfortable">Comfortable</option>
                <option value="compact">Compact</option>
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="interface-accent">Workspace accent</Label>
              <select
                id="interface-accent"
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={preferences.accent}
                onChange={(event) =>
                  setPreferences((current) => ({
                    ...current,
                    accent: parseAccent(event.target.value),
                  }))
                }
              >
                <option value="kalexi">Kalexi green</option>
                <option value="ocean">Ocean blue</option>
                <option value="forest">Forest</option>
                <option value="violet">Violet</option>
                <option value="gold">Gold</option>
              </select>
            </div>
            <Button
              onClick={() => savePreferences.mutate()}
              disabled={!session || savedPreferences.isLoading || savePreferences.isPending}
            >
              {savePreferences.isPending ? "Saving…" : "Save appearance"}
            </Button>
          </CardContent>
        </Card>
        <Card className="shadow-[var(--shadow-panel)]">
          <CardContent className="p-6">
            <p className="label-caps mb-3">Staff identity</p>
            {session ? (
              <div className="mb-5">
                <AvatarUploader
                  userId={session.userId}
                  name={p?.full_name}
                  photoUrl={p?.photo_url}
                  onUploaded={async (path) => {
                    const { error } = await supabase
                      .from("profiles")
                      .update({ photo_url: path })
                      .eq("id", session.userId);
                    if (error) throw new Error(error.message);
                    refresh();
                    toast.success("Profile photo updated");
                  }}
                />
              </div>
            ) : null}
            <div className="mb-5 grid gap-3">
              <div className="space-y-1"><Label htmlFor="staff-full-name">Full name</Label><Input id="staff-full-name" value={identityDraft.fullName} onChange={e => setIdentityDraft(v => ({ ...v, fullName: e.target.value }))} /></div>
              <div className="space-y-1"><Label htmlFor="staff-email">Login email</Label><Input id="staff-email" type="email" value={identityDraft.email} onChange={e => setIdentityDraft(v => ({ ...v, email: e.target.value }))} /></div>
              <div className="space-y-1"><Label htmlFor="staff-phone">Phone number</Label><Input id="staff-phone" type="tel" value={identityDraft.phone} onChange={e => setIdentityDraft(v => ({ ...v, phone: e.target.value }))} /></div>
              <Button onClick={() => void saveIdentity()} disabled={savingIdentity}>{savingIdentity ? "Saving…" : "Save account details"}</Button>
              {emailChangePending ? <p className="text-xs text-muted-foreground">Email change pending confirmation. Your current email remains active until confirmation is complete.</p> : null}
            </div>
            <dl className="space-y-3 text-sm">
              {[
                ["Name", p?.full_name ?? "—"],
                ["Email", p?.email ?? "—"],
                ["Job title", p?.job_title ?? "—"],
                ["Department", p?.department ?? "—"],
                ["Roles", (session?.roles ?? []).map((r) => ROLE_LABEL[r]).join(", ") || "—"],
              ].map(([k, v]) => (
                <div key={k} className="flex gap-4">
                  <dt className="w-28 shrink-0 text-muted-foreground">{k}</dt>
                  <dd className="font-medium">{v}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>

        {session && p ? (
          <Card className="shadow-[var(--shadow-panel)]">
            <CardContent className="space-y-4 p-6">
              <div className="employee-id-card mx-auto flex min-h-[210px] max-w-md overflow-hidden rounded-xl border border-slate-300 bg-white text-slate-900 shadow-sm">
                <div className="flex w-full flex-col">
                  <div className="flex items-center justify-between bg-slate-950 px-4 py-3 text-white">
                    <div>
                      <p className="text-xs font-bold tracking-[0.18em]">KALEXI</p>
                      <p className="text-[9px] tracking-[0.12em] text-slate-300">BROKERAGE LTD · STAFF ID</p>
                    </div>
                    <span className="rounded border border-white/30 px-2 py-1 text-[9px] font-semibold">OFFICIAL</span>
                  </div>
                  <div className="flex flex-1 items-center gap-4 p-4">
                    {p.photo_url ? (
                      <img src={p.photo_url} alt="" className="h-24 w-20 rounded-md border object-cover" />
                    ) : (
                      <div className="grid h-24 w-20 shrink-0 place-items-center rounded-md bg-slate-100 text-2xl font-semibold text-slate-500">
                        {(p.full_name ?? "K").slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0 space-y-1">
                      <p className="break-words text-base font-bold">{p.full_name ?? "Kalexi Staff"}</p>
                      <p className="text-xs text-slate-600">{p.job_title ?? "Staff Member"}</p>
                      <p className="text-xs text-slate-600">{p.department ?? "Kalexi Brokerage"}</p>
                      <p className="break-all text-[10px] text-slate-500">{p.email ?? ""}</p>
                      <p className="pt-1 text-xs font-bold tracking-wide">
                        KBL-EMP-{session.userId.replaceAll("-", "").slice(0, 8).toUpperCase()}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between border-t px-4 py-2 text-[9px] text-slate-500">
                    <span>Property · Brokerage · Operations</span>
                    <span>Authorized personnel</span>
                  </div>
                </div>
              </div>
              <div className="employee-id-actions flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-muted-foreground">Use the print dialog and select “Save as PDF” to download your ID card.</p>
                <Button variant="outline" onClick={() => window.print()}>
                  <Download className="mr-2 h-4 w-4" />
                  Download / print ID
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : null}

        <Card className="shadow-[var(--shadow-panel)]">
          <CardContent className="space-y-3 p-6">
            <p className="label-caps">Device biometric unlock</p>
            <p className="text-sm text-muted-foreground">
              Kalexi's browser version currently uses your account password. Fingerprint, Face ID
              and device PIN unlock will be enabled through a native device-authentication layer.
              This is intentionally not registered as a cloud-synced passkey.
            </p>
            <p className="text-xs text-muted-foreground">
              No fingerprint, face scan or device PIN is collected or stored by Kalexi.
            </p>
          </CardContent>
        </Card>

        <Card className="shadow-[var(--shadow-panel)]">
          <CardContent className="space-y-4 p-6">
            <p className="label-caps">Change password</p>
            <div className="space-y-2">
              <Label>New password</Label>
              <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Confirm new password</Label>
              <Input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </div>
            <Button onClick={() => change.mutate()} disabled={change.isPending}>
              {change.isPending ? "Updating…" : "Update password"}
            </Button>
          </CardContent>
        </Card>
      </div>
      {session ? (
        <div className="mt-6">
          <MediaGallery parentType="profiles" parentId={session.userId} title="My photos & videos" description="Personal record media — profile photos, field recordings and evidence you captured." />
        </div>
      ) : null}

    </AppShell>
  );
}
