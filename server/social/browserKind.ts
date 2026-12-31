/**
 * Coarse browser-kind classifier for analytics / ephemeral handle release.
 * Stores ONLY the category — never the raw User-Agent string.
 *
 * Allowed: 'app' | 'whatsapp' | 'other_inapp' | 'browser'
 * Native Capacitor sends an explicit header (not UA sniffing alone).
 */
export type BrowserKind = "app" | "whatsapp" | "other_inapp" | "browser";

/** Explicit native client header: X-NineLock-Client: app */
export const NATIVE_CLIENT_HEADER = "x-ninelock-client";

const WHATSAPP_RE = /WhatsApp/i;
const OTHER_INAPP_RE =
  /Instagram|FBAN|FBAV|Telegram|Line\/|TikTok|; wv\)|WebView|GSA\/|Twitter|LinkedInApp|Snapchat|Discord|Slack|Messenger/i;

export function classifyBrowserKind(
  userAgent: string | null | undefined,
  clientHeader?: string | null,
): BrowserKind {
  const header = (clientHeader ?? "").trim().toLowerCase();
  if (header === "app") return "app";

  const ua = userAgent ?? "";
  if (!ua.trim()) return "browser";
  if (WHATSAPP_RE.test(ua)) return "whatsapp";
  if (OTHER_INAPP_RE.test(ua)) return "other_inapp";
  return "browser";
}
