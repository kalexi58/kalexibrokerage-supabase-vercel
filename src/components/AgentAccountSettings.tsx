import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { updateMyAgentAccount } from "@/lib/agents.functions";
import { completePasswordChange } from "@/lib/auth.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function AgentAccountSettings({
  fullName,
  email,
  phone,
}: {
  fullName: string;
  email: string;
  phone: string;
}) {
  const [name, setName] = useState(fullName);
  const [currentEmail, setCurrentEmail] = useState(email);
  const [nextEmail, setNextEmail] = useState(email);
  const [mobile, setMobile] = useState(phone);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  async function saveProfile() {
    setSavingProfile(true);
    try {
      await updateMyAgentAccount({ data: { fullName: name.trim(), phone: mobile.trim() } });
      if (nextEmail.trim().toLowerCase() !== currentEmail.trim().toLowerCase()) {
        const { error } = await supabase.auth.updateUser(
          { email: nextEmail.trim().toLowerCase() },
          { emailRedirectTo: new URL("/agent-portal", window.location.origin).toString() },
        );
        if (error) throw error;
        toast.success("Profile saved. Confirm the email-change links sent by Supabase before the new email becomes your sign-in address.");
      } else {
        toast.success("Your agent profile was updated.");
      }
      setCurrentEmail(nextEmail.trim().toLowerCase());
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Your account details could not be saved.");
    } finally {
      setSavingProfile(false);
    }
  }

  async function changePassword() {
    if (password.length < 12) {
      toast.error("Use at least 12 characters for your new password.");
      return;
    }
    if (password !== confirmPassword) {
      toast.error("The passwords do not match.");
      return;
    }
    setSavingPassword(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      await completePasswordChange();
      setPassword("");
      setConfirmPassword("");
      toast.success("Your sign-in password has been updated.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Password could not be changed.");
    } finally {
      setSavingPassword(false);
    }
  }

  return (
    <section className="grid gap-4 xl:grid-cols-2">
      <div className="rounded-xl border bg-card p-5 sm:p-6">
        <p className="label-caps">Personal account</p>
        <h2 className="mt-1 font-display text-lg font-semibold">Your sign-in details</h2>
        <p className="mt-1 text-sm text-muted-foreground">Keep your contact information current. Email changes require confirmation before the new address becomes active.</p>
        <div className="mt-5 grid gap-4">
          <div className="space-y-1.5"><Label htmlFor="agent-account-name">Full name</Label><Input id="agent-account-name" value={name} maxLength={140} onChange={e => setName(e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="agent-account-email">Sign-in email</Label><Input id="agent-account-email" type="email" value={nextEmail} maxLength={255} onChange={e => setNextEmail(e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="agent-account-phone">Phone number</Label><Input id="agent-account-phone" type="tel" value={mobile} maxLength={40} onChange={e => setMobile(e.target.value)} /></div>
          <Button onClick={() => void saveProfile()} disabled={savingProfile || !name.trim() || !nextEmail.trim() || !mobile.trim()}>{savingProfile ? "Saving details…" : "Save account details"}</Button>
        </div>
      </div>
      <div className="rounded-xl border bg-card p-5 sm:p-6">
        <p className="label-caps">Security</p>
        <h2 className="mt-1 font-display text-lg font-semibold">Change password</h2>
        <p className="mt-1 text-sm text-muted-foreground">Use a unique password with at least 12 characters. Do not share it with another agent.</p>
        <div className="mt-5 grid gap-4">
          <div className="space-y-1.5"><Label htmlFor="agent-new-password">New password</Label><Input id="agent-new-password" type="password" autoComplete="new-password" minLength={12} value={password} onChange={e => setPassword(e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="agent-confirm-password">Confirm password</Label><Input id="agent-confirm-password" type="password" autoComplete="new-password" minLength={12} value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} /></div>
          <Button variant="outline" onClick={() => void changePassword()} disabled={savingPassword || !password || !confirmPassword}>{savingPassword ? "Updating password…" : "Update password"}</Button>
        </div>
      </div>
    </section>
  );
}
