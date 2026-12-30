import { useEffect, useMemo, useRef, useState } from "react";
import Avatar from "../components/Avatar";
import LabeledGrid from "../components/LabeledGrid";
import { useAvatar } from "../avatar/AvatarContext";
import { VS_COMPUTER_DAILY_CAP } from "../avatar/economy";
import { BackPriority, useBackHandler } from "../backStack";
import { VictoryFxLayer } from "../components/VictoryParticles";
import IgnitedFrameFx from "../components/IgnitedFrameFx";
import FoilCoinsFx from "../components/FoilCoinsFx";
import LockSnapFx from "../components/LockSnapFx";
import { playSound } from "../audio/soundEngine";
import { defaultAvatar, sanitizeAvatar } from "../../../shared/avatar";
import { useI18n } from "../i18n/I18nProvider";
import { RichText } from "../i18n/RichText";
import { useSocial } from "../social/SocialContext";
import FreezeBadge from "../shop/FreezeBadge";
import { fetchDailyLeaderboard } from "./api";
import {
  challengeNumberLabel,
  formatCountdown,
  formatDailyDate,
  formatSolveTime,
} from "./format";
import { buildDailyShareText, shareDailyResult } from "./share";
import type {
  DailyFinishedAttempt,
  DailyGuess,
  DailyLeaderboardResponse,
  DailyLeaderboardRow,
} from "./types";

type Props = {
  result: DailyFinishedAttempt;
  onHome: () => void;
  onNeedHandle: () => void;
  onOpenPlayer: (row: { userId: string; handle: string; avatar: unknown }) => void;
  onCoinAnim: (running: boolean) => void;
  onToast: (message: string) => void;
  streakFreeze?: number;
  onArchive?: () => void;
};

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function squaresFor(guess: DailyGuess): ("gold" | "silver" | "empty" | "wrong")[] {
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

function rowAria(
  t: (key: "dailyLbRowAria", vars?: Record<string, string | number>) => string,
  rank: number,
  handle: string,
  time: string,
  guesses: number,
) {
  return t("dailyLbRowAria", { rank: `#${rank}`, handle: `@${handle}`, t: time, g: guesses });
}

export default function DailyResultScreen({
  result,
  onHome,
  onNeedHandle,
  onOpenPlayer,
  onCoinAnim,
  onToast,
  streakFreeze = 0,
  onArchive,
}: Props) {
  const { t, locale } = useI18n();
  const { avatar, commitDailyReward, equippedThemeId, equippedFxId } = useAvatar();
  const social = useSocial();
  const solved = result.status === "solved";
  const n = challengeNumberLabel(result.challengeNo);
  const date = formatDailyDate(result.dailyDate);
  const [tab, setTab] = useState<"global" | "friends">("global");
  const [boards, setBoards] = useState<Partial<Record<"global" | "friends", DailyLeaderboardResponse>>>({});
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
  }, [needsLockSnap, result.dailyDate]);

  useBackHandler(onHome, true, BackPriority.screen);

  useEffect(() => {
    receivedAt.current = Date.now();
  }, [result.serverNow, result.nextResetAt]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!solved || result.archive) {
      onCoinAnim(false);
      if (solved && result.archive) playSound("solve_win");
      return;
    }
    const reward = commitDailyReward(result.dailyDate, result.rewardBase);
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
  }, [solved, result.archive, result.dailyDate, result.rewardBase, commitDailyReward, onCoinAnim, reduced]);

  useEffect(() => {
    if (result.archive) return;
    let cancelled = false;
    void Promise.all([
      fetchDailyLeaderboard("global", result.dailyDate),
      fetchDailyLeaderboard("friends", result.dailyDate),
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
  }, [result.archive, result.dailyDate, social.account?.handle]);

  const nextIn = formatCountdown(
    Math.max(0, result.nextResetAt - (result.serverNow + (now - receivedAt.current))),
  );

  const shareText = useMemo(
    () =>
      buildDailyShareText({
        locale,
        challengeNo: result.challengeNo,
        status: result.status,
        solveMs: result.solveMs,
        guessesCount: result.guessesCount,
        guesses: result.guesses,
        streak: result.streak.current,
      }),
    [locale, result],
  );

  async function onShare() {
    const outcome = await shareDailyResult(shareText);
    if (outcome === "copied") onToast(t("dailyCopiedToast"));
    if (outcome === "failed") onToast(t("dailyShareFailed"));
  }

  const board = boards[tab];
  const friendCount = social.friends.length;

  function renderRow(row: DailyLeaderboardRow, pinned = false) {
    const time = formatSolveTime(row.solveMs);
    const config = row.avatar ? sanitizeAvatar(row.avatar) : defaultAvatar();
    return (
      <li
        key={`${pinned ? "pin" : "row"}-${row.userId}-${row.rank}`}
        className={`daily-lb-row${row.isMe ? " is-me" : ""}`}
        aria-label={rowAria(t, row.rank, row.handle, time, row.guessesCount)}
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

  const myPinned =
    tab === "global" &&
    board?.me &&
    board.me.listed &&
    board.me.rank > 50 &&
    !board.rows.some((row) => row.isMe);

  if (needsLockSnap && !lockDone) {
    return <LockSnapFx onDone={() => setLockDone(true)} />;
  }

  return (
    <section className="daily-result" style={{ position: "relative" }}>
      {solved ? (
        <VictoryFxLayer
          burstKey={`daily-${result.dailyDate}`}
          themeId={equippedThemeId}
          fxId={equippedFxId}
          active
        />
      ) : null}
      {solved && equippedFxId === "fx_lightning" ? <IgnitedFrameFx /> : null}
      {solved && equippedFxId === "fx_gold_confetti" ? <FoilCoinsFx /> : null}
      <div className="daily-result-hero" style={{ position: "relative", zIndex: 2 }}>
        <Avatar avatar={avatar} name={social.account?.handle ?? "me"} size={64} decorative />
        <div className="daily-result-title-row">
          <h2 className="daily-result-title">
            {solved ? t("dailyResultSolvedTitle") : t("dailyResultGaveUpTitle")}
          </h2>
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
        <p className="daily-result-sub">
          <RichText id="dailyResultSub" values={{ n, date }} />
        </p>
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
        <div className="daily-stat">
          <bdi className="nl-num daily-stat-value" dir="ltr">
            {solved ? result.streak.current : 0}
          </bdi>
          <span className="daily-stat-label">
            {t("dailyStatStreak")}
            <FreezeBadge count={streakFreeze} />
          </span>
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
          <p>{t("dailyRevealLabel")}</p>
          <LabeledGrid values={result.code} readOnly />
        </div>
      ) : null}

      <pre className="daily-sharebox">{shareText}</pre>
      <button type="button" className="btn daily-share-btn" onClick={() => void onShare()}>
        {t("dailyShareButton")}
      </button>

      <h3 className="daily-lb-title">{t("dailyLbTitle")}</h3>
      <div className="daily-tabs" role="tablist" aria-label={t("dailyLbTabsAria")}>
        <button
          type="button"
          role="tab"
          className={`daily-tab${tab === "global" ? " is-active" : ""}`}
          aria-selected={tab === "global"}
          onClick={() => setTab("global")}
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
              event.preventDefault();
              setTab(tab === "global" ? "friends" : "global");
            }
          }}
        >
          {t("dailyLbTabGlobal")}
        </button>
        <button
          type="button"
          role="tab"
          className={`daily-tab${tab === "friends" ? " is-active" : ""}`}
          aria-selected={tab === "friends"}
          onClick={() => setTab("friends")}
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
              event.preventDefault();
              setTab(tab === "global" ? "friends" : "global");
            }
          }}
        >
          {t("dailyLbTabFriends")}
        </button>
      </div>

      <div role="tabpanel">
        {tab === "global" && board && board.rows.length === 0 ? (
          <p className="daily-empty">{t("dailyLbGlobalEmpty")}</p>
        ) : null}
        {tab === "friends" && friendCount === 0 ? (
          <p className="daily-empty">{t("dailyLbNoFriends")}</p>
        ) : null}
        {tab === "friends" && friendCount > 0 && board && board.rows.filter((r) => !r.isMe).length === 0 ? (
          <p className="daily-empty">{t("dailyLbFriendsEmpty")}</p>
        ) : null}
        <ul className="daily-lb-list">
          {(board?.rows ?? []).map((row) => renderRow(row))}
        </ul>
        {myPinned && board?.me ? (
          <>
            <div className="daily-lb-divider" />
            <p className="daily-lb-your">{t("dailyLbYourRank")}</p>
            {renderRow(
              {
                rank: board.me.rank,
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

      {result.archive ? (
        <p className="daily-archive-note">{t("archiveNote")}</p>
      ) : (
        <p className="daily-next">
          <RichText id="dailyNextIn" values={{ t: nextIn }} />
        </p>
      )}
      {onArchive ? (
        <button
          type="button"
          className="btn btn-ghost"
          style={{ width: "auto", flex: "0 0 auto" }}
          onClick={onArchive}
        >
          {t("archive")}
        </button>
      ) : null}
      <button type="button" className="btn btn-ghost" onClick={onHome}>
        {t("dailyBackHome")}
      </button>
    </section>
  );
}
