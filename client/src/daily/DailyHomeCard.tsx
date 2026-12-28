import { useEffect, useRef, useState, type ReactNode } from "react";
import { useI18n } from "../i18n/I18nProvider";
import { RichText } from "../i18n/RichText";
import FreezeBadge from "../shop/FreezeBadge";
import { formatCountdown, utcDayFromDate, challengeNumberLabel } from "./format";
import { monthShort } from "./months";
import type { DailyStatusKind, DailyStatusResponse } from "./types";

export type DailyCardMode = DailyStatusKind | "offline" | "unavailable";

type Props = {
  status: DailyStatusResponse | null;
  mode: DailyCardMode;
  busy?: boolean;
  onPlay: () => void;
  onContinue: () => void;
  onShare: () => void;
  onResults: () => void;
};

function streakLabel(
  t: (key: "dailyCardStreak" | "dailyCardStreakOne" | "dailyCardStreakZero", vars?: Record<string, string | number>) => string,
  n: number,
): string {
  if (n <= 0) return t("dailyCardStreakZero");
  if (n === 1) return t("dailyCardStreakOne");
  return t("dailyCardStreak", { n });
}

export default function DailyHomeCard({
  status,
  mode,
  busy = false,
  onPlay,
  onContinue,
  onShare,
  onResults,
}: Props) {
  const { t, locale } = useI18n();
  const [now, setNow] = useState(() => Date.now());
  const receivedAt = useRef(Date.now());

  useEffect(() => {
    receivedAt.current = Date.now();
  }, [status?.serverNow, status?.nextResetAt]);

  useEffect(() => {
    if (!status) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [status]);

  const remaining = status
    ? Math.max(0, status.nextResetAt - (status.serverNow + (now - receivedAt.current)))
    : 0;
  const countdown = formatCountdown(remaining);
  const dailyDate = status?.dailyDate ?? new Date().toISOString().slice(0, 10);
  const { day, monthIndex } = utcDayFromDate(dailyDate);
  const month = monthShort(locale, monthIndex);
  const challengeNo = status?.challengeNo ?? 0;
  const n = challengeNumberLabel(challengeNo);
  const streak = status?.streak?.current ?? 0;
  const freezes = status?.streakFreeze ?? 0;
  const done = mode === "solved";
  const disabled = mode === "offline" || mode === "unavailable" || busy;

  let title = (
    <RichText id="dailyCardTitle" values={{ n }} />
  );
  let sub: ReactNode = t("dailyCardSubNew");
  let cta = t("dailyCardPlay");
  let onCta = onPlay;
  let secondary = false;

  if (mode === "in_progress") {
    sub = t("dailyCardInProgress");
    cta = t("dailyCardContinue");
    onCta = onContinue;
  } else if (mode === "solved") {
    title = <>✓ {t("dailyCardDone")}</>;
    sub = (
      <>
        <RichText id="dailyCardDoneSub" values={{ n: streak, t: countdown }} />
        <FreezeBadge count={freezes} />
      </>
    );
    cta = t("dailyCardShare");
    onCta = onShare;
    secondary = true;
  } else if (mode === "gave_up") {
    title = <>{t("dailyCardGaveUp")}</>;
    sub = <RichText id="dailyNextIn" values={{ t: countdown }} />;
    cta = t("dailyCardResults");
    onCta = onResults;
  } else if (mode === "unplayed") {
    sub = (
      <>
        🔥 {streakLabel(t, streak)}
        <FreezeBadge count={freezes} />
      </>
    );
  }

  if (mode === "offline" || mode === "unavailable") {
    sub = t("dailyCardOffline");
  } else if (mode === "unplayed") {
    /* keep streak sub */
  }

  function onCardClick() {
    if (disabled) return;
    if (mode === "unplayed") onPlay();
    else if (mode === "in_progress") onContinue();
    else onResults();
  }

  return (
    <article
      className={`daily-card${done ? " is-done" : ""}${disabled ? " is-disabled" : ""}`}
      data-daily-state={mode}
    >
      <button
        type="button"
        className="daily-card-main"
        onClick={onCardClick}
        disabled={disabled}
      >
        <span className="daily-cal" aria-hidden="true">
          <bdi className="nl-num daily-cal-day" dir="ltr">
            {day}
          </bdi>
          <span className="daily-cal-month">{month}</span>
        </span>
        <span className="daily-card-copy">
          <span className="daily-card-title">{title}</span>
          <span className="daily-card-sub">{sub}</span>
        </span>
      </button>
      <button
        type="button"
        className={`btn daily-cta${secondary ? " daily-cta-secondary" : ""}`}
        disabled={disabled}
        onClick={(event) => {
          event.stopPropagation();
          if (!disabled) onCta();
        }}
      >
        {cta}
      </button>
    </article>
  );
}
