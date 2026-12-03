import type { CapacitorConfig } from "@capacitor/cli";

/**
 * Android shell for the existing Kalexi production workspace.
 * The production website remains the source of truth.
 */
const config: CapacitorConfig = {
  appId: "com.kalexi.system",
  appName: "Kalexi System",
  webDir: "public",
  server: {
    url: "https://kalexisystem-1.vercel.app",
    cleartext: false,
    androidScheme: "https",
  },
  android: {
    allowMixedContent: false,
  },
};

export default config;
