import { useEffect, useRef } from "react";
import { useI18n } from "../i18n/I18nProvider";
import { ackFreezeNotice } from "./consumablesApi";
import { FreezeShieldIcon } from "./FreezeBadge";

export const FREEZE_BANNER_MS = 6000;

/** Non-blocking "Streak Freeze used" notice. Acked once when shown; hides after 6s or on dismiss. */
export default function FreezeBanner({ onDone }: { onDone: () => void }) {
  const { t } = useI18n();
  const acked = useRef(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    if (!acked.current) {
      acked.current = true;
      void ackFreezeNotice().catch(() => {
        /* the server shows it again next open */
      });
    }
    const id = window.setTimeout(() => onDoneRef.current(), FREEZE_BANNER_MS);
    return () => window.clearTimeout(id);
  }, []);

  return (
    <div className="freeze-banner" role="status" aria-live="polite">
      <FreezeShieldIcon size={22} />
      <span className="freeze-banner-text">{t("freezeUsedBanner")}</span>
      <button
        type="button"
        className="freeze-banner-close"
        aria-label={t("close")}
        onClick={() => onDoneRef.current()}
      >
        <span aria-hidden="true">✕</span>
      </button>
    </div>
  );
}
