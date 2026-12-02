import { isNativePlatform } from "@capacitor/core";
import { BiometricAuth } from "@aparajita/capacitor-biometric-auth";
import { KeychainAccess, SecureStorage } from "@aparajita/capacitor-secure-storage";
import { supabase } from "@/integrations/supabase/client";

const KEY_PREFIX = "kalexi_auth_";
const ENABLED_KEY = "biometric_unlock_enabled";
const REFRESH_TOKEN_KEY = "supabase_refresh_token";
let configured = false;

async function configureStorage(): Promise<void> {
  if (configured) return;
  await SecureStorage.setKeyPrefix(KEY_PREFIX);
  await SecureStorage.setSynchronize(false);
  await SecureStorage.setDefaultKeychainAccess(KeychainAccess.whenUnlockedThisDeviceOnly);
  configured = true;
}

export function supportsNativeBiometricUnlock(): boolean {
  return isNativePlatform();
}

export async function isNativeBiometricUnlockEnabled(): Promise<boolean> {
  if (!isNativePlatform()) return false;
  await configureStorage();
  return (await SecureStorage.get(ENABLED_KEY)) === true;
}

async function authenticateDevice(): Promise<void> {
  const capability = await BiometricAuth.checkBiometry();
  if (!capability.deviceIsSecure) {
    throw new Error("Set a screen lock, PIN or passcode on this device before enabling quick unlock.");
  }
  await BiometricAuth.authenticate({
    reason: "Unlock your Kalexi System account",
    cancelTitle: "Cancel",
    allowDeviceCredential: true,
    iosFallbackTitle: "Use device passcode",
    androidTitle: "Unlock Kalexi System",
    androidSubtitle: "Confirm it is you to continue",
    androidBiometryStrength: 1,
  });
}

export async function enableNativeBiometricUnlock(): Promise<void> {
  if (!isNativePlatform()) throw new Error("Device unlock is available only in the installed mobile app.");
  await configureStorage();
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  const refreshToken = data.session?.refresh_token;
  if (!refreshToken) throw new Error("Sign in with your password before enabling device unlock.");
  await authenticateDevice();
  await SecureStorage.set(REFRESH_TOKEN_KEY, refreshToken);
  await SecureStorage.set(ENABLED_KEY, true);
}

export async function unlockWithNativeBiometrics(): Promise<void> {
  if (!isNativePlatform()) throw new Error("Device unlock is available only in the installed mobile app.");
  await configureStorage();
  if ((await SecureStorage.get(ENABLED_KEY)) !== true) {
    throw new Error("Device unlock has not been enabled for this account.");
  }
  await authenticateDevice();
  const refreshToken = await SecureStorage.get(REFRESH_TOKEN_KEY);
  if (typeof refreshToken !== "string" || !refreshToken) {
    throw new Error("Saved device credentials are missing. Sign in with your password.");
  }
  const { data, error } = await supabase.auth.refreshSession({ refresh_token: refreshToken });
  if (error) {
    await SecureStorage.remove(REFRESH_TOKEN_KEY);
    await SecureStorage.set(ENABLED_KEY, false);
    throw new Error("Your saved session has expired. Sign in with your password again.");
  }
  if (!data.session?.refresh_token) throw new Error("Kalexi could not restore your session. Sign in with your password.");
  await SecureStorage.set(REFRESH_TOKEN_KEY, data.session.refresh_token);
}

export async function disableNativeBiometricUnlock(): Promise<void> {
  if (!isNativePlatform()) return;
  await configureStorage();
  await authenticateDevice();
  await SecureStorage.remove(REFRESH_TOKEN_KEY);
  await SecureStorage.remove(ENABLED_KEY);
}

export async function syncNativeRefreshToken(refreshToken: string): Promise<void> {
  if (!isNativePlatform() || !refreshToken) return;
  try {
    await configureStorage();
    if ((await SecureStorage.get(ENABLED_KEY)) === true) {
      await SecureStorage.set(REFRESH_TOKEN_KEY, refreshToken);
    }
  } catch (error) {
    console.error("[Kalexi native session sync failed]", error);
  }
}

export async function clearNativeBiometricCredentials(): Promise<void> {
  if (!isNativePlatform()) return;
  try {
    await configureStorage();
    await SecureStorage.remove(REFRESH_TOKEN_KEY);
    await SecureStorage.remove(ENABLED_KEY);
  } catch (error) {
    console.error("[Kalexi native credential cleanup failed]", error);
  }
}
