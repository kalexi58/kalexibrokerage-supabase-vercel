import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Eye, EyeOff, Fingerprint } from "lucide-react";
import { startAuthentication } from "@simplewebauthn/browser";
import { supabase } from "@/integrations/supabase/client";
import { isDigitalAgentAccount } from "@/lib/agents.functions";
import { beginPasskeySignIn, finishPasskeySignIn } from "@/lib/passkey.functions";
import {
  lookupLoginIdentity,
  requestPasswordReset,
  recordSignIn,
  signInWithPhone,
  type LoginIdentity,
} from "@/lib/auth.functions";
import { greeting } from "@/lib/rbac";
import { APP_VERSION_DISPLAY } from "@/lib/app-version";
import { getMaintenanceStatus } from "@/lib/maintenance.functions";
import { KalexiMark } from "@/components/KalexiMark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SignInBackdrop } from "@/components/SignInBackdrop";
import { OperationProgress } from "@/components/LoadingStates";

const BOOTSTRAP_EMAIL = "kalemireabdul09@gmail.com";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Kalexi Brokerage Ltd — Secure Staff Sign In" },
      {
        name: "description",
        content:
          "Secure staff access to the Kalexi Brokerage Ltd brokerage management, intelligence and operations system.",
      },
      { property: "og:title", content: "Kalexi Brokerage Ltd — Secure Staff Sign In" },
      {
        property: "og:description",
        content: "Internal brokerage management, intelligence and operations platform.",
      },
      { name: "robots", content: "noindex" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: SignInPage,
});

type Step = "email" | "password" | "activate";
type LoginMethod = "email" | "phone";

function SignInPage() {
  const navigate = useNavigate();
  const releaseQuery = useQuery({
    queryKey: ["maintenance-status"],
    queryFn: () => getMaintenanceStatus({ data: undefined }),
    refetchInterval: 30_000,
    staleTime: 0,
    retry: 1,
  });
  const lookup = useServerFn(lookupLoginIdentity);
  const markSignIn = useServerFn(recordSignIn);
  const phoneSignIn = useServerFn(signInWithPhone);
  const resetPassword = useServerFn(requestPasswordReset);
  const resolveAgentAccount = useServerFn(isDigitalAgentAccount);
  const beginPasskey = useServerFn(beginPasskeySignIn);
  const finishPasskey = useServerFn(finishPasskeySignIn);

  const [step, setStep] = useState<Step>("email");
  const [loginMethod, setLoginMethod] = useState<LoginMethod>("email");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [identity, setIdentity] = useState<LoginIdentity | null>(null);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function sendPasswordReset() {
    setError(null);
    if (!identifier.trim()) {
      setError(`Enter your ${loginMethod === "email" ? "email address" : "phone number"} first.`);
      return;
    }

    setBusy(true);
    try {
      await resetPassword({
        data: {
          identifier: identifier.trim(),
          redirectTo: new URL("/reset-password", window.location.origin).toString(),
        },
      });
      toast.success(
        "If an account matches those details, a password reset link will be sent to its registered email address.",
      );
    } catch (resetError) {
      console.error("[Kalexi password reset request failed]", resetError);
      setError("Unable to request a password reset right now. Check the details and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function submitEmail(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const result = await lookup({ data: { identifier } });
      if (result) {
        setIdentity(result);
        setStep("password");
      } else if (identifier.trim().toLowerCase() === BOOTSTRAP_EMAIL) {
        setStep("activate");
      } else {
        setError("Account not found or not authorized.");
      }
    } catch (err) {
      console.error("[Kalexi login identity lookup failed]", err);
      setError(
        err instanceof Error && err.message !== "Unable to verify this account right now."
          ? err.message
          : "Unable to verify this account right now. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function landingRoute() {
    // Password authentication has already succeeded. Confirm the locally stored
    // session, but never let the optional agent-routing lookup hold up sign-in.
    const { data: sessionData, error } = await supabase.auth.getSession();
    if (error) throw error;
    if (!sessionData.session?.user) {
      throw new Error("Your sign-in session is missing. Please sign in again.");
    }

    let agentTimeout: ReturnType<typeof setTimeout> | undefined;
    try {
      const isAgent = await Promise.race([
        resolveAgentAccount(),
        new Promise<boolean>((resolve) => {
          agentTimeout = setTimeout(() => resolve(false), 2500);
        }),
      ]);
      if (isAgent) return "/agent-portal";
    } catch (agentLookupError) {
      // Optional agent classification must never block a valid password sign-in.
      console.error("[Kalexi agent workspace lookup failed; using staff workspace]", agentLookupError);
    } finally {
      if (agentTimeout) clearTimeout(agentTimeout);
    }

    const saved = window.localStorage.getItem("kalexi:last-workspace");
    if (saved && saved.startsWith("/") && !saved.startsWith("//") &&
      !["/", "/maintenance", "/reset-password"].includes(saved) &&
      !saved.startsWith("/client-register/") && !saved.startsWith("/verify/")) {
      return saved;
    }
    return "/dashboard";
  }

  useEffect(() => {
    let active = true;
    void supabase.auth.getSession().then(async ({ data, error: sessionError }) => {
      if (!active || sessionError || !data.session) return;
      try {
        const destination = await landingRoute();
        if (active) await navigate({ to: destination as never, replace: true });
      } catch (error) {
        console.error("[Kalexi saved workspace restore failed]", error);
      }
    });
    return () => {
      active = false;
    };
  }, [navigate]);

  async function openWorkspace() {
    try {
      await navigate({ to: await landingRoute(), replace: true });
    } catch (workspaceError) {
      console.error("[Kalexi workspace resolution failed]", workspaceError);
      setBusy(false);
      setError(
        workspaceError instanceof Error
          ? `Sign-in succeeded, but workspace verification failed: ${workspaceError.message}`
          : "Sign-in succeeded, but workspace verification failed. Please sign in again.",
      );
    }
  }

  async function submitPassword(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (loginMethod === "email") {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: identifier.trim().toLowerCase(),
          password,
        });
        if (signInError) throw signInError;
      } else {
        const { session } = await phoneSignIn({
          data: { phone: identifier.trim(), password },
        });
        const { error: sessionError } = await supabase.auth.setSession(session);
        if (sessionError) throw sessionError;
      }
    } catch (signInError) {
      console.error("[Kalexi password sign-in failed]", signInError);
      setBusy(false);
      setError("Incorrect password or sign-in details. Please try again.");
      return;
    }
    // Audit logging is useful, but it is not part of authentication. Do not
    // make the user wait for an optional activity write before opening the app.
    void markSignIn().catch((error) => {
      console.error("[Kalexi login activity could not be recorded]", error);
    });
    await openWorkspace();
  }

  async function submitPasskeySignIn() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const options = await beginPasskey();
      const response = await startAuthentication({ optionsJSON: options });
      const { tokenHash } = await finishPasskey({ data: { response } });
      const { error: verifyError } = await supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type: "magiclink",
      });
      if (verifyError) throw verifyError;
      void markSignIn().catch((activityError) => {
        console.error("[Kalexi passkey sign-in activity could not be recorded]", activityError);
      });
      await openWorkspace();
    } catch (passkeyError) {
      console.error("[Kalexi passkey sign-in failed]", passkeyError);
      setBusy(false);
      setError(
        passkeyError instanceof Error
          ? passkeyError.message
          : "Passkey sign-in failed. Use your password instead.",
      );
    }
  }

  async function activate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < 12) {
      setError("Use at least 12 characters for the Super Admin password.");
      return;
    }
    if (password !== confirm) {
      setError("The two passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const { error: signUpError } = await supabase.auth.signUp({
        email: identifier.trim().toLowerCase(),
        password,
        options: { data: { full_name: "Kalemire Abdulrahuman" } },
      });
      if (signUpError) throw signUpError;
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: identifier.trim().toLowerCase(),
        password,
      });
      if (signInError) throw signInError;
    } catch (activationError) {
      console.error("[Kalexi Super Admin activation failed]", activationError);
      setBusy(false);
      setError(
        activationError instanceof Error
          ? activationError.message
          : "Account activation failed. Please try again.",
      );
      return;
    }
    void markSignIn().catch((error) => {
      console.error("[Kalexi login activity could not be recorded]", error);
    });
    toast.success("Super Admin account activated.");
    await openWorkspace();
  }

  return (
    <div className="relative flex min-h-svh flex-col bg-navy text-navy-foreground">
      <SignInBackdrop />
      <header className="relative flex items-center justify-between gap-3 px-5 py-5 sm:px-8">
        <p className="text-xs font-medium text-navy-foreground/65">
          KALEXI <span className="font-normal">/ SECURE ACCESS</span>
        </p>
        <span className="flex items-center gap-2 text-xs text-navy-foreground/65">
          <span className="h-1.5 w-1.5 rounded-full bg-gold" />
          Brokerage operations
        </span>
      </header>
      <main className="relative flex flex-1 items-center justify-center px-5 py-8">
        <div className="w-full max-w-sm">
          <div className="mb-6 text-center">
            <KalexiMark className="mx-auto mb-4 h-14 w-14" />
            <h1 className="font-display text-2xl font-semibold">Welcome to Kalexi</h1>
            <p className="mt-2 text-sm text-navy-foreground/75">
              Brokerage Management &amp; Operations
            </p>
          </div>
          <div className="signin-panel rounded-lg p-5 sm:p-6">
            {busy ? (
              <div className="mb-4">
                <OperationProgress
                  className="border-white/20 bg-black/20 text-navy-foreground"
                  message={
                    step === "email"
                      ? "Verifying your account…"
                      : step === "password"
                        ? "Verifying your sign-in details…"
                        : "Activating your account…"
                  }
                />
              </div>
            ) : null}
            {step === "email" && (
              <form onSubmit={submitEmail} className="space-y-5">
                <div>
                  <p className="text-xs font-medium uppercase text-gold">
                    Staff &amp; agent sign-in
                  </p>
                  <h2 className="mt-1 font-display text-lg font-semibold">Your workspace awaits</h2>
                  <p className="mt-2 text-sm text-muted-foreground">
                    Choose how you want to sign in.
                  </p>
                </div>
                <div
                  aria-label="Sign-in method"
                  className="grid grid-cols-2 rounded-md border border-white/15 bg-black/10 p-1"
                  role="tablist"
                >
                  {(
                    [
                      ["email", "Email"],
                      ["phone", "Phone number"],
                    ] as const
                  ).map(([method, label]) => (
                    <button
                      key={method}
                      type="button"
                      role="tab"
                      aria-selected={loginMethod === method}
                      className={`rounded px-3 py-2 text-sm font-medium transition-colors ${
                        loginMethod === method
                          ? "bg-gold text-gold-foreground"
                          : "text-navy-foreground/75 hover:bg-white/10"
                      }`}
                      onClick={() => {
                        setLoginMethod(method);
                        setIdentifier("");
                        setIdentity(null);
                        setError(null);
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="login-identifier">
                    {loginMethod === "email" ? "Email address" : "Phone number"}
                  </Label>
                  <Input
                    id="login-identifier"
                    type={loginMethod === "email" ? "email" : "tel"}
                    autoComplete="username"
                    required
                    maxLength={255}
                    value={identifier}
                    onChange={(e) =>
                      setIdentifier(
                        loginMethod === "email" ? e.target.value.toLowerCase() : e.target.value,
                      )
                    }
                    placeholder={loginMethod === "email" ? "name@kalexi.co" : "+256 700 000000"}
                  />
                </div>
                {error ? <p className="text-sm text-destructive">{error}</p> : null}
                <Button
                  type="submit"
                  className="w-full bg-gold text-gold-foreground hover:bg-gold/90"
                  disabled={busy}
                >
                  {busy ? "Checking…" : "Continue"}
                </Button>
                <button
                  type="button"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-md border border-white/20 bg-white/5 px-4 py-2.5 text-sm font-medium text-navy-foreground transition-colors hover:bg-white/10 disabled:opacity-50"
                  onClick={() => void submitPasskeySignIn()}
                  disabled={busy}
                >
                  <Fingerprint className="h-4 w-4" aria-hidden="true" />
                  Sign in with a passkey
                </button>
                <button
                  type="button"
                  className="w-full text-sm text-navy-foreground/75 underline underline-offset-4 hover:text-navy-foreground disabled:opacity-50"
                  onClick={() => void sendPasswordReset()}
                  disabled={busy}
                >
                  Forgot your password?
                </button>
              </form>
            )}

            {step === "password" && (
              <form onSubmit={submitPassword} className="space-y-5">
                {identity ? (
                  <div className="rounded-lg border bg-card p-4 shadow-[var(--shadow-panel)]">
                    <div className="flex items-center gap-4">
                      {identity.photoUrl ? (
                        <img
                          src={identity.photoUrl}
                          alt={identity.fullName}
                          className="h-14 w-14 rounded-full object-cover"
                        />
                      ) : (
                        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-navy text-lg font-semibold text-gold">
                          {identity.fullName.slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-sm text-muted-foreground">
                          {greeting()}, {identity.fullName.split(" ")[0]}.
                        </p>
                        <p className="truncate font-display font-semibold">{identity.fullName}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {identity.jobTitle ?? "Kalexi staff"}
                          {identity.department ? ` · ${identity.department}` : ""}
                        </p>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div>
                    <p className="label-caps">Phone sign-in</p>
                    <h2 className="mt-1 font-display text-lg font-semibold">Enter your password</h2>
                    <p className="mt-2 text-sm text-muted-foreground">
                      Use the password for the phone number you entered.
                    </p>
                  </div>
                )}

                <div className="space-y-2">
                  <Label htmlFor="password">Password</Label>
                  <div className="relative">
                    <Input
                      id="password"
                      className="pr-10"
                      type={passwordVisible ? "text" : "password"}
                      autoComplete="current-password"
                      required
                      autoFocus
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                    <button
                      type="button"
                      className="absolute inset-y-0 right-0 inline-flex w-10 items-center justify-center text-muted-foreground hover:text-foreground"
                      aria-label={passwordVisible ? "Hide password" : "Show password"}
                      aria-pressed={passwordVisible}
                      onClick={() => setPasswordVisible((visible) => !visible)}
                    >
                      {passwordVisible ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>
                {error ? <p className="text-sm text-destructive">{error}</p> : null}
                <Button type="submit" className="w-full" disabled={busy}>
                  {busy ? "Authenticating…" : "Open my workspace"}
                </Button>
                <button
                  type="button"
                  className="w-full text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground disabled:opacity-50"
                  onClick={() => void sendPasswordReset()}
                  disabled={busy}
                >
                  Forgot your password?
                </button>
                <Button
                  variant="ghost"
                  type="button"
                  className="w-full text-xs text-muted-foreground hover:text-foreground"
                  onClick={() => {
                    setStep("email");
                    setPassword("");
                    setError(null);
                  }}
                >
                  Use a different account
                </Button>
              </form>
            )}

            {step === "activate" && (
              <form onSubmit={activate} className="space-y-5">
                <div>
                  <p className="label-caps">First-time activation</p>
                  <h2 className="mt-1 font-display text-2xl font-semibold">
                    Create your Super Admin password
                  </h2>
                  <p className="mt-2 text-sm text-muted-foreground">
                    This account has not been activated yet. Choose a strong password of at least 12
                    characters. It is stored only as a secure hash.
                  </p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="newpw">New password</Label>
                  <Input
                    id="newpw"
                    type="password"
                    autoComplete="new-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="confirmpw">Confirm password</Label>
                  <Input
                    id="confirmpw"
                    type="password"
                    autoComplete="new-password"
                    required
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                  />
                </div>
                {error ? <p className="text-sm text-destructive">{error}</p> : null}
                <Button type="submit" className="w-full" disabled={busy}>
                  {busy ? "Activating…" : "Activate account"}
                </Button>
              </form>
            )}
          </div>
          <p className="mt-4 text-center text-xs text-navy-foreground/65">
            Need account access? Contact your Kalexi administrator.
          </p>
        </div>
      </main>
      <footer className="relative px-5 pb-6 text-center text-xs text-navy-foreground/60">
        <p className="font-medium text-navy-foreground/85">KALEXI BROKERAGE LTD</p>
        <p className="mt-1">Authorised staff and digital agents only</p>
        <p className="mt-1">{releaseQuery.data?.appVersion ? `Kalexi Systems · v${releaseQuery.data.appVersion}` : APP_VERSION_DISPLAY}</p>
      </footer>
    </div>
  );
}
