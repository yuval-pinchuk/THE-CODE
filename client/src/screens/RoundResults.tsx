import { useEffect, useRef, useState } from "react";
import type { HistoryEntry, PublicRoomState, RoundResultEntry } from "@shared/types";
import Coins from "../components/Coins";
import LabeledGrid from "../components/LabeledGrid";
import { ConfettiBurst } from "../components/SolveCelebration";
import {
  HIDDEN_CODE,
  rankAriaLabel,
  roundAnnounce,
  statsLine,
  winnerName,
  winnerSubtitle,
  winnerTarget,
  winnerTitle,
} from "../roundResultsCopy";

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
  const [openCodeId, setOpenCodeId] = useState<string | null>(null);
  const roundId = results?.roundId ?? null;

  useEffect(() => {
    if (!results) return;
    // A later vote updates `state` but must not collapse codes or close history.
    const name = winnerName(state);
    setAnnounce(roundAnnounce(name));
    headingRef.current?.focus();
    const mine = results.entries.find(
      (entry) => entry.playerId === playerId && entry.solveOrder != null,
    );
    setOpenCodeId(mine ? `${mine.playerId}:${mine.targetId ?? ""}` : null);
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

  const name = winnerName(state);
  const viewerWon = results.winnerId === playerId;
  const target = winnerTarget(state);
  const seatedIds = new Set(state.players.map((player) => player.id));
  const ranking = results.entries.filter(
    (entry) => seatedIds.has(entry.playerId) || entry.left,
  );
  const codeCards = results.entries.filter((entry) => {
    if (entry.left && entry.solveOrder == null) return false;
    return entry.solveOrder != null || !seatedIds.has(entry.playerId);
  });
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
    <div className="panel results-screen">
      <p className="results-visually-hidden" role="status" aria-live="polite">
        {announce}
      </p>
      <div className="results-scroll">
        <div className="banner win results-banner">
          {viewerWon && !reduced ? <ConfettiBurst burstKey={results.roundId} /> : null}
          <span className="results-trophy" aria-hidden="true">
            🏆
          </span>
          <h2 ref={headingRef} className="results-kicker" tabIndex={-1}>
            Round over
          </h2>
          <p className="results-winner-title">
            {viewerWon ? (
              winnerTitle(true, name)
            ) : (
              <>
                <span className="results-winner-label">Winner:</span>{" "}
                <span className="results-winner-name">
                  <bdi>{name}</bdi>
                </span>
              </>
            )}
          </p>
          {target.name ? (
            <p className="results-winner-sub">{winnerSubtitle(target.name, target.guesses)}</p>
          ) : null}
        </div>

        <h3 className="results-section-title">Ranking</h3>
        <ul className="player-list">
          {ranking.map((entry) => (
            <RankRow key={entry.playerId} state={state} entry={entry} viewerId={playerId} />
          ))}
        </ul>

        <h3 className="results-section-title">Revealed codes</h3>
        {codeCards.map((entry) => {
          const open = openCodeId === `${entry.playerId}:${entry.targetId ?? ""}`;
          const solver = playerName(state, entry.playerId) || entry.targetName || "";
          const targetLabel = entry.targetName ? `${entry.targetName}’s code` : "Code";
          return (
            <div key={`${entry.playerId}:${entry.targetId ?? "code"}`} className="results-code">
              <button
                type="button"
                className="results-code-toggle"
                aria-expanded={open}
                onClick={() => setOpenCodeId(open ? null : `${entry.playerId}:${entry.targetId ?? ""}`)}
              >
                <span className="results-chevron" aria-hidden="true" />
                <span className="results-code-copy">
                  <span>{targetLabel}</span>
                  <span>{entry.targetGrid ? `Solved by ${solver}` : HIDDEN_CODE}</span>
                </span>
              </button>
              {open ? (
                <div className="results-code-body">
                  {entry.targetGrid ? (
                    <div className="results-grid" dir="ltr">
                      <LabeledGrid values={entry.targetGrid} readOnly announceCells />
                    </div>
                  ) : (
                    <p className="results-hidden-code">{HIDDEN_CODE}</p>
                  )}
                </div>
              ) : null}
            </div>
          );
        })}

        <button
          ref={historyButtonRef}
          type="button"
          className="btn results-history-btn"
          onClick={() => setHistoryOpen(true)}
        >
          Guess history
        </button>
      </div>

      <div className="results-actions">
        <button
          type="button"
          className="btn btn-primary results-play"
          disabled={waiting || busy}
          onClick={playAgain}
        >
          {waiting ? "Waiting for others…" : "Play again"}
          {waiting ? <span className="results-spinner" aria-hidden="true" /> : null}
        </button>
        {playAgainError ? (
          <p className="results-alert" role="alert">
            {playAgainError}
          </p>
        ) : null}
        <div className="results-actions-row">
          <button type="button" className="btn btn-ghost" onClick={onViewBoard}>
            View board
          </button>
          <button type="button" className="btn btn-ghost" onClick={onLeave}>
            Leave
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
            aria-label="Guess history"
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
            <h2>Guess history</h2>
            {history.length === 0 ? (
              <p className="results-hidden-code">No guesses yet.</p>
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
              Close
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function RankRow({
  state,
  entry,
  viewerId,
}: {
  state: PublicRoomState;
  entry: RoundResultEntry;
  viewerId: string;
}) {
  const player = state.players.find((item) => item.id === entry.playerId);
  const name = player?.name || entry.playerName || playerName(state, entry.playerId);
  const solved = entry.solveOrder != null;
  const label = rankAriaLabel({
    place: entry.solveOrder,
    name,
    solved,
    guesses: entry.guessCount,
    wrongSolves: entry.wrongSolves,
  });
  return (
    <li
      className="results-rank"
      aria-label={entry.left ? `${label}, Left` : label}
    >
      <div className="results-rank-top">
        <span className={`results-place${solved ? "" : " unranked"}`} aria-hidden="true">
          {solved ? entry.solveOrder : "–"}
        </span>
        <span className="results-name">
          <bdi>{name}</bdi>
        </span>
        <span className="results-badges">
          {entry.playerId === viewerId ? <span className="results-badge">You</span> : null}
          {player?.isManager ? <span className="results-badge">Manager</span> : null}
          {player?.isBot ? <span className="results-badge">Computer</span> : null}
          {entry.left ? <span className="results-badge left">Left</span> : null}
          <span className={`results-badge${solved ? "" : " quiet"}`}>
            {solved ? "Solved" : "Did not solve"}
          </span>
        </span>
      </div>
      <p className="results-stats">{statsLine(entry.guessCount, entry.wrongSolves)}</p>
    </li>
  );
}

function HistoryRow({ entry }: { entry: HistoryEntry }) {
  if (entry.kind !== "guess") {
    return (
      <li>
        <bdi>{entry.playerName}</bdi> tried to solve <bdi>{entry.targetName}</bdi>’s code —{" "}
        {entry.correct ? "correct!" : "wrong"}
      </li>
    );
  }
  return (
    <li>
      <bdi>{entry.playerName}</bdi> · {entry.label}: {entry.values.join(" ")}{" "}
      <Coins gold={entry.gold} silver={entry.silver} />
    </li>
  );
}
