import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.kalexi.system",
  appName: "Kalexi System",
  webDir: ".output/public",
  server: {
    // TanStack Start is currently server-rendered. The mobile wrapper uses
    // the trusted production origin until a static native bundle is built.
    url: process.env.CAPACITOR_SERVER_URL ?? "https://kalexisystem-1.vercel.app",
    cleartext: false,
    allowNavigation: ["kalexisystem-1.vercel.app"],
  },
  ios: { contentInset: "automatic" },
  android: { allowMixedContent: false },
  plugins: { SplashScreen: { launchShowDuration: 0 } },
};

export default config;
