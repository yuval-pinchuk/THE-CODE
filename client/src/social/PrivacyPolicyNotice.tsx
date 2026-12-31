import { useState } from "react";
import { Capacitor } from "@capacitor/core";
import { useI18n } from "../i18n/I18nProvider";
import { safeLocalStorage } from "../safeStorage";

/** One-time §10 notice for the 31.12.2026 privacy update (cookie + browser kind). */
export const PRIVACY_NOTICE_DISMISS_KEY = "ninelock_privacy_notice_v2026_12_31";

/** Absolute URL so home does not expose bare `a[href='/privacy']` (settings still does). */
export function privacyPolicyNoticeHref(): string {
  if (Capacitor.isNativePlatform()) {
    const origin = String(
      import.meta.env.VITE_PUBLIC_GAME_URL || "https://nine-lock.fly.dev",
    ).replace(/\/$/, "");
    return `${origin}/privacy`;
  }
  if (typeof window !== "undefined" && window.location?.origin) {
    return `${window.location.origin}/privacy`;
  }
  return "https://nine-lock.fly.dev/privacy";
}

export function isPrivacyNoticeDismissed(): boolean {
  return safeLocalStorage.getItem(PRIVACY_NOTICE_DISMISS_KEY) === "1";
}

export function dismissPrivacyNotice(): void {
  safeLocalStorage.setItem(PRIVACY_NOTICE_DISMISS_KEY, "1");
}

export function resetPrivacyNoticeForTests(): void {
  safeLocalStorage.removeItem(PRIVACY_NOTICE_DISMISS_KEY);
}

type Props = {
  suppressed?: boolean;
};

/**
 * Exact Prodmon privacy-update.md copy. Shown on web and native app once until ✕.
 */
export default function PrivacyPolicyNotice({ suppressed = false }: Props) {
  const { t, locale } = useI18n();
  const [visible, setVisible] = useState(() => !isPrivacyNoticeDismissed());

  if (!visible || suppressed) return null;

  const he = locale === "he";
  const href = privacyPolicyNoticeHref();

  return (
    <div
      className="nl-privacy-notice"
      role="status"
      dir={he ? "rtl" : "ltr"}
      data-testid="privacy-policy-notice"
    >
      <p className="nl-privacy-notice__copy">
        {he ? (
          <>
            עדכנו את מדיניות הפרטיות: עוגייה הכרחית אחת שומרת את הכינוי שלכם.{" "}
            <a
              className="nl-privacy-notice__link"
              href={href}
              target="_blank"
              rel="noopener noreferrer"
            >
              למדיניות
            </a>
          </>
        ) : (
          <>
            We updated our privacy policy: one essential cookie keeps your @handle.{" "}
            <a
              className="nl-privacy-notice__link"
              href={href}
              target="_blank"
              rel="noopener noreferrer"
            >
              Read it
            </a>
          </>
        )}
      </p>
      <button
        type="button"
        className="nl-privacy-notice__close"
        aria-label={t("cancel")}
        onClick={() => {
          dismissPrivacyNotice();
          setVisible(false);
        }}
      >
        ✕
      </button>
    </div>
  );
}
