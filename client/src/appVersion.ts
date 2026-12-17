import { useEffect, useState } from "react";
import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";

/**
 * Web and fallback version. Android's gradle defaults use the same pair.
 * A native install prefers Capacitor App.getInfo(), which is the installed build.
 */
export const APP_VERSION_NAME = "1.0.56";
export const APP_VERSION_CODE = "56";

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
