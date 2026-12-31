import { Capacitor } from "@capacitor/core";

export type ClientBrowserKind = "app" | "whatsapp" | "other_inapp" | "browser";

const BANNER_DISMISSED_KEY = "ninelock_ephemeral_banner_dismissed";

/** Chromium private windows report a small storage quota (~120 MiB). */
const INCOGNITO_QUOTA_BYTES = 120 * 1024 * 1024;

const WHATSAPP_RE = /WhatsApp/i;
const INAPP_RE =
  /WhatsApp|Instagram|FBAN|FBAV|; wv\)|Telegram|Line\/|TikTok|WebView/i;

export function clientUserAgent(): string {
  if (typeof navigator === "undefined") return "";
  return navigator.userAgent || "";
}

export function classifyClientBrowserKind(
  ua: string = clientUserAgent(),
): ClientBrowserKind {
  if (!ua.trim()) return "browser";
  if (WHATSAPP_RE.test(ua)) return "whatsapp";
  if (INAPP_RE.test(ua)) return "other_inapp";
  return "browser";
}

/**
 * Spec heuristic: in-app browser UA, or Chromium-style low storage quota
 * (typical of Incognito). Never blocks play — banner + server flag only.
 */
export async function detectEphemeralSession(): Promise<boolean> {
  if (Capacitor.isNativePlatform()) return false;
  const ua = clientUserAgent();
  if (INAPP_RE.test(ua)) return true;
  try {
    if (typeof navigator !== "undefined" && navigator.storage?.estimate) {
      const estimate = await navigator.storage.estimate();
      if (
        typeof estimate.quota === "number" &&
        estimate.quota > 0 &&
        estimate.quota < INCOGNITO_QUOTA_BYTES
      ) {
        return true;
      }
    }
  } catch {
    /* estimate can throw in locked-down WebViews */
  }
  return false;
}

export function isEphemeralBannerDismissed(): boolean {
  try {
    return window.localStorage.getItem(BANNER_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

export function dismissEphemeralBanner(): void {
  try {
    window.localStorage.setItem(BANNER_DISMISSED_KEY, "1");
  } catch {
    /* ignore */
  }
}

export function resetEphemeralBannerForTests(): void {
  try {
    window.localStorage.removeItem(BANNER_DISMISSED_KEY);
  } catch {
    /* ignore */
  }
}

export function isAndroidUa(ua: string = clientUserAgent()): boolean {
  return /Android/i.test(ua);
}

export function isIosUa(ua: string = clientUserAgent()): boolean {
  return /iPhone|iPad|iPod/i.test(ua);
}

export const OPEN_IN_BROWSER_INTENT =
  "intent://nine-lock.fly.dev/#Intent;scheme=https;end";

export const NINE_LOCK_WEB_URL = "https://nine-lock.fly.dev/";
