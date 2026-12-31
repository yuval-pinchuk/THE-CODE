import { useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { useI18n } from "../i18n/I18nProvider";
import { copyText } from "./copyText";
import {
  detectEphemeralSession,
  dismissEphemeralBanner,
  isAndroidUa,
  isEphemeralBannerDismissed,
  isIosUa,
  NINE_LOCK_WEB_URL,
  OPEN_IN_BROWSER_INTENT,
} from "./ephemeralSession";

type Props = {
  /** Suppress while other modal chrome is open. */
  suppressed?: boolean;
};

/**
 * Gentle one-shot banner when the client detects an ephemeral / in-app session.
 * Exact Prodmon copy (EN + HE).
 */
export default function EphemeralSessionBanner({ suppressed = false }: Props) {
  const { t } = useI18n();
  const [visible, setVisible] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (Capacitor.isNativePlatform()) return;
    if (isEphemeralBannerDismissed()) return;
    let cancelled = false;
    void detectEphemeralSession().then((ephemeral) => {
      if (!cancelled && ephemeral) setVisible(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!visible || suppressed) return null;

  const android = isAndroidUa();
  const ios = isIosUa();

  return (
    <div
      className="nl-ephemeral-banner"
      role="status"
      data-testid="ephemeral-session-banner"
    >
      <p className="nl-ephemeral-banner__copy">{t("ephemeralBannerBody")}</p>
      <div className="nl-ephemeral-banner__actions">
        {android ? (
          <a
            className="btn btn-primary nl-ephemeral-banner__cta"
            href={OPEN_IN_BROWSER_INTENT}
          >
            {t("ephemeralOpenBrowser")}
          </a>
        ) : null}
        {ios ? (
          <button
            type="button"
            className="btn btn-primary nl-ephemeral-banner__cta"
            onClick={() => {
              void copyText(NINE_LOCK_WEB_URL).then((ok) => {
                if (ok) setCopied(true);
              });
            }}
          >
            {copied ? t("ephemeralLinkCopied") : t("ephemeralCopyLink")}
          </button>
        ) : null}
        {ios ? (
          <span className="nl-ephemeral-banner__hint">{t("ephemeralPasteSafari")}</span>
        ) : null}
        <button
          type="button"
          className="nl-ephemeral-banner__close"
          aria-label={t("cancel")}
          onClick={() => {
            dismissEphemeralBanner();
            setVisible(false);
          }}
        >
          ✕
        </button>
      </div>
    </div>
  );
}
