import type { CapacitorConfig } from "@capacitor/cli";

// Set only by the emulator smoke job. Release sync keeps the default https scheme.
const emulatorSmoke = process.env.ANDROID_EMULATOR_SMOKE === "1";
// Tutorial smoke debug APK. Release sync leaves WebView debugging at the
// debuggable-build default and does not change the server scheme.
const guideSmoke = process.env.ANDROID_GUIDE_SMOKE === "1";

const config: CapacitorConfig = {
  // Approved Android and iOS id. It cannot change after the first store upload.
  appId: "com.yuvalpinchuk.ninelock",
  appName: "Nine Lock",
  webDir: "dist/client-mobile",
  // Data-only FCM payloads; native TurnMessagingService shows the tray when
  // backgrounded. Keep presentationOptions empty so foreground never auto-alerts.
  plugins: {
    PushNotifications: {
      presentationOptions: [],
    },
  },
  // The smoke APK loads over http so it can call the runner's local game server
  // at http://10.0.2.2. Cleartext stays off for release builds.
  ...(emulatorSmoke
    ? { server: { androidScheme: "http", cleartext: true } }
    : {}),
  ...(guideSmoke ? { android: { webContentsDebuggingEnabled: true } } : {}),
};

export default config;
