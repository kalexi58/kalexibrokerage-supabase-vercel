import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const passkeyResponse = z.record(z.string(), z.unknown());

function relyingParty() {
  const request = getRequest();
  const userAgent = request.headers.get("user-agent") ?? "";
  if (!/Android|iPhone|iPad|iPod/i.test(userAgent)) {
    throw new Error("Device unlock is available only on supported mobile phones and tablets.");
  }
  const requestUrl = new URL(request.url);
  const origin = request.headers.get("origin");
  if (!origin || origin !== requestUrl.origin || !["https:", "http:"].includes(requestUrl.protocol)) {
    throw new Error("Passkey requests must come from this secure site.");
  }
  if (requestUrl.protocol !== "https:" && requestUrl.hostname !== "localhost" && requestUrl.hostname !== "127.0.0.1") {
    throw new Error("Passkeys require a secure HTTPS connection.");
  }
  return { origin, rpID: requestUrl.hostname };
}

async function admin() {
  return (await import("@/integrations/supabase/client.server")).supabaseAdmin;
}

async function activeAccount(userId: string) {
  const db = await admin();
  const { data: profile, error } = await (db as any)
    .from("profiles")
    .select("id, email, full_name, status, must_change_password")
    .eq("id", userId)
    .maybeSingle();

  if (error) throw new Error("Could not verify your Kalexi account.");
  if (!profile) throw new Error("Your Kalexi user profile could not be found.");
  if (profile.status !== "active") {
    throw new Error("Your Kalexi account is inactive. Contact an administrator before enabling passkey sign-in.");
  }
  if (!profile.email) throw new Error("Your Kalexi account has no email address for secure sign-in.");
  if (profile.must_change_password) {
    throw new Error("Set your new account password before enabling device unlock.");
  }
  return profile;
}

async function issueChallenge(
  challenge: string,
  userId: string | null,
  challengeType: "registration" | "authentication",
) {
  const db = await admin();
  await (db as any).from("passkey_challenges").delete().lt("expires_at", new Date().toISOString());
  const { error } = await (db as any).from("passkey_challenges").insert({
    challenge,
    user_id: userId,
    challenge_type: challengeType,
    expires_at: new Date(Date.now() + 5 * 60_000).toISOString(),
  });
  if (error) throw new Error("Could not start passkey verification. Please try again.");
}

async function consumeChallenge(
  challenge: string,
  challengeType: "registration" | "authentication",
  userId?: string,
) {
  const db = await admin();
  const { data, error } = await (db as any)
    .from("passkey_challenges")
    .delete()
    .eq("challenge", challenge)
    .eq("challenge_type", challengeType)
    .gt("expires_at", new Date().toISOString())
    .select("challenge, user_id")
    .maybeSingle();

  if (error || !data || (userId && data.user_id !== userId)) {
    throw new Error("Passkey verification expired. Start again.");
  }
  return data;
}

export const getPasskeyState = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await activeAccount(context.userId);
    const { data: devices, error } = await (await admin() as any)
      .from("passkey_credentials")
      .select("credential_id, friendly_name, device_type, backed_up, created_at")
      .eq("user_id", context.userId)
      .order("created_at", { ascending: false });

    if (error) throw new Error("Could not load device security settings.");
    return { enabled: (devices ?? []).length > 0, count: (devices ?? []).length, devices: devices ?? [] };
  });

export const deletePasskey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ credentialId: z.string().min(1).max(1024) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const profile = await activeAccount(context.userId);
    const db = await admin();
    const { data: deleted, error } = await (db as any)
      .from("passkey_credentials")
      .delete()
      .eq("credential_id", data.credentialId)
      .eq("user_id", context.userId)
      .select("credential_id")
      .maybeSingle();

    if (error || !deleted) throw new Error("That device could not be removed from your account.");
    await (db as any).from("audit_logs").insert({
      actor_id: context.userId,
      actor_email: profile.email,
      action: "user.device_unlock_revoked",
      entity_type: "user",
      entity_id: context.userId,
      new_value: { credential_id: data.credentialId },
    });
    return { ok: true };
  });

export const beginPasskeyRegistration = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const profile = await activeAccount(context.userId);
    const { origin, rpID } = relyingParty();
    const db = await admin();
    const { data: existing, error } = await (db as any)
      .from("passkey_credentials")
      .select("credential_id, transports")
      .eq("user_id", context.userId);

    if (error) throw new Error("Could not load existing passkeys.");
    const { generateRegistrationOptions } = await import("@simplewebauthn/server");
    const options = await generateRegistrationOptions({
      rpName: "Kalexi Brokerage",
      rpID,
      userID: Buffer.from(context.userId),
      userName: profile.email,
      userDisplayName: profile.full_name || profile.email,
      attestationType: "none",
      excludeCredentials: (existing ?? []).map((credential: { credential_id: string; transports: string[] }) => ({
        id: credential.credential_id,
        transports: credential.transports as never,
      })),
      authenticatorSelection: {
        // Prefer the device's built-in authenticator: Face ID, Touch ID,
        // Android biometrics/screen lock, or Windows Hello.
        authenticatorAttachment: "platform",
        residentKey: "required",
        userVerification: "required",
      },
    });

    await issueChallenge(options.challenge, context.userId, "registration");
    return { options, origin };
  });

export const finishPasskeyRegistration = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ response: passkeyResponse, friendlyName: z.string().trim().min(1).max(60) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const profile = await activeAccount(context.userId);
    const { origin, rpID } = relyingParty();
    const { verifyRegistrationResponse } = await import("@simplewebauthn/server");
    const verification = await verifyRegistrationResponse({
      response: data.response as never,
      expectedChallenge: async (challenge: string) => {
        await consumeChallenge(challenge, "registration", context.userId);
        return true;
      },
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
    });

    if (!verification.verified || !verification.registrationInfo) {
      throw new Error("This device could not verify the new passkey.");
    }

    const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
    // This workspace deliberately accepts only device-bound platform credentials.
    // Credentials reported as backed up or multi-device are rejected so staff
    // are not unknowingly enrolling a cloud-synced credential.
    if (credentialDeviceType !== "singleDevice" || credentialBackedUp) {
      throw new Error("This device reports a cloud-backed or multi-device passkey. Kalexi only accepts device-bound unlock credentials.");
    }
    const db = await admin();
    const { error } = await (db as any).from("passkey_credentials").insert({
      credential_id: credential.id,
      user_id: context.userId,
      public_key: Buffer.from(credential.publicKey).toString("base64url"),
      counter: credential.counter,
      transports: credential.transports ?? [],
      device_type: credentialDeviceType,
      backed_up: credentialBackedUp,
      friendly_name: data.friendlyName,
    });

    if (error) throw new Error("The passkey could not be saved to this account.");
    await (db as any).from("audit_logs").insert({
      actor_id: context.userId,
      actor_email: profile.email,
      action: "user.passkey_registered",
      entity_type: "user",
      entity_id: context.userId,
      new_value: { credential_id: credential.id, friendly_name: data.friendlyName },
    });
    return { ok: true };
  });

export const beginPasskeySignIn = createServerFn({ method: "POST" })
  .handler(async () => {
    const { rpID } = relyingParty();
    const { generateAuthenticationOptions } = await import("@simplewebauthn/server");
    const options = await generateAuthenticationOptions({
      rpID,
      userVerification: "required",
    });
    await issueChallenge(options.challenge, null, "authentication");
    return options;
  });

export const finishPasskeySignIn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => z.object({ response: passkeyResponse }).parse(input))
  .handler(async ({ data }) => {
    const { origin, rpID } = relyingParty();
    const response = data.response as { id?: string; rawId?: string };
    const credentialId = response.id ?? response.rawId;
    if (!credentialId) throw new Error("This passkey response is invalid.");

    const db = await admin();
    const { data: credential, error } = await (db as any)
      .from("passkey_credentials")
      .select("credential_id, user_id, public_key, counter, transports")
      .eq("credential_id", credentialId)
      .maybeSingle();

    if (error || !credential) throw new Error("No Kalexi account is registered with this passkey.");
    const { verifyAuthenticationResponse } = await import("@simplewebauthn/server");
    const verification = await verifyAuthenticationResponse({
      response: data.response as never,
      expectedChallenge: async (challenge: string) => {
        await consumeChallenge(challenge, "authentication");
        return true;
      },
      expectedOrigin: origin,
      expectedRPID: rpID,
      credential: {
        id: credential.credential_id,
        publicKey: new Uint8Array(Buffer.from(credential.public_key, "base64url")),
        counter: Number(credential.counter),
        transports: credential.transports as never,
      },
      requireUserVerification: true,
    });

    if (!verification.verified) throw new Error("Passkey verification failed.");
    const profile = await activeAccount(credential.user_id);
    const { error: counterError } = await (db as any)
      .from("passkey_credentials")
      .update({ counter: verification.authenticationInfo.newCounter, updated_at: new Date().toISOString() })
      .eq("credential_id", credential.credential_id)
      .eq("counter", credential.counter);

    if (counterError) throw new Error("Could not complete secure sign-in. Please try again.");
    const { data: link, error: linkError } = await db.auth.admin.generateLink({
      type: "magiclink",
      email: profile.email,
    });

    if (linkError || !link.properties?.hashed_token) {
      throw new Error("Secure sign-in could not be completed. Use your password instead.");
    }

    await (db as any).from("audit_logs").insert({
      actor_id: profile.id,
      actor_email: profile.email,
      action: "user.passkey_sign_in",
      entity_type: "user",
      entity_id: profile.id,
      new_value: { credential_id: credential.credential_id },
    });
    return { tokenHash: link.properties.hashed_token };
  });
