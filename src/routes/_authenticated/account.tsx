import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { startRegistration } from "@simplewebauthn/browser";
import { Download, Fingerprint, ShieldCheck, Smartphone, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { MediaGallery } from "@/components/MediaGallery";
import { AvatarUploader } from "@/components/StaffAvatar";
import { AppShell, PageHeader } from "@/components/AppShell";
import { DocumentExportToolbar } from "@/components/DocumentExportToolbar";
import { useRefreshSession, useSession } from "@/hooks/useSession";
import { completePasswordChange, recordPasswordChange } from "@/lib/auth.functions";
import { getCompanyBranding } from "@/lib/brand.functions";
import {
  beginPasskeyRegistration,
  deletePasskey,
  finishPasskeyRegistration,
  getPasskeyState,
} from "@/lib/passkey.functions";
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
  const getBranding = useServerFn(getCompanyBranding);
  const loadPasskeyState = useServerFn(getPasskeyState);
  const beginDeviceRegistration = useServerFn(beginPasskeyRegistration);
  const finishDeviceRegistration = useServerFn(finishPasskeyRegistration);
  const revokeDevice = useServerFn(deletePasskey);
  const [isMobileDevice, setIsMobileDevice] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [identityDraft, setIdentityDraft] = useState({ fullName: "", email: "", phone: "" });
  const [savingIdentity, setSavingIdentity] = useState(false);
  const [emailChangePending, setEmailChangePending] = useState(false);
  const [preferences, setPreferences] = useState<InterfacePreferences>(
    DEFAULT_INTERFACE_PREFERENCES,
  );
  const companyBrandingQuery = useQuery({
    queryKey: ["company-branding"],
    queryFn: () => getBranding({ data: undefined }),
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });
  const passkeyQuery = useQuery({
    queryKey: ["passkey-state", session?.userId],
    enabled: !!session?.userId && isMobileDevice,
    queryFn: () => loadPasskeyState(),
    retry: 0,
  });

  useEffect(() => {
    const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    setIsMobileDevice(
      mobile && window.isSecureContext && typeof window.PublicKeyCredential !== "undefined",
    );
  }, []);

  const registerDeviceUnlock = useMutation({
    mutationFn: async () => {
      if (!isMobileDevice) throw new Error("Device unlock can only be enabled on a supported mobile device.");
      const { options } = await beginDeviceRegistration();
      const response = await startRegistration({ optionsJSON: options });
      const friendlyName = /iphone|ipad|ipod/i.test(navigator.userAgent)
        ? "iPhone / iPad"
        : "Android device";
      await finishDeviceRegistration({
        data: {
          response: response as unknown as Record<string, unknown>,
          friendlyName,
        },
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["passkey-state", session?.userId] });
      toast.success("Device unlock enabled.");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const removeDeviceUnlock = useMutation({
    mutationFn: (credentialId: string) => revokeDevice({ data: { credentialId } }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["passkey-state", session?.userId] });
      toast.success("Device unlock removed.");
    },
    onError: (error: Error) => toast.error(error.message),
  });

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

  const p = session?.profile;

  const change = useMutation({
    mutationFn: async () => {
      if (password.length < 10) throw new Error("Use at least 10 characters.");
      if (password !== confirm) throw new Error("Passwords do not match.");
      if (p?.must_change_password) {
        await completePasswordChange({ data: { password } });
      } else {
        if (!currentPassword) throw new Error("Enter your current password.");
        const { error } = await supabase.auth.updateUser({
          password,
          current_password: currentPassword,
        });
        if (error) throw error;
        await recordPasswordChange();
      }
    },
    onSuccess: async () => {
      setPassword("");
      setConfirm("");
      setCurrentPassword("");
      refresh();
      await queryClient.invalidateQueries({ queryKey: ["session"] });
      toast.success("Password updated");
      if (p?.must_change_password) window.location.replace("/dashboard");
    },
    onError: (e: Error) => toast.error(e.message),
  });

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

  if (p?.must_change_password) {
    return (
      <AppShell>
        <PageHeader
          title="Secure your account"
          description="Your administrator issued a temporary password. Set your private password before opening the workspace."
        />
        <Card className="mx-auto w-full max-w-xl border-primary/20 shadow-[var(--shadow-raised)]">
          <CardContent className="space-y-5 p-6 sm:p-8">
            <div className="flex items-center gap-3 rounded-xl bg-primary/5 p-4">
              <ShieldCheck className="h-7 w-7 shrink-0 text-primary" />
              <div>
                <p className="font-semibold">First sign-in security setup</p>
                <p className="text-sm text-muted-foreground">Your temporary password will be replaced. You do not need to enter it again.</p>
              </div>
            </div>
            <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); change.mutate(); }}>
              <div className="space-y-2">
                <Label htmlFor="first-login-new-password">New password</Label>
                <Input id="first-login-new-password" type="password" autoComplete="new-password" minLength={10} required value={password} onChange={(event) => setPassword(event.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="first-login-confirm-password">Confirm new password</Label>
                <Input id="first-login-confirm-password" type="password" autoComplete="new-password" minLength={10} required value={confirm} onChange={(event) => setConfirm(event.target.value)} />
              </div>
              <p className="text-xs text-muted-foreground">Use at least 10 characters. Your password is securely managed by Kalexi authentication.</p>
              <Button type="submit" className="w-full" disabled={change.isPending}>
                {change.isPending ? "Securing account…" : "Save new password and continue"}
              </Button>
            </form>
          </CardContent>
        </Card>
      </AppShell>
    );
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
              <div className="document-print-root employee-id-print-root grid gap-4 md:grid-cols-2">
                <div className="employee-id-print-page">
                  <div className="employee-id-card employee-id-card-front mx-auto flex min-h-[210px] w-full max-w-md flex-col overflow-hidden rounded-xl border border-slate-300 bg-white text-slate-900 shadow-sm">
                    <div className="flex items-center justify-between gap-3 bg-slate-950 px-4 py-3 text-white">
                      <div className="flex min-w-0 items-center gap-3">
                        {companyBrandingQuery.data?.logoUrl ? <img src={companyBrandingQuery.data.logoUrl} alt="Kalexi company logo" className="h-10 w-10 rounded bg-white object-contain p-1" /> : <div className="grid h-10 w-10 place-items-center rounded border border-white/30 text-[7px] text-white">LOGO</div>}
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold tracking-[0.12em]">KALEXI BROKERAGE LTD</p>
                          <p className="text-[9px] tracking-[0.12em] text-slate-300">EMPLOYEE IDENTIFICATION</p>
                        </div>
                      </div>
                      <span className="shrink-0 rounded border border-white/30 px-2 py-1 text-[9px] font-semibold">OFFICIAL</span>
                    </div>
                    <div className="flex flex-1 items-center gap-4 p-4">
                      {p.photo_url ? <img src={p.photo_url} alt="" className="h-24 w-20 shrink-0 rounded-md border object-cover" /> : <div className="grid h-24 w-20 shrink-0 place-items-center rounded-md bg-slate-100 text-2xl font-semibold text-slate-500">{(p.full_name ?? "K").slice(0, 1).toUpperCase()}</div>}
                      <div className="min-w-0 space-y-1">
                        <p className="break-words text-base font-bold">{p.full_name ?? "Kalexi Staff"}</p>
                        <p className="text-xs text-slate-600">{p.job_title ?? "Staff Member"}</p>
                        <p className="text-xs text-slate-600">{p.department ?? "Kalexi Brokerage"}</p>
                        <p className="break-all text-[10px] text-slate-500">{p.email ?? ""}</p>
                        <p className="pt-1 text-xs font-bold tracking-wide">KBL-EMP-{session.userId.replaceAll("-", "").slice(0, 8).toUpperCase()}</p>
                      </div>
                    </div>
                    <div className="flex items-center justify-between border-t px-4 py-2 text-[9px] text-slate-500">
                      <span>Authorized personnel</span><span>Property · Brokerage · Operations</span>
                    </div>
                  </div>
                </div>
                <div className="employee-id-print-page">
                  <div className="employee-id-card employee-id-card-back mx-auto flex min-h-[210px] w-full max-w-md flex-col overflow-hidden rounded-xl border border-slate-300 bg-white text-slate-900 shadow-sm">
                    <div className="flex items-center gap-3 bg-slate-950 px-4 py-3 text-white">
                      {companyBrandingQuery.data?.logoUrl ? <img src={companyBrandingQuery.data.logoUrl} alt="Kalexi company logo" className="h-9 w-9 rounded bg-white object-contain p-1" /> : <div className="grid h-9 w-9 place-items-center rounded border border-white/30 text-[7px] text-white">LOGO</div>}
                      <div><p className="text-xs font-bold tracking-[0.12em]">KALEXI BROKERAGE LTD</p><p className="text-[9px] text-slate-300">EMPLOYEE ID · REVERSE</p></div>
                    </div>
                    <div className="flex flex-1 flex-col justify-between p-4">
                      <div className="space-y-2 text-xs text-slate-700">
                        <p className="font-semibold text-slate-900">Company property</p>
                        <p>This identification card remains the property of Kalexi Brokerage Ltd and must be returned when employment ends or when requested by management.</p>
                        <p>If found, please return it to Kalexi Brokerage Ltd or contact the company using the official details below.</p>
                      </div>
                      <div className="mt-3 border-t border-slate-200 pt-2 text-[10px] text-slate-600">
                        <p className="font-semibold text-slate-900">info@kalexibrokerage.com</p>
                        <p>www.kalexibrokerage.com</p>
                        <p className="mt-1">Employee reference: KBL-EMP-{session.userId.replaceAll("-", "").slice(0, 8).toUpperCase()}</p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              <div className="employee-id-actions flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-muted-foreground">{companyBrandingQuery.data?.logoUrl ? "Download both sides as a two-page PDF using your browser’s Save as PDF option." : "The current Brand Center logo must finish loading before this ID can be downloaded."}</p>
                <Button variant="outline" onClick={() => window.print()} disabled={companyBrandingQuery.isLoading || !companyBrandingQuery.data?.logoUrl}>
                  <Download className="mr-2 h-4 w-4" />
                  Download front and back
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : null}

        {isMobileDevice ? (
          <Card className="border-primary/15 shadow-[var(--shadow-panel)]">
            <CardContent className="space-y-4 p-6">
              <div className="flex items-start gap-3">
                <div className="rounded-xl bg-primary/10 p-2 text-primary"><Fingerprint className="h-6 w-6" /></div>
                <div className="min-w-0">
                  <p className="label-caps">Mobile device unlock</p>
                  <p className="mt-1 text-sm text-muted-foreground">Use your phone’s built-in Face ID, fingerprint or screen-lock verification where the device supports a device-bound credential.</p>
                </div>
              </div>
              {passkeyQuery.isLoading ? <p className="text-sm text-muted-foreground">Checking registered devices…</p> : null}
              {passkeyQuery.isError ? <p className="text-sm text-destructive">Device security settings could not be loaded. Refresh this page and try again.</p> : null}
              <div className="space-y-2">
                {(passkeyQuery.data?.devices ?? []).map((device: { credential_id: string; friendly_name: string; device_type: string; backed_up: boolean; created_at: string }) => (
                  <div key={device.credential_id} className="flex items-center justify-between gap-3 rounded-lg border p-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{device.friendly_name}</p>
                      <p className="text-xs text-muted-foreground">{device.device_type === "singleDevice" && !device.backed_up ? "Device-bound" : "Backup status reported by device"} · Added {new Date(device.created_at).toLocaleDateString()}</p>
                    </div>
                    <Button type="button" size="sm" variant="ghost" disabled={removeDeviceUnlock.isPending} onClick={() => removeDeviceUnlock.mutate(device.credential_id)} aria-label="Remove device unlock"><Trash2 className="h-4 w-4" /></Button>
                  </div>
                ))}
              </div>
              <Button type="button" className="w-full" onClick={() => registerDeviceUnlock.mutate()} disabled={registerDeviceUnlock.isPending || passkeyQuery.isLoading}>
                <Smartphone className="mr-2 h-4 w-4" />
                {registerDeviceUnlock.isPending ? "Connecting device…" : "Enable this device"}
              </Button>
              <p className="text-xs text-muted-foreground">Kalexi never receives your fingerprint, face scan or device PIN. Credentials reported as cloud-backed or usable across multiple devices are rejected. Some iPhones may only offer synced passkeys, which this setting will not accept.</p>
            </CardContent>
          </Card>
        ) : null}

        <Card className="shadow-[var(--shadow-panel)]">
          <CardContent className="space-y-4 p-6">
            <p className="label-caps">Change password</p>
            {!p?.must_change_password ? (
              <div className="space-y-2">
                <Label htmlFor="current-password">Current password</Label>
                <Input id="current-password" type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
              </div>
            ) : null}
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
