import { useEffect, useState } from "react";
import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";

declare const __APP_VERSION__: string | undefined;
declare const __APP_VERSION_CODE__: string | undefined;

/**
 * Build-time version injected by Vite (`__APP_VERSION__` / `__APP_VERSION_CODE__`).
 * Matches android/app/build.gradle: ANDROID_VERSION_NAME / ANDROID_VERSION_CODE
 * env, else package.json version / the same gradle defaults.
 * A native install prefers Capacitor App.getInfo(), which is the installed build.
 */
function readDefined(value: string | undefined, fallback: string): string {
  if (typeof value === "string" && value.trim()) return value.trim();
  return fallback;
}

export const APP_VERSION_NAME = readDefined(
  typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : undefined,
  "1.0.61",
);
export const APP_VERSION_CODE = readDefined(
  typeof __APP_VERSION_CODE__ !== "undefined" ? __APP_VERSION_CODE__ : undefined,
  "61",
);

export type InstalledVersion = { version: string; build: string };

export const FALLBACK_VERSION: InstalledVersion = {
  version: APP_VERSION_NAME,
  build: APP_VERSION_CODE,
};

export function useInstalledVersion(): InstalledVersion {
  const [value, setValue] = useState<InstalledVersion>(FALLBACK_VERSION);
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let cancelled = false;
    void App.getInfo()
      .then((info) => {
        if (cancelled || !info.version || !info.build) return;
        setValue({ version: info.version, build: info.build });
      })
      .catch(() => {
        /* Web and a missing bridge keep the fallback. */
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return value;
}
