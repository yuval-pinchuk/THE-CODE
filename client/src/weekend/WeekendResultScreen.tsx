import { useEffect, useMemo, useRef, useState } from "react";
import { playSound } from "../audio/soundEngine";
import Avatar from "../components/Avatar";
import LabeledGrid from "../components/LabeledGrid";
import { VictoryFxLayer } from "../components/VictoryParticles";
import IgnitedFrameFx from "../components/IgnitedFrameFx";
import FoilCoinsFx from "../components/FoilCoinsFx";
import LockSnapFx from "../components/LockSnapFx";
import { useAvatar } from "../avatar/AvatarContext";
import { VS_COMPUTER_DAILY_CAP } from "../avatar/economy";
import { BackPriority, useBackHandler } from "../backStack";
import { defaultAvatar, sanitizeAvatar } from "../../../shared/avatar";
import { useI18n } from "../i18n/I18nProvider";
import { RichText } from "../i18n/RichText";
import { useSocial } from "../social/SocialContext";
import { formatCountdown, formatSolveTime } from "../daily/format";
import { fetchWeekendLeaderboard } from "./api";
import { buildWeekendShareText, shareWeekendResult, weekendTwistKey } from "./share";
import type {
  WeekendFinishedAttempt,
  WeekendGuess,
  WeekendLeaderboardResponse,
  WeekendLeaderboardRow,
  WeekendLeaderboardScope,
} from "./types";

type Props = {
  result: WeekendFinishedAttempt;
  onHome: () => void;
  onNeedHandle: () => void;
  onOpenPlayer: (row: { userId: string; handle: string; avatar: unknown }) => void;
  onCoinAnim: (running: boolean) => void;
  onToast: (message: string) => void;
};

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function squaresFor(guess: WeekendGuess): ("gold" | "silver" | "empty" | "wrong")[] {
  if (guess.kind === "solve") {
    return guess.correct ? ["gold", "gold", "gold"] : ["wrong"];
  }
  const gold = Math.max(0, Math.min(3, guess.gold));
  const silver = Math.max(0, Math.min(3 - gold, guess.silver));
  const empty = 3 - gold - silver;
  return [
    ...Array.from({ length: gold }, () => "gold" as const),
    ...Array.from({ length: silver }, () => "silver" as const),
    ...Array.from({ length: empty }, () => "empty" as const),
  ];
}

export default function WeekendResultScreen({
  result,
  onHome,
  onNeedHandle,
  onOpenPlayer,
  onCoinAnim,
  onToast,
}: Props) {
  const { t, locale } = useI18n();
  const { avatar, commitWeekendReward, equippedThemeId, equippedFxId } = useAvatar();
  const social = useSocial();
  const solved = result.status === "solved";
  const twistName = t(weekendTwistKey(result.twist));
  const [tab, setTab] = useState<WeekendLeaderboardScope>("global");
  const [boards, setBoards] = useState<Partial<Record<WeekendLeaderboardScope, WeekendLeaderboardResponse>>>({});
  const [awarded, setAwarded] = useState(0);
  const [capped, setCapped] = useState(false);
  const [duplicate, setDuplicate] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const receivedAt = useRef(Date.now());
  const reduced = prefersReducedMotion();
  const needsLockSnap = solved && equippedFxId === "fx_lock_open";
  const [lockDone, setLockDone] = useState(() => !needsLockSnap);

  useEffect(() => {
    setLockDone(!needsLockSnap);
  }, [needsLockSnap, result.weekendId]);

  useBackHandler(onHome, true, BackPriority.screen);

  useEffect(() => {
    receivedAt.current = Date.now();
  }, [result.serverNow, result.endsAt]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!solved) {
      onCoinAnim(false);
      return;
    }
    const reward = commitWeekendReward(result.weekendId, result.rewardBase);
    setAwarded(reward.awarded);
    setCapped(reward.capped);
    setDuplicate(reward.duplicate);
    if (!reward.duplicate) playSound("solve_win");
    if (!reward.duplicate && reward.awarded > 0 && !reduced) {
      onCoinAnim(true);
      playSound("coin_tick");
      const timer = window.setTimeout(() => onCoinAnim(false), 900);
      return () => {
        window.clearTimeout(timer);
        onCoinAnim(false);
      };
    }
    onCoinAnim(false);
    return undefined;
  }, [solved, result.weekendId, result.rewardBase, commitWeekendReward, onCoinAnim, reduced]);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      fetchWeekendLeaderboard("global", result.weekendId),
      fetchWeekendLeaderboard("friends", result.weekendId),
    ])
      .then(([global, friends]) => {
        if (cancelled) return;
        setBoards({ global, friends });
      })
      .catch(() => {
        /* offline: leave empty */
      });
    return () => {
      cancelled = true;
    };
  }, [result.weekendId, social.account?.handle]);

  const endsIn = formatCountdown(
    Math.max(0, result.endsAt - (result.serverNow + (now - receivedAt.current))),
  );

  const shareText = useMemo(
    () =>
      buildWeekendShareText({
        locale,
        twist: result.twist,
        status: result.status,
        solveMs: result.solveMs,
        guessesCount: result.guessesCount,
        guesses: result.guesses,
      }),
    [locale, result],
  );

  async function onShare() {
    const outcome = await shareWeekendResult(shareText);
    if (outcome === "copied") onToast(t("dailyCopiedToast"));
    if (outcome === "failed") onToast(t("dailyShareFailed"));
  }

  const board = boards[tab];
  const crown = solved && Boolean(boards.global?.crown || boards.friends?.crown);
  const friendCount = social.friends.length;
  const title =
    result.status === "solved"
      ? t("weekendSolvedTitle")
      : result.status === "failed"
        ? t("weekendFailedTitle")
        : t("weekendGaveUpTitle");

  function renderRow(row: WeekendLeaderboardRow, pinned = false) {
    const time = formatSolveTime(row.solveMs);
    const config = row.avatar ? sanitizeAvatar(row.avatar) : defaultAvatar();
    return (
      <li
        key={`${pinned ? "pin" : "row"}-${row.userId}-${row.rank}`}
        className={`daily-lb-row${row.isMe ? " is-me" : ""}`}
        aria-label={t("dailyLbRowAria", {
          rank: `#${row.rank}`,
          handle: `@${row.handle}`,
          t: time,
          g: row.guessesCount,
        })}
      >
        <bdi className="nl-rank daily-lb-rank" dir="ltr">
          #{row.rank}
        </bdi>
        <button
          type="button"
          className="daily-lb-avatar"
          disabled={row.isMe}
          onClick={() => {
            if (!row.isMe) onOpenPlayer({ userId: row.userId, handle: row.handle, avatar: row.avatar });
          }}
        >
          <Avatar avatar={config} name={row.handle} size={36} decorative />
        </button>
        <span className="daily-lb-id">
          {row.isMe ? <span className="daily-lb-me">{t("dailyLbMe")} </span> : null}
          <bdi className="nl-handle" dir="ltr">
            @{row.handle}
          </bdi>
        </span>
        <span className="daily-lb-metrics">
          <bdi className="nl-timer daily-lb-time" dir="ltr">
            {time}
          </bdi>
          <span className="daily-lb-guesses">
            <RichText id="dailyLbGuesses" values={{ n: row.guessesCount }} />
          </span>
        </span>
      </li>
    );
  }

  const myRank = board?.me?.rank ?? null;
  const myPinned =
    tab === "global" &&
    board?.me &&
    board.me.listed &&
    myRank != null &&
    myRank > 50 &&
    !board.rows.some((row) => row.isMe);

  function onTabKey(event: React.KeyboardEvent) {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      setTab(tab === "global" ? "friends" : "global");
    }
  }

  if (needsLockSnap && !lockDone) {
    return <LockSnapFx onDone={() => setLockDone(true)} />;
  }

  return (
    <section
      className="daily-result weekend-result"
      data-weekend-result={result.status}
      style={{ position: "relative" }}
    >
      {solved ? (
        <VictoryFxLayer
          burstKey={`weekend-${result.weekendId}`}
          themeId={equippedThemeId}
          fxId={equippedFxId}
          active
        />
      ) : null}
      {solved && equippedFxId === "fx_lightning" ? <IgnitedFrameFx /> : null}
      {solved && equippedFxId === "fx_gold_confetti" ? <FoilCoinsFx /> : null}
      <div className="daily-result-hero" style={{ position: "relative", zIndex: 2 }}>
        <Avatar avatar={avatar} name={social.account?.handle ?? "me"} size={64} decorative />
        {crown ? (
          <span className="weekend-crown" role="img" aria-label={t("weekendCrown")}>
            <span aria-hidden="true">👑</span> {t("weekendCrown")}
          </span>
        ) : null}
        <div className="daily-result-title-row">
          <h2 className="daily-result-title">{title}</h2>
          {solved && awarded > 0 ? (
            <span className={`daily-coin-pill${duplicate || reduced ? " is-static" : " is-anim"}`}>
              <bdi className="nl-num" dir="ltr">
                {t("dailyCoinsPill", { n: awarded })}
              </bdi>
            </span>
          ) : null}
        </div>
        {solved && capped && awarded === 0 ? (
          <p className="daily-cap">
            <RichText id="dailyCoinsCapped" values={{ cap: VS_COMPUTER_DAILY_CAP }} />
          </p>
        ) : null}
        <span className="weekend-twist-pill">{twistName}</span>
      </div>

      <div className="daily-stats">
        <div className="daily-stat">
          <bdi className="nl-num daily-stat-value" dir="ltr">
            {result.guessesCount}
          </bdi>
          <span className="daily-stat-label">{t("dailyStatGuesses")}</span>
        </div>
        <div className="daily-stat">
          <bdi className="nl-timer daily-stat-value" dir="ltr">
            {solved && result.solveMs != null ? formatSolveTime(result.solveMs) : "—"}
          </bdi>
          <span className="daily-stat-label">{t("dailyStatTime")}</span>
        </div>
      </div>

      <ol className="daily-grid daily-guess-grid">
        {result.guesses.map((guess) => {
          const squares = squaresFor(guess);
          const gold = guess.kind === "line" ? guess.gold : guess.correct ? 3 : 0;
          const silver = guess.kind === "line" ? guess.silver : 0;
          return (
            <li
              key={guess.n}
              className="daily-guess-row"
              aria-label={t("coinsLabel", { gold, silver })}
            >
              <bdi className="nl-num daily-guess-n" dir="ltr">
                {guess.n}
              </bdi>
              {squares.map((tone, index) => (
                <span key={index} className={`daily-sq daily-sq-${tone}`} />
              ))}
            </li>
          );
        })}
      </ol>

      {!solved ? (
        <div className="daily-reveal">
          <p>{t("weekendRevealLabel")}</p>
          <LabeledGrid values={result.code} readOnly />
        </div>
      ) : null}

      <pre className="daily-sharebox">{shareText}</pre>
      <button type="button" className="btn daily-share-btn" onClick={() => void onShare()}>
        {t("weekendShare")}
      </button>

      <h3 className="daily-lb-title">{t("weekendLeaderboardTitle")}</h3>
      <div className="daily-tabs" role="tablist" aria-label={t("dailyLbTabsAria")}>
        <button
          type="button"
          role="tab"
          className={`daily-tab${tab === "global" ? " is-active" : ""}`}
          aria-selected={tab === "global"}
          onClick={() => setTab("global")}
          onKeyDown={onTabKey}
        >
          {t("weekendTabGlobal")}
        </button>
        <button
          type="button"
          role="tab"
          className={`daily-tab${tab === "friends" ? " is-active" : ""}`}
          aria-selected={tab === "friends"}
          onClick={() => setTab("friends")}
          onKeyDown={onTabKey}
        >
          {t("weekendTabFriends")}
        </button>
      </div>

      <div role="tabpanel">
        {tab === "global" && board && board.rows.length === 0 ? (
          <p className="daily-empty">{t("weekendLbGlobalEmpty")}</p>
        ) : null}
        {tab === "friends" && friendCount === 0 ? (
          <p className="daily-empty">{t("dailyLbNoFriends")}</p>
        ) : null}
        {tab === "friends" && friendCount > 0 && board && board.rows.filter((r) => !r.isMe).length === 0 ? (
          <p className="daily-empty">{t("weekendLbFriendsEmpty")}</p>
        ) : null}
        <ul className="daily-lb-list">
          {(board?.rows ?? []).map((row) => renderRow(row))}
        </ul>
        {myPinned && board?.me && myRank != null ? (
          <>
            <div className="daily-lb-divider" />
            <p className="daily-lb-your">{t("dailyLbYourRank")}</p>
            {renderRow(
              {
                rank: myRank,
                userId: social.account?.userId ?? "me",
                handle: social.account?.handle ?? "",
                avatar,
                solveMs: board.me.solveMs,
                guessesCount: board.me.guessesCount,
                isMe: true,
              },
              true,
            )}
          </>
        ) : null}
        {!solved ? <p className="daily-empty">{t("dailyLbNotSolvedNote")}</p> : null}
        {solved && board && !board.viewerHasHandle ? (
          <div className="daily-guest">
            <p>{t("dailyGuestPrompt")}</p>
            <button type="button" className="btn btn-primary daily-guest-cta" onClick={onNeedHandle}>
              {t("dailyGuestPromptCta")}
            </button>
          </div>
        ) : null}
      </div>

      <p className="daily-next">
        <RichText id="weekendEndsIn" values={{ time: endsIn }} />
      </p>
      <button type="button" className="btn btn-ghost" onClick={onHome}>
        {t("weekendBackHome")}
      </button>
    </section>
  );
}
