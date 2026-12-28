import { useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n/I18nProvider";
import { RichText } from "../i18n/RichText";
import { formatCountdown } from "../daily/format";
import { weekendTwistKey } from "./share";
import { isWeekendFinished, type WeekendStatusResponse } from "./types";

type Props = {
  status: WeekendStatusResponse;
  offline: boolean;
  busy?: boolean;
  onPlay: () => void;
  onResults: () => void;
};

export default function WeekendHomeBanner({ status, offline, busy = false, onPlay, onResults }: Props) {
  const { t } = useI18n();
  const [now, setNow] = useState(() => Date.now());
  const receivedAt = useRef(Date.now());

  useEffect(() => {
    receivedAt.current = Date.now();
  }, [status.serverNow, status.endsAt]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  if (!status.active) return null;

  const attemptStatus = status.attempt?.status;
  const finished = isWeekendFinished(attemptStatus);
  const inProgress = attemptStatus === "in_progress";
  const disabled = offline || busy;
  const remaining = status.endsAt
    ? Math.max(0, status.endsAt - (status.serverNow + (now - receivedAt.current)))
    : 0;
  const cta = finished ? t("weekendResults") : inProgress ? t("weekendContinue") : t("weekendPlay");
  const onCta = finished ? onResults : onPlay;

  return (
    <article
      className={`weekend-banner${disabled ? " is-disabled" : ""}`}
      data-weekend-state={attemptStatus ?? "unplayed"}
    >
      <span className="weekend-banner-copy">
        <span className="weekend-banner-title">
          {attemptStatus === "solved" ? "✓ " : null}
          {t("weekendTitle")}
        </span>
        <span className="weekend-twist-pill">{t(weekendTwistKey(status.twist))}</span>
        <span className="weekend-banner-sub">
          <RichText id="weekendEndsIn" values={{ time: formatCountdown(remaining) }} />
        </span>
      </span>
      <button
        type="button"
        className="btn weekend-banner-cta daily-cta"
        disabled={disabled}
        onClick={onCta}
      >
        {cta}
      </button>
    </article>
  );
}
