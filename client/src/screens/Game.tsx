import { useEffect, useMemo, useRef, useState } from "react";
import type {
  Axis,
  Grid,
  GuessHistoryEntry,
  LineValues,
  PublicRoomState,
} from "@shared/types";
import AssignmentCircle from "../components/AssignmentCircle";
import Coins from "../components/Coins";
import DeductionMatrix, {
  deductionSolveSeed,
  readCrossed,
  type SolvedLine,
} from "../components/DeductionMatrix";
import DigitTray from "../components/DigitTray";
import GuessPanel, { type QueuedGuess } from "../components/GuessPanel";
import HistoryCoinMarksModal from "../components/HistoryCoinMarksModal";
import LabeledGrid from "../components/LabeledGrid";
import SolveCelebration from "../components/SolveCelebration";
import {
  coinMarksStorageKey,
  loadCoinMarks,
  normalizeCoinMarks,
  notesStorageKey,
  saveCoinMarks,
  type CoinMarksMap,
} from "../notesStorage";
import { reconnectWaitLabel } from "../roundResultsCopy";
import { updateLockedBoard } from "../socket";
import { copy } from "../copy";
import { useDialogA11y } from "../useDialogA11y";

type Props = {
  state: PublicRoomState;
  playerId: string;
  busy: boolean;
  error: string | null;
  /** Local How to play: hide leave/restart and skip server board sync. */
  tour?: boolean;
  /** Tour-controlled Notes / History / My code tab. */
  tourView?: "notes" | "history" | "code";
  onGuess: (axis: Axis, index: number, values: LineValues) => Promise<boolean>;
  onSolve: (grid: Grid) => void;
  onRestart: () => void;
  onLeave: () => void;
  /** Results screen opened the board. Show Spectating and Back to results. */
  boardFromResults?: boolean;
  onBackToResults?: () => void;
  onTourEvent?: (event: string) => void;
  onCrossedChange?: (crossed: boolean[][][]) => void;
  /** Pins the deduction editor on this cell during how-to-play. */
  tourEditorCell?: { row: number; col: number } | null;
};

/** Next empty cell after `from` in reading order, wrapping around; stays put if the grid is full. */
function nextEmptyCell(
  grid: (number | null)[][],
  from: { row: number; col: number },
): { row: number; col: number } {
  const start = from.row * 3 + from.col;
  for (let i = 1; i <= 9; i++) {
    const idx = (start + i) % 9;
    const r = Math.floor(idx / 3);
    const c = idx % 3;
    if (grid[r][c] === null) return { row: r, col: c };
  }
  return from;
}

function ResultsReconnectWait({ name, deadline }: { name: string; deadline: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [deadline]);
  return (
    <div className="banner warn" role="status">
      {reconnectWaitLabel(name, deadline - now)}
    </div>
  );
}

export default function Game({
  state,
  playerId,
  busy,
  error,
  tour = false,
  tourView,
  onGuess,
  onSolve,
  onRestart,
  onLeave,
  onTourEvent,
  onCrossedChange,
  tourEditorCell = null,
  boardFromResults = false,
  onBackToResults,
}: Props) {
  const [view, setView] = useState<"notes" | "history" | "code">("notes");
  useEffect(() => {
    if (tourView) setView(tourView);
  }, [tourView]);
  const [solveOpen, setSolveOpen] = useState(false);
  const [circleOpen, setCircleOpen] = useState(false);
  // Guess results waiting to be shown; the first one is on screen.
  const [guessPopups, setGuessPopups] = useState<GuessHistoryEntry[]>([]);
  const guessPopup = guessPopups[0] ?? null;
  function dismissGuessPopup() {
    setGuessPopups((prev) => prev.slice(1));
  }
  const [wrongSolveFlash, setWrongSolveFlash] = useState(false);
  const [dismissedCelebrationKey, setDismissedCelebrationKey] = useState<string | null>(null);
  const [historyFilter, setHistoryFilter] = useState<string>("all");
  const [coinMarks, setCoinMarks] = useState<CoinMarksMap>({});
  const [markingGuess, setMarkingGuess] = useState<
    (GuessHistoryEntry & { kind: "guess" }) | null
  >(null);
  const [solveGrid, setSolveGrid] = useState<(number | null)[][]>([
    [null, null, null],
    [null, null, null],
    [null, null, null],
  ]);
  const [selected, setSelected] = useState<{ row: number; col: number } | null>({
    row: 0,
    col: 0,
  });
  const [queuedGuess, setQueuedGuess] = useState<QueuedGuess | null>(null);
  const notesKey = notesStorageKey(state.code, playerId, state.roundId ?? "none");
  // Crosses from the deduction board, kept here so the guess picker can use them.
  const [crossedBoard, setCrossedBoard] = useState<boolean[][][] | null>(() =>
    readCrossed(notesKey),
  );
  const seenHistoryId = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    setCrossedBoard(readCrossed(notesKey));
  }, [notesKey]);

  const me = state.players.find((p) => p.id === playerId);
  const hasSolved = Boolean(me?.hasSolved);
  const celebrationKey = state.celebration
    ? state.celebration.id ||
      `${state.celebration.solverId}:${state.celebration.targetId}`
    : null;
  const showCelebration = Boolean(
    celebrationKey && celebrationKey !== dismissedCelebrationKey,
  );
  const myTurn =
    state.turnPlayerId === playerId &&
    !state.paused &&
    state.phase === "playing" &&
    !hasSolved &&
    !me?.wantsRestart &&
    !showCelebration;
  const turnPlayer = state.players.find((p) => p.id === state.turnPlayerId);
  const solveDialogRef = useDialogA11y(solveOpen, () => setSolveOpen(false));
  const wrongSolveRef = useDialogA11y(wrongSolveFlash, () => setWrongSolveFlash(false));
  const guessDialogRef = useDialogA11y(Boolean(guessPopup) && !showCelebration, () => {
    dismissGuessPopup();
    onTourEvent?.("guess-result-dismissed");
  }, guessPopup?.id ?? null);

  const solvedLines = useMemo<SolvedLine[]>(
    () =>
      state.history
        .filter(
          (entry): entry is GuessHistoryEntry & { kind: "guess" } =>
            entry.kind === "guess" &&
            entry.playerId === playerId &&
            entry.gold === 3,
        )
        .map((entry) => ({
          id: entry.id,
          axis: entry.axis,
          index: entry.index,
          values: entry.values,
        })),
    [state.history, playerId],
  );

  const filteredHistory = useMemo(() => {
    const list = [...state.history].reverse();
    if (historyFilter === "all") return list;
    return list.filter((e) => e.playerId === historyFilter);
  }, [state.history, historyFilter]);

  const coinMarksKey = coinMarksStorageKey(
    state.code,
    playerId,
    state.roundId ?? "none",
  );

  useEffect(() => {
    setCoinMarks(loadCoinMarks(coinMarksKey));
  }, [coinMarksKey]);

  useEffect(() => {
    const last = state.history[state.history.length - 1];
    if (!last) {
      seenHistoryId.current = null;
      return;
    }
    if (seenHistoryId.current === undefined) {
      seenHistoryId.current = last.id;
      return;
    }
    if (last.id === seenHistoryId.current) return;

    // Collect every entry added since last time so none are skipped when
    // several arrive together (e.g. a queued guess right after another player's).
    const history = state.history;
    const seenIndex = seenHistoryId.current
      ? history.findIndex((e) => e.id === seenHistoryId.current)
      : -1;
    const fresh =
      seenHistoryId.current === null
        ? history
        : seenIndex >= 0
          ? history.slice(seenIndex + 1)
          : [last];
    seenHistoryId.current = last.id;

    const newGuesses = fresh.filter(
      (entry): entry is GuessHistoryEntry & { kind: "guess" } => entry.kind === "guess",
    );
    if (newGuesses.length > 0 && !showCelebration) {
      setGuessPopups((prev) => [...prev, ...newGuesses]);
      setSolveOpen(false);
    }
    if (
      !showCelebration &&
      fresh.some(
        (entry) =>
          entry.kind === "solve" && !entry.correct && entry.playerId === playerId,
      )
    ) {
      setSolveOpen(false);
      setWrongSolveFlash(true);
    }
  }, [state.history, showCelebration, playerId]);

  useEffect(() => {
    if (!wrongSolveFlash) return;
    if (typeof navigator.vibrate === "function") {
      navigator.vibrate([40, 40, 80]);
    }
    const t = window.setTimeout(() => setWrongSolveFlash(false), 1400);
    return () => window.clearTimeout(t);
  }, [wrongSolveFlash]);

  useEffect(() => {
    if (!myTurn) setSolveOpen(false);
  }, [myTurn]);

  // Drop any queued guess when the round changes or this player is out of the round.
  useEffect(() => {
    setQueuedGuess(null);
  }, [state.roundId]);

  useEffect(() => {
    if (hasSolved || state.phase !== "playing") setQueuedGuess(null);
  }, [hasSolved, state.phase]);

  // Play the queued guess as soon as it's this player's turn. If the server
  // rejects it, keep it queued (and show the error) instead of dropping it.
  const rejectedGuess = useRef<QueuedGuess | null>(null);
  // A new turn gives a rejected guess another chance to send.
  useEffect(() => {
    rejectedGuess.current = null;
  }, [state.turnPlayerId]);
  useEffect(() => {
    if (!myTurn || busy || !queuedGuess) return;
    if (queuedGuess === rejectedGuess.current) return;
    const sent = queuedGuess;
    setQueuedGuess(null);
    void onGuess(sent.axis, sent.index, sent.values).then((ok) => {
      if (ok) return;
      rejectedGuess.current = sent;
      setQueuedGuess(sent);
    });
  }, [myTurn, busy, queuedGuess, onGuess]);

  useEffect(() => {
    if (showCelebration) setGuessPopups([]);
  }, [showCelebration]);

  const used = useMemo(() => {
    const set = new Set<number>();
    for (const row of solveGrid) {
      for (const cell of row) {
        if (cell !== null) set.add(cell);
      }
    }
    return set;
  }, [solveGrid]);

  function placeSolve(digit: number) {
    if (!selected) return;
    const next = solveGrid.map((row) => [...row]);
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        if (next[r][c] === digit) next[r][c] = null;
      }
    }
    next[selected.row][selected.col] = digit;
    setSolveGrid(next);
    setSelected(nextEmptyCell(next, selected));
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
      {boardFromResults ? (
        <div className="results-spectate-bar">
          <p className="results-spectate-label">Spectating</p>
          <button type="button" className="btn btn-primary" onClick={onBackToResults}>
            Back to results
          </button>
        </div>
      ) : null}
      <div className="panel">
        {state.yourTargetName ? (
          <button
            type="button"
            className="target-chip"
            onClick={() => setCircleOpen(true)}
          >
            <strong>{state.yourTargetName}</strong> is your target
          </button>
        ) : null}
        <div className="legend">
          <span>
            <span className="coin gold" /> Gold = right spot
          </span>
          <span>
            <span className="coin silver" /> Silver = wrong spot
          </span>
        </div>
        <div style={{ height: "0.65rem" }} />
        {state.resultsWait ? (
          <ResultsReconnectWait name={state.resultsWait.name} deadline={state.resultsWait.deadline} />
        ) : (
          <div
            className={
              state.paused
                ? "banner warn"
                : hasSolved
                  ? "banner win"
                  : myTurn
                    ? "banner"
                    : "banner warn"
            }
            role="status"
            aria-live="polite"
          >
            {state.paused
              ? state.message
              : hasSolved
                ? (state.message ?? "You solved your target — waiting for others…")
                : myTurn
                  ? "Your turn — guess a line or try to solve"
                  : `Waiting for ${turnPlayer?.name ?? "next player"}…`}
          </div>
        )}
        {error ? (
          <>
            <div style={{ height: "0.55rem" }} />
            <div className="error">{error}</div>
          </>
        ) : null}
      </div>

      <div className="toggle" role="tablist">
        <button
          type="button"
          className={view === "notes" ? "active" : ""}
          data-guide="tab-notes"
          onClick={() => setView("notes")}
        >
          Notes
        </button>
        <button
          type="button"
          className={view === "history" ? "active" : ""}
          data-guide="tab-history"
          onClick={() => setView("history")}
        >
          History
        </button>
        <button
          type="button"
          className={view === "code" ? "active" : ""}
          onClick={() => setView("code")}
        >
          My code
        </button>
      </div>

      <div className="panel">
        {view === "code" ? (
          <>
            <h2>Your code</h2>
            {state.yourGrid ? (
              <LabeledGrid values={state.yourGrid} readOnly />
            ) : (
              <p>No code</p>
            )}
          </>
        ) : view === "history" ? (
          <>
            <div data-guide="history-panel">
            <h2>History</h2>
            {state.history.length === 0 ? (
              <p style={{ margin: 0, color: "var(--muted)", fontWeight: 700 }}>
                No guesses yet.
              </p>
            ) : (
              <>
                <div className="line-picker history-filter">
                  <button
                    type="button"
                    className={`chip ${historyFilter === "all" ? "selected" : ""}`}
                    onClick={() => setHistoryFilter("all")}
                  >
                    All
                  </button>
                  {state.players.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className={`chip ${historyFilter === p.id ? "selected" : ""}`}
                      onClick={() => setHistoryFilter(p.id)}
                    >
                      {p.id === playerId ? "You" : p.name}
                    </button>
                  ))}
                </div>
                {filteredHistory.length === 0 ? (
                  <p style={{ margin: 0, color: "var(--muted)", fontWeight: 700 }}>
                    No moves for this filter.
                  </p>
                ) : (
                  <ul className="history">
                    {filteredHistory.map((entry) => {
                      if (entry.kind !== "guess") {
                        return (
                          <li key={entry.id}>
                            <strong>{entry.playerName}</strong> tried to solve{" "}
                            {entry.targetName}’s code —{" "}
                            {entry.correct ? "correct!" : "wrong"}
                          </li>
                        );
                      }

                      const marks = normalizeCoinMarks(
                        coinMarks[entry.id],
                        entry.gold,
                        entry.silver,
                      );
                      const canMark =
                        entry.playerId === playerId &&
                        entry.gold + entry.silver > 0;

                      const body = (
                        <>
                          <strong>{entry.playerName}</strong> · {entry.label}:{" "}
                          {entry.values.join(" ")}{" "}
                          <Coins
                            gold={entry.gold}
                            silver={entry.silver}
                            goldMarks={marks.gold}
                            silverMarks={marks.silver}
                          />
                        </>
                      );

                      if (!canMark) {
                        return <li key={entry.id}>{body}</li>;
                      }

                      return (
                        <li key={entry.id}>
                          <button
                            type="button"
                            className="history-row-btn"
                            onClick={() =>
                              setMarkingGuess({ ...entry, kind: "guess" })
                            }
                          >
                            {body}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </>
            )}
            </div>
          </>
        ) : (
          <>
            <h2>Deduction board</h2>
            <p style={{ marginTop: 0, color: "var(--muted)", fontWeight: 700 }}>
              Cross out numbers that can’t fit {state.yourTargetName ?? "your target"}’s
              cells.
            </p>
            <div data-guide="deduction-board">
            <DeductionMatrix
              storageKey={notesStorageKey(
                state.code,
                playerId,
                state.roundId ?? "none",
              )}
              solvedLines={solvedLines}
              onLockedChange={(locked) => {
                if (!tour) void updateLockedBoard({ locked });
              }}
              onCrossedChange={(crossed) => {
                setCrossedBoard(crossed);
                onCrossedChange?.(crossed);
              }}
              canOfferSolve={myTurn}
              busy={busy}
              onSolveBoard={onSolve}
              editorCell={tourEditorCell}
            />
            </div>
          </>
        )}
      </div>

      {state.phase === "playing" && !hasSolved && !showCelebration ? (
        <GuessPanel
          disabled={busy}
          myTurn={myTurn}
          crossed={crossedBoard}
          queued={queuedGuess}
          onQueue={setQueuedGuess}
          onCancelQueue={() => setQueuedGuess(null)}
          onGuess={onGuess}
          onOpenSolve={() => {
            const seeded = deductionSolveSeed(
              notesStorageKey(state.code, playerId, state.roundId ?? "none"),
            );
            setSolveGrid(seeded);
            let next = { row: 0, col: 0 };
            for (let r = 0; r < 3; r++) {
              for (let c = 0; c < 3; c++) {
                if (seeded[r][c] === null) {
                  next = { row: r, col: c };
                  r = 3;
                  break;
                }
              }
            }
            setSelected(next);
            setSolveOpen(true);
          }}
        />
      ) : null}

      {tour || boardFromResults ? null : (
        <div className="restart-actions">
          <p className="restart-note">{copy.restartNote}</p>
          <button
            type="button"
            className="btn btn-ghost restart-btn"
            disabled={busy || me?.wantsRestart}
            onClick={onRestart}
          >
            {copy.restart}
          </button>
          <button type="button" className="btn btn-ghost" onClick={onLeave} disabled={busy}>
            Leave room
          </button>
        </div>
      )}

      {solveOpen ? (
        <div
          ref={solveDialogRef}
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="solve-dialog-title"
        >
          <div className="modal solve-modal">
            <button
              type="button"
              className="solve-modal-close"
              aria-label="Cancel solve"
              onClick={() => setSolveOpen(false)}
            >
              ×
            </button>
            <h2
              id="solve-dialog-title"
              style={{ fontFamily: "var(--font-display)", marginTop: 0, paddingRight: "2.5rem" }}
            >
              Solve {state.yourTargetName ?? "target"}’s code
            </h2>
            <p style={{ color: "var(--muted)", fontWeight: 700 }}>
              Fill the full 3×3. A wrong solve ends your turn.
            </p>
            <LabeledGrid
              values={solveGrid}
              selected={selected}
              onCellClick={(r, c) => {
                setSelected({ row: r, col: c });
                setSolveGrid((prev) => {
                  const next = prev.map((row) => [...row]);
                  next[r][c] = null;
                  return next;
                });
              }}
            />
            <DigitTray used={used} onPick={placeSolve} />
            <div className="btn-row" style={{ marginTop: "0.9rem" }}>
              <button
                type="button"
                className="btn btn-coral"
                disabled={used.size !== 9 || busy}
                onClick={() => {
                  onSolve(solveGrid as Grid);
                  setSolveOpen(false);
                }}
              >
                Submit solve
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {wrongSolveFlash ? (
        <div
          ref={wrongSolveRef}
          className="modal-backdrop wrong-solve-backdrop"
          role="status"
          aria-live="assertive"
          aria-label="Wrong solve"
          onClick={() => setWrongSolveFlash(false)}
        >
          <div className="wrong-solve-burst">
            <svg
              className="wrong-solve-x"
              viewBox="0 0 100 100"
              aria-hidden="true"
            >
              <path className="wrong-solve-arm wrong-solve-arm-a" d="M22 22 L78 78" />
              <path className="wrong-solve-arm wrong-solve-arm-b" d="M78 22 L22 78" />
            </svg>
            <p className="wrong-solve-label">Wrong</p>
          </div>
        </div>
      ) : null}

      {markingGuess ? (
        <HistoryCoinMarksModal
          entry={markingGuess}
          marks={normalizeCoinMarks(
            coinMarks[markingGuess.id],
            markingGuess.gold,
            markingGuess.silver,
          )}
          onChange={(next) => {
            setCoinMarks((prev) => {
              const updated = { ...prev, [markingGuess.id]: next };
              saveCoinMarks(coinMarksKey, updated);
              return updated;
            });
          }}
          onClose={() => setMarkingGuess(null)}
        />
      ) : null}

      {guessPopup && !showCelebration ? (
        <div
          key={guessPopup.id}
          ref={guessDialogRef}
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="guess-result-title"
          onClick={() => {
            dismissGuessPopup();
            onTourEvent?.("guess-result-dismissed");
          }}
        >
          <div
            className="modal guess-result-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="guess-result-kicker">
              {guessPopup.playerId === playerId ? "Your guess" : `${guessPopup.playerName} guessed`}
            </p>
            <h2 id="guess-result-title" className="guess-result-title">
              Line {guessPopup.label}
            </h2>
            <div className="guess-result-digits" aria-label={`Guess ${guessPopup.values.join(" ")}`}>
              {guessPopup.values.map((v, i) => (
                <span key={i} className="guess-result-digit">
                  {v}
                </span>
              ))}
            </div>
            <div className="guess-result-coins">
              <Coins
                gold={guessPopup.gold}
                silver={guessPopup.silver}
                goldMarks={
                  guessPopup.playerId === playerId
                    ? normalizeCoinMarks(
                        coinMarks[guessPopup.id],
                        guessPopup.gold,
                        guessPopup.silver,
                      ).gold
                    : undefined
                }
                silverMarks={
                  guessPopup.playerId === playerId
                    ? normalizeCoinMarks(
                        coinMarks[guessPopup.id],
                        guessPopup.gold,
                        guessPopup.silver,
                      ).silver
                    : undefined
                }
              />
            </div>
            <p className="guess-result-summary">
              {guessPopup.gold} gold · {guessPopup.silver} silver
              {guessPopup.gold === 0 && guessPopup.silver === 0 ? " · miss" : ""}
            </p>
            <button
              type="button"
              className="btn btn-primary"
              data-guide="guess-continue"
              onClick={() => {
                dismissGuessPopup();
                onTourEvent?.("guess-result-dismissed");
              }}
            >
              Continue
            </button>
          </div>
        </div>
      ) : null}

      {circleOpen ? (
        <AssignmentCircle
          players={[
            ...state.players,
            ...(state.ghostTargets ?? []).map((ghost) => ({
              id: ghost.id,
              name: ghost.name,
              connected: false,
              hasCode: true,
              hasSolved: false,
              wantsRestart: false,
              isManager: false,
              isBot: false,
            })),
          ]}
          assignments={state.assignments}
          viewerId={playerId}
          yourTargetId={state.yourTargetId}
          playerLockedBoards={state.playerLockedBoards ?? {}}
          onClose={() => setCircleOpen(false)}
        />
      ) : null}

      {showCelebration && state.celebration && celebrationKey && !state.results ? (
        <SolveCelebration
          celebration={state.celebration}
          viewerId={playerId}
          busy={busy}
          canContinue={state.players.some(
            (p) => !p.hasSolved && !p.wantsRestart,
          )}
          onContinue={() => setDismissedCelebrationKey(celebrationKey)}
          onRestart={() => {
            setDismissedCelebrationKey(celebrationKey);
            onRestart();
          }}
          onLeave={onLeave}
        />
      ) : null}
    </div>
  );
}
