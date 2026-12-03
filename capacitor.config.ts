import type { CapacitorConfig } from "@capacitor/cli";

/** Android shell for the existing Kalexi production workspace. */
const config: CapacitorConfig = {
  appId: "com.kalexi.system",
  appName: "Kalexi System",
  webDir: "android-web",
  server: {
    url: "https://kalexisystem-1.vercel.app",
    cleartext: false,
    androidScheme: "https",
  },
  android: { allowMixedContent: false },
};

export default config;
