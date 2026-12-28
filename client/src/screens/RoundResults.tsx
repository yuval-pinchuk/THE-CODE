import { useEffect, useRef, useState } from "react";
import type { AvatarConfig } from "../../../shared/avatar";
import type { HistoryEntry, PublicRoomState, RoundResultEntry } from "@shared/types";
import { useAvatarOptional } from "../avatar/AvatarContext";
import { playSound } from "../audio/soundEngine";
import { displayedAvatar } from "../avatar/display";
import { defaultEconomy, describeReward, localDateString, toRewardInput } from "../avatar/economy";
import Avatar from "../components/Avatar";
import Coins from "../components/Coins";
import HistAttemptMini from "../components/HistAttemptMini";
import PlayerName, { isComputerName, shownPlayerName } from "../components/PlayerName";
import RewardLine from "../components/RewardLine";
import { ConfettiBurst } from "../components/SolveCelebration";
import { useI18n } from "../i18n/I18nProvider";
import { RichText } from "../i18n/RichText";
import AddFriendButton from "../social/AddFriendButton";
import PlayerAvatarButton from "../social/PlayerAvatarButton";
import { openPlayerCard } from "../social/openPlayerCard";
import {
  podiumSteps,
  rankAriaLabel,
  roundAnnounce,
  winnerName,
  winnerTarget,
} from "../roundResultsCopy";

/** Rounds whose entrance animation has already played. Returning from the board must not replay it. */
const shownResultRounds = new Set<string>();

type Props = {
  state: PublicRoomState;
  playerId: string;
  busy: boolean;
  playAgainError: string | null;
  onPlayAgain: () => void;
  onViewBoard: () => void;
  onLeave: () => void;
  onBindBack?: (handler: (() => boolean) | null) => void;
};

function playerName(state: PublicRoomState, id: string): string {
  const seated = state.players.find((player) => player.id === id)?.name;
  if (seated) return seated;
  const snap = state.results?.entries.find((entry) => entry.playerId === id)?.playerName;
  if (snap) return snap;
  for (const entry of state.history) {
    if (entry.playerId === id) return entry.playerName;
  }
  return "";
}

function viewerVoted(state: PublicRoomState, playerId: string): boolean {
  return Boolean(state.players.find((player) => player.id === playerId)?.wantsRestart);
}

function prefersReducedMotion(): boolean {
  if (typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export default function RoundResults({
  state,
  playerId,
  busy,
  playAgainError,
  onPlayAgain,
  onViewBoard,
  onLeave,
  onBindBack,
}: Props) {
  const results = state.results;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const historyButtonRef = useRef<HTMLButtonElement>(null);
  const closeHistoryRef = useRef<HTMLButtonElement>(null);
  const [announce, setAnnounce] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const alreadyWaiting = viewerVoted(state, playerId);
  const [waiting, setWaiting] = useState(alreadyWaiting);
  const waitingRef = useRef(alreadyWaiting);
  const [reduced, setReduced] = useState(prefersReducedMotion);
  const roundId = results?.roundId ?? null;
  const roundKey = results?.roundId ?? "";
  const replayRef = useRef<{ key: string; replay: boolean } | null>(null);
  if (roundKey && replayRef.current?.key !== roundKey) {
    replayRef.current = { key: roundKey, replay: shownResultRounds.has(roundKey) };
  }
  const replay = replayRef.current?.key === roundKey && replayRef.current.replay;
  const { t, locale } = useI18n();
  const avatarApi = useAvatarOptional();
  const compact = useCompactResults();
  const reward = avatarApi
    ? avatarApi.previewReward(state, playerId)
    : describeReward(toRewardInput(state, playerId), defaultEconomy(), localDateString(new Date()));

  useEffect(() => {
    if (!state.results) return;
    avatarApi?.commitReward(state, playerId);
  }, [avatarApi, state, playerId]);

  const tickedRound = useRef<string | null>(null);
  useEffect(() => {
    if (!roundKey || replay || tickedRound.current === roundKey) return;
    tickedRound.current = roundKey;
    if (reward.awarded > 0 && !reward.duplicate) playSound("coin_tick");
  }, [roundKey, replay, reward.awarded, reward.duplicate]);

  const announcedWinner = state.results ? winnerName(state) : "";
  const announcedBot = Boolean(
    state.players.find((player) => player.id === state.results?.winnerId)?.isBot,
  );
  useEffect(() => {
    if (!state.results) return;
    setAnnounce(roundAnnounce(shownPlayerName(t, announcedWinner, announcedBot), locale));
  }, [roundId, locale, announcedWinner, announcedBot, state.results, t]);

  useEffect(() => {
    if (!roundKey || replay) return;
    let cancel = false;
    // After paint, so a Strict Mode remount still plays the entrance once.
    queueMicrotask(() => {
      if (!cancel) shownResultRounds.add(roundKey);
    });
    return () => {
      cancel = true;
    };
  }, [roundKey, replay]);

  useEffect(() => {
    if (!results) return;
    // A later vote updates `state` but must not close history.
    headingRef.current?.focus();
    setHistoryOpen(false);
    const voted = viewerVoted(state, playerId);
    waitingRef.current = voted;
    setWaiting(voted);
  }, [roundId]);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => setReduced(media.matches);
    apply();
    media.addEventListener?.("change", apply);
    return () => media.removeEventListener?.("change", apply);
  }, []);

  useEffect(() => {
    if (!playAgainError || viewerVoted(state, playerId)) return;
    waitingRef.current = false;
    setWaiting(false);
  }, [playAgainError, state, playerId]);

  useEffect(() => {
    if (!onBindBack) return;
    onBindBack(() => {
      if (!historyOpen) return false;
      setHistoryOpen(false);
      historyButtonRef.current?.focus();
      return true;
    });
    return () => onBindBack(null);
  }, [historyOpen, onBindBack]);

  useEffect(() => {
    if (!historyOpen) return;
    closeHistoryRef.current?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setHistoryOpen(false);
      historyButtonRef.current?.focus();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [historyOpen]);

  if (!results) return null;

  const name = shownPlayerName(
    t,
    winnerName(state),
    Boolean(state.players.find((player) => player.id === results.winnerId)?.isBot),
  );
  const viewerWon = results.winnerId === playerId;
  const target = winnerTarget(state);
  const seatedIds = new Set(state.players.map((player) => player.id));
  const ranking = results.entries.filter(
    (entry) => seatedIds.has(entry.playerId) || entry.left,
  );
  const steps = podiumSteps(ranking);
  const history = [...state.history].reverse();

  function playAgain() {
    if (waitingRef.current || busy) return;
    waitingRef.current = true;
    setWaiting(true);
    onPlayAgain();
  }

  function closeHistory() {
    setHistoryOpen(false);
    historyButtonRef.current?.focus();
  }

  return (
    <div className={`panel results-screen${replay ? " results-settled" : ""}`}>
      <p className="results-visually-hidden" role="status" aria-live="polite">
        {announce}
      </p>
      <div className="results-scroll">
        <div className="banner win results-banner">
          {viewerWon && !replay ? (
            <ConfettiBurst
              burstKey={results.roundId}
              themeId={avatarApi?.equippedThemeId ?? "theme_classic"}
              fxId={avatarApi?.equippedFxId ?? "fx_classic"}
              active={viewerWon}
            />
          ) : null}
          <span className="results-trophy" aria-hidden="true">
            🏆
          </span>
          <h2 ref={headingRef} className="results-kicker" tabIndex={-1}>
            {t("roundOver")}
          </h2>
          <p className="results-winner-title">
            {viewerWon ? (
              t("youWon")
            ) : (
              <>
                <span className="results-winner-label">{t("winnerLabel")}</span>{" "}
                <span className="results-winner-name">
                  <bdi>{name}</bdi>
                </span>
              </>
            )}
          </p>
          {target.name ? (
            <p className="results-winner-sub">
              <RichText
                id={
                  isComputerName(target.name)
                    ? target.guesses === 1
                      ? "winnerSub1Bot"
                      : "winnerSubBot"
                    : target.guesses === 1
                      ? "winnerSub1"
                      : "winnerSub"
                }
                values={{ target: target.name, n: target.guesses }}
              />
            </p>
          ) : null}
        </div>
        <RewardLine view={reward} />

        {steps.length > 0 ? (
          <ol className="podium" dir="ltr" aria-label={t("podiumLabel")} data-steps={steps.length}>
            {steps.map((entry) => (
              <PodiumStep
                key={entry.playerId}
                state={state}
                entry={entry}
                viewerId={playerId}
                selfAvatar={avatarApi?.avatar ?? null}
                avatarSize={compact ? 44 : 56}
              />
            ))}
          </ol>
        ) : null}

        <h3 className="results-section-title">{t("ranking")}</h3>
        <ul className="player-list">
          {ranking.map((entry) => (
            <RankRow
              key={entry.playerId}
              state={state}
              entry={entry}
              viewerId={playerId}
              selfAvatar={avatarApi?.avatar ?? null}
            />
          ))}
        </ul>

        <button
          ref={historyButtonRef}
          type="button"
          className="results-history-link"
          onClick={() => setHistoryOpen(true)}
        >
          {t("guessHistory")}
        </button>
      </div>

      <div className="results-actions">
        <button
          type="button"
          className="btn btn-primary results-play"
          disabled={waiting || busy}
          onClick={playAgain}
        >
          {waiting ? t("playAgainWait") : t("playAgain")}
          {waiting ? <span className="results-spinner" aria-hidden="true" /> : null}
        </button>
        {playAgainError ? (
          <p className="results-alert" role="alert">
            {playAgainError}
          </p>
        ) : null}
        <div className="results-actions-row">
          <button type="button" className="btn btn-ghost" onClick={onViewBoard}>
            {t("viewBoard")}
          </button>
          <button type="button" className="btn btn-ghost" onClick={onLeave}>
            {t("leave")}
          </button>
        </div>
      </div>

      {historyOpen ? (
        <div
          className="modal-backdrop results-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeHistory();
          }}
        >
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label={t("guessHistory")}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                closeHistory();
                return;
              }
              if (event.key !== "Tab") return;
              const root = event.currentTarget;
              const items = [...root.querySelectorAll<HTMLElement>("button, [href], input, select, textarea")];
              const first = items[0];
              const last = items[items.length - 1];
              if (!first || !last) return;
              if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
              } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
              }
            }}
          >
            <h2>{t("guessHistory")}</h2>
            {history.length === 0 ? (
              <p className="results-hidden-code">{t("noGuesses")}</p>
            ) : (
              <ul className="history">
                {history.map((entry) => (
                  <HistoryRow key={entry.id} entry={entry} />
                ))}
              </ul>
            )}
            <button
              ref={closeHistoryRef}
              type="button"
              className="btn results-modal-close"
              onClick={closeHistory}
            >
              {t("close")}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function StatPhrase({ text }: { text: string }) {
  const parts = text.split(/(\d+)/);
  return (
    <bdi>
      {parts.map((part, index) =>
        /^\d+$/.test(part) ? (
          <bdi key={index} dir="ltr">
            {part}
          </bdi>
        ) : (
          <span key={index}>{part}</span>
        ),
      )}
    </bdi>
  );
}

function useCompactResults(): boolean {
  const query = "(max-width: 360px) and (max-height: 640px)";
  const [compact, setCompact] = useState(() =>
    typeof window.matchMedia === "function" ? window.matchMedia(query).matches : false,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia(query);
    const apply = () => setCompact(media.matches);
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);
  return compact;
}

function PodiumStep({
  state,
  entry,
  viewerId,
  selfAvatar,
  avatarSize,
}: {
  state: PublicRoomState;
  entry: RoundResultEntry;
  viewerId: string;
  selfAvatar: AvatarConfig | null;
  avatarSize: number;
}) {
  const { t, locale } = useI18n();
  const player = state.players.find((item) => item.id === entry.playerId);
  const raw = player?.name || entry.playerName || playerName(state, entry.playerId);
  const shown = shownPlayerName(t, raw, player?.isBot);
  const place = entry.solveOrder ?? 1;
  const label = rankAriaLabel({
    place,
    name: shown,
    solved: true,
    guesses: entry.guessCount,
    wrongSolves: entry.wrongSolves,
    you: entry.playerId === viewerId,
    left: Boolean(entry.left),
    locale,
  });
  const face = displayedAvatar({
    player,
    entryAvatar: entry.avatar,
    selfId: viewerId,
    selfAvatar,
  });
  const clickable = entry.playerId !== viewerId && !player?.isBot;
  return (
    <li
      className={`podium-step podium-place-${place}`}
      data-place={place}
      aria-label={label}
    >
      {clickable ? (
        <PlayerAvatarButton
          avatar={face}
          name={raw}
          size={avatarSize}
          className="podium-avatar"
          ariaLabel={t("playerCardOpenAria", {
            handle: player?.handle ? `@${player.handle}` : shown,
          })}
          onOpen={() =>
            openPlayerCard({
              userId: player?.socialUserId ?? null,
              name: raw,
              handle: player?.handle ?? null,
              avatar: player?.avatar ?? entry.avatar ?? face,
            })
          }
        />
      ) : (
        <Avatar
          avatar={face}
          name={raw}
          size={avatarSize}
          decorative
          className="podium-avatar"
        />
      )}
      <span className={`podium-medal podium-medal-${place}`} aria-hidden="true">
        <span className="podium-medal-num">{place}</span>
      </span>
      <div className="podium-block" aria-hidden="true">
        <span className="podium-name">
          <PlayerName name={raw} bot={player?.isBot} />
        </span>
        <span className="podium-place-num">{place}</span>
      </div>
    </li>
  );
}

function RankRow({
  state,
  entry,
  viewerId,
  selfAvatar,
}: {
  state: PublicRoomState;
  entry: RoundResultEntry;
  viewerId: string;
  selfAvatar: AvatarConfig | null;
}) {
  const { t, locale } = useI18n();
  const player = state.players.find((item) => item.id === entry.playerId);
  const raw = player?.name || entry.playerName || playerName(state, entry.playerId);
  const solved = entry.solveOrder != null;
  const shown = shownPlayerName(t, raw, player?.isBot);
  const label = rankAriaLabel({
    place: entry.solveOrder,
    name: shown,
    solved,
    guesses: entry.guessCount,
    wrongSolves: entry.wrongSolves,
    you: entry.playerId === viewerId,
    left: Boolean(entry.left),
    locale,
  });
  const guess = entry.guessCount === 1 ? t("guessOne") : t("guessMany", { n: entry.guessCount });
  const wrong = entry.wrongSolves === 1 ? t("wrongOne") : t("wrongMany", { n: entry.wrongSolves });
  const placeTone = solved && entry.solveOrder != null && entry.solveOrder <= 3 ? ` place-${entry.solveOrder}` : "";
  const face = displayedAvatar({
    player,
    entryAvatar: entry.avatar,
    selfId: viewerId,
    selfAvatar,
  });
  const clickable = entry.playerId !== viewerId && !player?.isBot;
  return (
    <li className="results-rank" aria-label={label}>
      <div className="results-rank-top">
        {clickable ? (
          <PlayerAvatarButton
            avatar={face}
            name={raw}
            size={38}
            ariaLabel={t("playerCardOpenAria", {
              handle: player?.handle ? `@${player.handle}` : shown,
            })}
            onOpen={() =>
              openPlayerCard({
                userId: player?.socialUserId ?? null,
                name: raw,
                handle: player?.handle ?? null,
                avatar: player?.avatar ?? entry.avatar ?? face,
              })
            }
          />
        ) : (
          <Avatar avatar={face} name={raw} size={38} decorative />
        )}
        <span className={`results-place${solved ? "" : " unranked"}${placeTone}`} dir="ltr" aria-hidden="true">
          {solved ? entry.solveOrder : "–"}
        </span>
        <span className="results-name">
          <PlayerName name={raw} bot={player?.isBot} />
        </span>
        <span className="results-badges">
          {entry.playerId === viewerId ? <span className="results-badge">{t("you")}</span> : null}
          {player?.isBot ? <span className="results-badge">{t("computer")}</span> : null}
          {entry.left ? <span className="results-badge left">{t("leftBadge")}</span> : null}
          <span className={`results-badge${solved ? "" : " quiet"}`}>
            {solved ? t("solved") : t("notSolved")}
          </span>
        </span>
        {!player?.isBot && entry.playerId !== viewerId ? (
          <AddFriendButton
            targetSocialUserId={player?.socialUserId}
            targetHandle={player?.handle}
            targetName={raw}
          />
        ) : null}
      </div>
      <p className="results-stats">
        <StatPhrase text={guess} />
        {" · "}
        <StatPhrase text={wrong} />
      </p>
    </li>
  );
}

function HistoryRow({ entry }: { entry: HistoryEntry }) {
  const { t } = useI18n();
  if (entry.kind !== "guess") {
    const attemptGrid = !entry.correct ? entry.grid : undefined;
    return (
      <li className={attemptGrid ? "solve-wrong" : undefined}>
        <RichText
          id={isComputerName(entry.targetName) ? "triedSolveTargetBot" : "triedSolve"}
          values={{
            name: shownPlayerName(t, entry.playerName),
            target: entry.targetName,
            result: entry.correct ? t("correctBang") : t("wrong"),
          }}
        />
        {attemptGrid ? <HistAttemptMini grid={attemptGrid} /> : null}
      </li>
    );
  }
  return (
    <li>
      <PlayerName name={entry.playerName} /> ·{" "}
      <span dir="ltr">
        {entry.label}: {entry.values.join(" ")}
      </span>{" "}
      <Coins gold={entry.gold} silver={entry.silver} />
    </li>
  );
}
