import { createFileRoute, useParams } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { resolveAgentUploadFormat, type AgentUploadKind } from "@/lib/agent-upload";
import { createAgentUpload, getAgentCampaign, matchAgentRegistry, submitAgentApplication } from "@/lib/agents.functions";
import { KalexiMark } from "@/components/KalexiMark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/join/$token")({
  head: () => ({
    meta: [
      { title: "Become a Kalexi Digital Agent" },
      { name: "description", content: "Apply to join the Kalexi Brokerage Digital Agent Programme." },
      { property: "og:title", content: "Become a Kalexi Digital Agent" },
      { property: "og:description", content: "Apply to join the Kalexi Brokerage Digital Agent Programme." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: JoinPage,
});

const STEPS = ["Personal", "Identity", "Payment", "Declarations", "Review"];
type K = "regId"|"village"|"fullName"|"phone"|"email"|"dateOfBirth"|"gender"|"nationality"|"address"|"district"|"occupation"|"idType"|"idNumber"|"paymentMethod"|"paymentProvider"|"paymentAccountName"|"paymentAccountNumber"|"password"|"password2";
type F = Partial<Record<K, string>>;
type FK = "photo"|"idFront"|"idBack";

function JoinPage() {
  const { token } = useParams({ from: "/join/$token" });
  const campaign = useQuery({ queryKey: ["agent-campaign", token], queryFn: () => getAgentCampaign({ data: { token } }) });
  const [step, setStep] = useState(0);
  const [f, setF] = useState<F>({ paymentMethod: "mobile_money", idType: "National ID" });
  const [files, setFiles] = useState<Partial<Record<FK, File | null>>>({});
  const [decl, setDecl] = useState({ accurate: false, terms: false, conduct: false, consent: false });
  const [busy, setBusy] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<K, string>>>({});
  const [match, setMatch] = useState<{ id: string; regId: string; fullName: string; village: string | null; district: string | null } | null>(null);
  async function lookup() {
    if (match) return;
    try {
      const r = await matchAgentRegistry({ data: { token, regId: f.regId || null, phone: f.phone || null } });
      if (r) {
        setMatch(r);
        setF((prev) => ({ ...prev, fullName: prev.fullName || r.fullName, phone: prev.phone || r.phone || "", village: prev.village || r.village || "", district: prev.district || r.district || "" }));
        toast.success("We found your field registration - your details are linked. Please complete the rest.");
      }
    } catch { /* ignore */ }
  }
  const [done, setDone] = useState<string | null>(null);
  const set = (k: K) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setF((previous) => ({ ...previous, [k]: e.target.value }));
    setFieldErrors((previous) => ({ ...previous, [k]: undefined }));
  };
  function validUgandanPhone(value: string): boolean {
    const digits = value.replace(/\D/g, "");
    return (digits.length === 10 && /^07\d{8}$/.test(digits)) || (digits.length === 12 && /^2567\d{8}$/.test(digits)) || (digits.length === 9 && /^7\d{8}$/.test(digits));
  }
  function passwordProblem(value: string): string | null {
    if (value.length < 12) return "Use at least 12 characters.";
    if (!/[A-Z]/.test(value)) return "Add at least one capital letter (A–Z).";
    if (!/[a-z]/.test(value)) return "Add at least one small letter (a–z).";
    if (!/[0-9]/.test(value)) return "Add at least one number (0–9).";
    if (!/[^A-Za-z0-9]/.test(value)) return "Add at least one symbol, such as !, @ or #.";
    if (value.length > 72) return "Your password must be 72 characters or fewer.";
    return null;
  }
  function friendlyError(error: unknown): string {
    const raw = error instanceof Error ? error.message : String(error ?? "");
    if (/too_small|minimum: 12|at least 12 character/i.test(raw)) return "Your password is too short. Use at least 12 characters.";
    if (/invalid_string|password.*(regex|uppercase|lowercase|number|symbol)/i.test(raw)) return "Choose a stronger password with capital and small letters, a number and a symbol.";
    if (/invalid email|email.*valid/i.test(raw)) return "Enter a valid email address, for example name@example.com.";
    if (/phone/i.test(raw) && /invalid|format|valid/i.test(raw)) return "Enter a valid Ugandan mobile number, for example 0771234567 or +256771234567.";
    if (/already.*(registered|account)|already exists/i.test(raw)) return "These details are already registered. Check them or contact Kalexi Brokerage.";
    if (/invalid input|validation|zod|expected/i.test(raw)) return "Some information is missing or incorrect. Check the form and try again.";
    return raw && raw.length < 180 ? raw : "We could not submit your application. Check your details and try again.";
  }

  function validStep(): string | null {
    const errors: Partial<Record<K, string>> = {};
    if (step === 0) {
      if (!f.fullName?.trim()) errors.fullName = "Enter your full legal name.";
      if (!f.phone?.trim()) errors.phone = "Enter your mobile phone number."; else if (!validUgandanPhone(f.phone)) errors.phone = "Enter a valid Ugandan mobile number, e.g. 0771234567 or +256771234567.";
      if (!f.email?.trim()) errors.email = "Enter your email address."; else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) errors.email = "Enter a valid email address, e.g. name@example.com.";
      const passwordError = passwordProblem(f.password || ""); if (passwordError) errors.password = passwordError;
      if (!f.password2) errors.password2 = "Enter your password again to confirm it."; else if (f.password !== f.password2) errors.password2 = "The passwords do not match. Enter the same password in both boxes.";
    }
    if (step === 1) { if (!f.idNumber?.trim()) errors.idNumber = "Enter your identification number."; if (!files.photo) return setFieldErrors(errors), "Upload a clear passport photograph."; if (!files.idFront) return setFieldErrors(errors), "Upload the front of your identification document."; }
    if (step === 2) {
      if (!f.paymentAccountName?.trim()) errors.paymentAccountName = "Enter the name registered on this payment account.";
      if (!f.paymentAccountNumber?.trim()) errors.paymentAccountNumber = "Enter the mobile money or bank account number."; else if (f.paymentMethod === "mobile_money" && !validUgandanPhone(f.paymentAccountNumber)) errors.paymentAccountNumber = "Enter a valid Ugandan mobile money number, e.g. 0771234567.";
    }
    setFieldErrors(errors); if (Object.keys(errors).length) return Object.values(errors)[0] || "Check the information entered.";
    if (step === 3 && !Object.values(decl).every(Boolean)) return "Please tick all four declarations before continuing.";
    return null;
  }

  async function upload(file: File, kind: AgentUploadKind) {
    if (file.size > 50 * 1024 * 1024) throw new Error(`${file.name} exceeds the 50 MB limit.`);
    const format = resolveAgentUploadFormat(file.name, file.type, kind);
    const slot = await createAgentUpload({
      data: {
        token,
        fileName: file.name,
        fileType: format.contentType,
        fileSize: file.size,
        kind,
      },
    });
    const { error } = await supabase.storage
      .from(slot.bucket)
      .uploadToSignedUrl(slot.path, slot.uploadToken, file, { contentType: slot.contentType });
    if (error) throw new Error(`Upload failed for ${file.name}.`);
    return slot.path;
  }

  async function submit() {
    const { fullName, phone, email, password, idType, idNumber, paymentAccountName, paymentAccountNumber } = f;
    const photo = files.photo; const idFront = files.idFront;
    if (!fullName || !phone || !email || !password || !idType || !idNumber || !paymentAccountName || !paymentAccountNumber || !photo || !idFront) {
      toast.error("Please complete all required details."); return;
    }
    setBusy(true);
    try {
      const photoPath = await upload(photo, "photo");
      const idFrontPath = await upload(idFront, "idFront");
      const idBackPath = files.idBack ? await upload(files.idBack, "idBack") : null;
      const r = await submitAgentApplication({
        data: {
          token, fullName, phone, email, dateOfBirth: f.dateOfBirth, gender: f.gender,
          nationality: f.nationality, address: f.address, district: f.district, occupation: f.occupation,
          idType, idNumber, photoPath, idFrontPath, idBackPath,
          paymentMethod: f.paymentMethod as "mobile_money" | "bank", paymentProvider: f.paymentProvider,
          paymentAccountName, paymentAccountNumber,
          password, registryId: match?.id ?? null, village: f.village,
          declarations: { ...decl, commissionPolicyVersion: "DAP-COMMISSION-2PCT-v1", commissionRate: 2 } as never,
        },
      });
      setDone(r.reference);
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  const shell = (body: React.ReactNode) => (
    <main className="relative min-h-screen overflow-hidden bg-background px-4 py-10">
      <span aria-hidden className="pointer-events-none absolute -left-20 top-0 h-72 w-72 rounded-full bg-primary/20 blur-3xl" />
      <div className="relative mx-auto w-full max-w-2xl rounded-xl border bg-card/90 p-6 shadow-[var(--shadow-panel)] backdrop-blur md:p-8">
        <div className="mb-6 flex items-center gap-3 border-b pb-5">
          <KalexiMark className="h-10 w-10" />
          <div>
            <p className="font-display font-semibold">KALEXI BROKERAGE LTD</p>
            <p className="text-xs uppercase tracking-[0.16em] text-muted-foreground">Digital Agent Programme</p>
          </div>
        </div>
        {body}
      </div>
    </main>
  );

  if (campaign.isLoading) return shell(<p className="text-sm text-muted-foreground">Loading...</p>);
  if (!campaign.data || !campaign.data.open)
    return shell(<p className="text-sm">This registration link is not available or has closed. Please contact Kalexi Brokerage.</p>);
  if (done)
    return shell(
      <div className="space-y-2">
        <h1 className="font-display text-xl font-semibold">Application received</h1>
        <p className="text-sm text-muted-foreground">Your reference is <b className="text-foreground">{done}</b>. Our team will review your details. You can sign in with your registered email address or phone number and password.</p>
        <a href="/" className="inline-block rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground">Sign in now</a>
      </div>,
    );

  const inp = (k: K, label: string, type = "text") => (
    <div className="space-y-1.5"><Label>{label}</Label><Input type={type} value={f[k] ?? ""} onChange={set(k)} onBlur={k === "regId" ? lookup : undefined} aria-invalid={!!fieldErrors[k]} />
      {fieldErrors[k] ? <p role="alert" className="text-xs font-medium text-red-600">{fieldErrors[k]}</p> : null}</div>
  );
  const fileInp = (k: FK, label: string) => (
    <div className="space-y-1.5"><Label>{label}</Label>
      <Input
  type="file"
  accept={k === "photo" ? "image/jpeg,image/png,image/webp,.jpg,.jpeg,.jfif,.png,.webp" : "image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.jfif,.png,.webp,.pdf"}
  onChange={(e) => {
    const file = e.target.files?.[0] ?? null;
    if (file) {
      try {
        resolveAgentUploadFormat(file.name, file.type, k);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "This file format is not supported.");
        e.target.value = "";
        return;
      }
      if (file.size > 50 * 1024 * 1024) {
        toast.error("Each file must be 50 MB or smaller.");
        e.target.value = "";
        return;
      }
    }
    setFiles((prev) => ({ ...prev, [k]: file }));
  }}
/>
      {files[k] ? <p className="text-xs text-muted-foreground">{files[k]?.name}</p> : null}
    </div>
  );

  return shell(
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-xl font-semibold">{campaign.data.title}</h1>
        <div className="mt-3 flex gap-1">
          {STEPS.map((s, i) => (
            <div key={s} className="flex-1">
              <div className={`h-1.5 rounded-full ${i <= step ? "bg-primary" : "bg-muted"}`} />
              <p className="mt-1 text-[11px] text-muted-foreground">{s}</p>
            </div>
          ))}
        </div>
      </div>

      {step === 0 && (
        <div className="grid gap-4 md:grid-cols-2">
          {match ? (
            <div className="rounded-lg border border-primary/40 bg-primary/10 p-3 text-sm md:col-span-2">
              Linked to field registration <b>{match.regId}</b> - {match.fullName}{match.village ? `, ${match.village}` : ""}. Continue with the remaining details.
            </div>
          ) : null}
          {inp("regId", "Field registration ID (if you have one)")}
          {inp("fullName", "Full name *")}{inp("phone", "Phone *")}{inp("email", "Email *", "email")}
          {inp("dateOfBirth", "Date of birth", "date")}{inp("gender", "Gender")}{inp("nationality", "Nationality")}
          {inp("village", "Village")}{inp("district", "District / City")}{inp("occupation", "Occupation")}
          <div className="md:col-span-2">{inp("address", "Physical address")}</div>
          <div className="rounded-lg border bg-muted/40 p-3 md:col-span-2">
            <p className="mb-2 text-sm font-medium">Create your agent sign-in</p>
            <p className="mb-3 text-xs text-muted-foreground">Use at least 12 characters, including a capital letter, a small letter, a number and a symbol. You will use this password to sign in.</p>
            <div className="grid gap-3 md:grid-cols-2">{inp("password", "Password *", "password")}{inp("password2", "Confirm password *", "password")}</div><p className="text-xs text-muted-foreground">Password checklist: 12 or more characters, uppercase and lowercase letters, at least one number and one symbol.</p>
          </div>
        </div>
      )}
      {step === 1 && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-1.5"><Label>ID type *</Label>
            <select className="h-9 w-full rounded-md border bg-background px-3 text-sm" value={f.idType} onChange={set("idType")}>
              <option>National ID</option><option>Passport</option><option>Driving Permit</option>
            </select></div>
          {inp("idNumber", "ID number *")}
          {fileInp("photo", "Passport photo *")}{fileInp("idFront", "ID front *")}{fileInp("idBack", "ID back")}
        </div>
      )}
      {step === 2 && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-1.5"><Label>Payment method *</Label>
            <select className="h-9 w-full rounded-md border bg-background px-3 text-sm" value={f.paymentMethod} onChange={set("paymentMethod")}>
              <option value="mobile_money">Mobile money</option><option value="bank">Bank account</option>
            </select></div>
          {inp("paymentProvider", f.paymentMethod === "bank" ? "Bank name" : "Network (e.g. MTN, Airtel)")}
          {inp("paymentAccountName", "Account name *")}{inp("paymentAccountNumber", f.paymentMethod === "bank" ? "Account number *" : "Mobile number *")}
        </div>
      )}
      {step === 3 && (
        <div className="space-y-3 text-sm">
          {([
            ["accurate", "I confirm the information I have given is true and accurate."],
            ["terms", "I accept the Kalexi Digital Agent Programme commission policy, version DAP-COMMISSION-2PCT-v1. My commission is 2% of the brokerage fee actually collected by Kalexi Brokerage Ltd for eligible transactions attributed to me, subject to verification and the applicable agreement."],
            ["conduct", "I will act honestly and never misrepresent Kalexi Brokerage Ltd."],
            ["consent", "I consent to Kalexi verifying my identity and processing my data."],
          ] as const).map(([k, t]) => (
            <label key={k} className="flex items-start gap-3">
              <input type="checkbox" className="mt-1" checked={decl[k]} onChange={(e) => setDecl({ ...decl, [k]: e.target.checked })} />
              <span>{t}</span>
            </label>
          ))}
        </div>
      )}
      {step === 4 && (
        <dl className="grid gap-2 text-sm md:grid-cols-2">
          {[["Name", f.fullName], ["Phone", f.phone], ["Email", f.email], ["District", f.district], ["ID", `${f.idType} | ${f.idNumber}`],
            ["Payment", `${f.paymentMethod === "bank" ? "Bank" : "Mobile money"} | ${f.paymentAccountNumber}`],
            ["Files", [files.photo, files.idFront, files.idBack].filter(Boolean).length + " attached"]].map(([k, v]) => (
            <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd>{v || "-"}</dd></div>
          ))}
        </dl>
      )}

      <div className="flex justify-between border-t pt-4">
        <Button variant="outline" disabled={step === 0 || busy} onClick={() => setStep(step - 1)}>Back</Button>
        {step < 4 ? (
          <Button onClick={() => { const e = validStep(); if (e) toast.error(e); else { setFieldErrors({}); setStep(step + 1); } }}>Continue</Button>
        ) : (
          <Button disabled={busy} onClick={submit}>{busy ? "Submitting..." : "Submit application"}</Button>
        )}
      </div>
    </div>,
  );
}


