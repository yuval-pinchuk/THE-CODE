import { useEffect, useState } from "react";
import { useI18n } from "../i18n/I18nProvider";
import { RichText } from "../i18n/RichText";

type Props = {
  code: string;
  onDismiss: () => void;
};

const HIDE_MS = 8000;

export default function RoomEndedBanner({ code, onDismiss }: Props) {
  const { t } = useI18n();
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    const timer = window.setTimeout(onDismiss, HIDE_MS);
    return () => window.clearTimeout(timer);
  }, [paused, onDismiss, code]);

  return (
    <div
      className="room-ended"
      role="status"
      aria-live="polite"
      aria-atomic="true"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={(event) => {
        const next = event.relatedTarget;
        if (next instanceof Node && event.currentTarget.contains(next)) return;
        setPaused(false);
      }}
    >
      <p className="room-ended-text">
        <RichText id="roomEnded" values={{ code }} />
      </p>
      <button
        type="button"
        className="room-ended-close"
        aria-label={t("dismissNotice")}
        onClick={onDismiss}
      >
        ×
      </button>
    </div>
  );
}
