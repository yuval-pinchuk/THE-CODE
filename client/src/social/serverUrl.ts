import { Capacitor } from "@capacitor/core";

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

/** Same origin rules as socket.ts, without importing the socket client. */
export function socialServerUrl(): string {
  const env =
    typeof import.meta !== "undefined" && import.meta.env
      ? import.meta.env
      : ({} as ImportMetaEnv);

  if (Capacitor.isNativePlatform()) {
    const url = env.VITE_GAME_SERVER_URL;
    if (!url) {
      throw new Error("Native game server URL is missing. Run npm run build:mobile before syncing.");
    }
    return trimTrailingSlash(url);
  }
  if (env.PROD && typeof window !== "undefined") {
    return trimTrailingSlash(window.location.origin);
  }
  return "http://localhost:3000";
}
