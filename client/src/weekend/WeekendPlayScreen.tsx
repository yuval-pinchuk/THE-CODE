import { useEffect, useMemo, useRef, useState } from "react";
import type { Axis, Grid, LineValues, LockedBoard } from "@shared/types";
import { COL_LABELS, ROW_LABELS } from "@shared/types";
import { BackPriority, useBackHandler } from "../backStack";
import ConfirmDialog from "../components/ConfirmDialog";
import Coins from "../components/Coins";
import DeductionMatrix, { type SolvedLine } from "../components/DeductionMatrix";
import { persistSolutionAutofill } from "../notesBoard";
import DigitTray from "../components/DigitTray";
import GuessPanel from "../components/GuessPanel";
import HistAttemptMini from "../components/HistAttemptMini";
import HistoryLineFilter from "../components/HistoryLineFilter";
import SoundQuickToggle from "../components/SoundQuickToggle";
import {
  countLineGuesses,
  filterHistoryByLine,
  type LineKey,
} from "@shared/historyLineFilter";
import LabeledGrid from "../components/LabeledGrid";
import { notesStorageKey } from "../notesStorage";
import { useI18n } from "../i18n/I18nProvider";
import { RichText } from "../i18n/RichText";
import { useDialogA11y } from "../useDialogA11y";
import { formatSolveTime } from "../daily/format";
import { playGuessResult, playSound } from "../audio/soundEngine";
import { SocialApiError, giveUpWeekend, guessWeekend } from "./api";
import {
  WEEKEND_LINE_GUESS_MAX,
  WEEKEND_REVEALED_ROW_INDEX,
  type WeekendFinishedAttempt,
  type WeekendGuess,
  type WeekendStartResponse,
} from "./types";
import { weekendTwistKey } from "./share";

type Props = {
  session: WeekendStartResponse;
  onExit: () => void;
  onFinished: (finished: WeekendFinishedAttempt) => void;
  /** Server says the attempt already ended (409 / timeout): reload it from status. */
  onReloadFinished: () => Promise<void>;
  onToast: (message: string) => void;
};

type LineGuess = Extract<WeekendGuess, { kind: "line" }>;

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

function emptyGrid(): (number | null)[][] {
  return [
    [null, null, null],
    [null, null, null],
    [null, null, null],
  ];
}

function lineLabel(axis: Axis, index: number): string {
  return axis === "row" ? ROW_LABELS[index] ?? "?" : COL_LABELS[index] ?? "?";
}

function isLineGuess(g: WeekendGuess): g is LineGuess {
  return g.kind === "line";
}

export default function WeekendPlayScreen({
  session,
  onExit,
  onFinished,
  onReloadFinished,
  onToast,
}: Props) {
  const { t } = useI18n();
  const { twist, weekendId, attempt } = session;
  const isPreRevealed = twist === "pre_revealed_4max";
  const isNoRepeat = twist === "no_repeat_line";
  const isBlitz = twist === "blitz_120";
  const revealedRow = isPreRevealed ? session.revealedRowX ?? null : null;

  const [guesses, setGuesses] = useState<WeekendGuess[]>(attempt.guesses ?? []);
  const [guessesCount, setGuessesCount] = useState(attempt.guessesCount);
  const [serverLinesLocked, setServerLinesLocked] = useState(false);
  const [serverUsedLines, setServerUsedLines] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<"notes" | "history">("notes");
  const [lineFilter, setLineFilter] = useState<LineKey>("all");
  const [wrongSolve, setWrongSolve] = useState(false);
  const [solveOpen, setSolveOpen] = useState(false);
  const [solveGrid, setSolveGrid] = useState<(number | null)[][]>(emptyGrid);
  const [selected, setSelected] = useState<{ row: number; col: number } | null>({ row: 0, col: 0 });
  const [giveUpOpen, setGiveUpOpen] = useState(false);
  const [exitOpen, setExitOpen] = useState(false);
  /** Single guess-result popup — replace, never queue, so no duplicate modals. */
  const [guessPopup, setGuessPopup] = useState<LineGuess | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const receivedAt = useRef(Date.now());
  const timeUpSent = useRef(false);
  const notesKey = notesStorageKey("weekend", "self", weekendId);
  const [crossed, setCrossed] = useState<boolean[][][] | null>(null);
  const [lockedBoard, setLockedBoard] = useState<LockedBoard | null>(null);
  const guessVisible =
    Boolean(guessPopup) && !solveOpen && !giveUpOpen && !exitOpen;
  const solveDialogRef = useDialogA11y(solveOpen, () => setSolveOpen(false));
  const guessDialogRef = useDialogA11y(guessVisible, () => setGuessPopup(null), guessPopup?.n ?? null);

  const serverClock = session.serverNow + (now - receivedAt.current);
  const elapsedMs = Math.max(0, serverClock - attempt.startedAt);
  const blitzRemainingMs =
    isBlitz && attempt.deadlineAt != null ? Math.max(0, attempt.deadlineAt - serverClock) : null;
  const timer = formatSolveTime(blitzRemainingMs ?? elapsedMs);
  const blitzUrgent = blitzRemainingMs != null && blitzRemainingMs <= 15_000;

  useEffect(() => {
    receivedAt.current = Date.now();
    timeUpSent.current = false;
  }, [attempt.startedAt, session.serverNow]);

  useEffect(() => {
    setLineFilter("all");
  }, [weekendId, attempt.startedAt]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (blitzRemainingMs == null || blitzRemainingMs > 0 || timeUpSent.current) return;
    timeUpSent.current = true;
    setSolveOpen(false);
    setGuessPopup(null);
    setGiveUpOpen(false);
    setExitOpen(false);
    void onReloadFinished();
  }, [blitzRemainingMs, onReloadFinished]);

  useBackHandler(() => setSolveOpen(false), solveOpen, BackPriority.solve);
  useBackHandler(() => setGuessPopup(null), guessVisible, BackPriority.guessResult);
  useBackHandler(
    () => setExitOpen(true),
    !solveOpen && !giveUpOpen && !exitOpen && !guessVisible,
    BackPriority.screen,
  );

  const lineGuesses = useMemo(() => guesses.filter(isLineGuess), [guesses]);
  const lineGuessCount = lineGuesses.length;
  const linesLeft = isPreRevealed ? Math.max(0, WEEKEND_LINE_GUESS_MAX - lineGuessCount) : null;
  const linesLocked =
    serverLinesLocked ||
    (isPreRevealed && lineGuessCount >= WEEKEND_LINE_GUESS_MAX) ||
    (isNoRepeat && lineGuessCount >= 6);

  const usedLineLabels = useMemo(() => {
    const set = new Set<string>(serverUsedLines);
    if (!isNoRepeat) return set;
    for (const g of lineGuesses) set.add(lineLabel(g.axis, g.index));
    return set;
  }, [isNoRepeat, lineGuesses, serverUsedLines]);

  const solvedLines = useMemo<SolvedLine[]>(() => {
    const lines: SolvedLine[] = lineGuesses
      .filter((g) => g.gold === 3)
      .map((g) => ({
        id: `weekend-${g.n}`,
        axis: g.axis,
        index: g.index,
        values: g.values,
      }));
    if (revealedRow) {
      lines.unshift({
        id: "weekend-revealed-x",
        axis: "row",
        index: WEEKEND_REVEALED_ROW_INDEX,
        values: revealedRow,
      });
    }
    return lines;
  }, [lineGuesses, revealedRow]);

  const historyNewestFirst = useMemo(() => [...guesses].reverse(), [guesses]);
  const lineCounts = useMemo(() => countLineGuesses(historyNewestFirst), [historyNewestFirst]);
  const filteredGuesses = useMemo(
    () => filterHistoryByLine(historyNewestFirst, lineFilter),
    [historyNewestFirst, lineFilter],
  );

  const used = useMemo(() => {
    const set = new Set<number>();
    for (const row of solveGrid) for (const cell of row) if (cell != null) set.add(cell);
    return set;
  }, [solveGrid]);

  function freshSolveGrid(): (number | null)[][] {
    const grid = emptyGrid();
    if (revealedRow) grid[WEEKEND_REVEALED_ROW_INDEX] = [...revealedRow];
    return grid;
  }

  function placeSolve(digit: number) {
    if (!selected) return;
    setSolveGrid((prev) => {
      const next = prev.map((row) => [...row]);
      next[selected.row][selected.col] = digit;
      return next;
    });
    setSelected(nextEmptyCell(solveGrid, selected));
  }

  async function handleError(err: unknown, line?: { axis: Axis; index: number }) {
    if (!(err instanceof SocialApiError)) return;
    if (err.code === "offline" || err.status === 0) {
      onToast(t("dailyOfflineGuess"));
      return;
    }
    if (err.status === 409 && err.code === "LINE_ALREADY_GUESSED") {
      onToast(t("weekendLineUsed"));
      if (line) {
        const label = lineLabel(line.axis, line.index);
        setServerUsedLines((prev) => (prev.includes(label) ? prev : [...prev, label]));
      }
      return;
    }
    if (err.status === 409 && err.code === "LINE_GUESSES_LOCKED") {
      setServerLinesLocked(true);
      onToast(t("weekendFinalSolve"));
      return;
    }
    if (err.status === 409) {
      onToast(t("weekendAlreadyEnded"));
      await onReloadFinished();
    }
  }

  async function submitLine(axis: Axis, index: number, values: LineValues) {
    if (busy) return;
    if (isNoRepeat && usedLineLabels.has(lineLabel(axis, index))) {
      onToast(t("weekendLineUsed"));
      return;
    }
    setBusy(true);
    try {
      const res = await guessWeekend({ weekendId, kind: "line", axis, index, values });
      if (res.status !== "in_progress") {
        finish(res.status, res);
        return;
      }
      const entry: LineGuess = {
        n: res.n,
        kind: "line",
        axis,
        index,
        values,
        gold: res.gold ?? 0,
        silver: res.silver ?? 0,
      };
      setGuesses((prev) => [...prev, entry]);
      setGuessesCount(res.guessesCount);
      if (res.lineGuessesLocked) setServerLinesLocked(true);
      playGuessResult(entry.gold, entry.silver);
      // One popup only — set (replace), never append a second modal.
      setGuessPopup(entry);
    } catch (err) {
      await handleError(err, { axis, index });
    } finally {
      setBusy(false);
    }
  }

  function finish(
    status: "solved" | "failed",
    res: { guessesCount: number; solveMs?: number; code: Grid; rewardBase: number; guesses: WeekendGuess[] },
  ) {
    setGuessPopup(null);
    onFinished({
      weekendId,
      twist,
      status,
      guesses: res.guesses,
      guessesCount: res.guessesCount,
      solveMs: status === "solved" ? res.solveMs ?? elapsedMs : null,
      code: res.code,
      rewardBase: status === "solved" ? res.rewardBase : 0,
      endsAt: session.endsAt,
      serverNow: serverClock,
    });
  }

  async function submitSolve(grid: Grid) {
    if (busy) return;
    setBusy(true);
    try {
      const res = await guessWeekend({ weekendId, kind: "solve", grid });
      if (res.status !== "in_progress") {
        if (res.status === "solved") persistSolutionAutofill(notesKey, grid);
        finish(res.status, res);
        return;
      }
      setGuesses((prev) => [...prev, { n: res.n, kind: "solve", grid, correct: false }]);
      setGuessesCount(res.guessesCount);
      if (res.lineGuessesLocked) setServerLinesLocked(true);
      playSound("guess_miss");
      setWrongSolve(true);
    } catch (err) {
      await handleError(err);
    } finally {
      setBusy(false);
    }
  }

  async function confirmGiveUp() {
    setGiveUpOpen(false);
    setGuessPopup(null);
    setBusy(true);
    try {
      const res = await giveUpWeekend(weekendId);
      onFinished({
        weekendId,
        twist,
        status: "gave_up",
        guesses: res.guesses,
        guessesCount: res.guessesCount,
        solveMs: null,
        code: res.code,
        rewardBase: 0,
        endsAt: session.endsAt,
        serverNow: serverClock,
      });
    } catch (err) {
      if (err instanceof SocialApiError && (err.code === "offline" || err.status === 0)) {
        onToast(t("dailyOfflineGuess"));
      } else if (err instanceof SocialApiError && err.status === 409) {
        await onReloadFinished();
      }
    } finally {
      setBusy(false);
    }
  }

  const timerAria = isBlitz
    ? t("weekendTimeLeftAria", { time: timer })
    : t("dailyTimerAria", { t: timer });

  return (
    <section className="daily-play weekend-play" aria-label={t("weekendTitle")} data-weekend-twist={twist}>
      <header className="daily-play-head">
        <button
          type="button"
          className="daily-back"
          aria-label={t("weekendBackHome")}
          onClick={() => setExitOpen(true)}
        >
          <span aria-hidden="true">←</span>
        </button>
        <h2 className="daily-play-title">{t("weekendTitle")}</h2>
        <SoundQuickToggle />
        <span
          className={`daily-timer nl-timer${isBlitz ? " weekend-blitz-timer" : ""}${blitzUrgent ? " is-urgent" : ""}`}
          dir="ltr"
          role="timer"
          aria-label={timerAria}
        >
          {timer}
        </span>
      </header>
      <span className="weekend-twist-pill">{t(weekendTwistKey(twist))}</span>
      <div className="daily-play-meta">
        <span>
          <RichText id="dailyGuessesCount" values={{ n: guessesCount }} />
        </span>
        <button type="button" className="daily-giveup" onClick={() => setGiveUpOpen(true)}>
          {t("weekendGiveUp")}
        </button>
      </div>

      {revealedRow ? (
        <div className="weekend-revealed" aria-label={t("weekendRevealedRow")}>
          <span className="weekend-revealed-label">{t("weekendRevealedRow")}</span>
          <span className="guess-result-digits weekend-revealed-digits" dir="ltr">
            {revealedRow.map((v, i) => (
              <span key={i} className="guess-result-digit">
                {v}
              </span>
            ))}
          </span>
        </div>
      ) : null}

      {linesLeft != null ? (
        <p className="weekend-lines-left" role="status">
          {linesLocked ? (
            t("weekendFinalSolve")
          ) : (
            <RichText id="weekendGuessesLeft" values={{ n: linesLeft }} />
          )}
        </p>
      ) : null}

      {wrongSolve ? (
        <p className="daily-wrong" role="status">
          {t("dailyWrongSolve")}
        </p>
      ) : null}

      <div className="toggle" role="tablist">
        <button
          type="button"
          className={view === "notes" ? "active" : ""}
          onClick={() => setView("notes")}
        >
          {t("notes")}
        </button>
        <button
          type="button"
          className={view === "history" ? "active" : ""}
          onClick={() => setView("history")}
        >
          {t("history")}
        </button>
      </div>

      <div className="panel">
        {view === "notes" ? (
          <>
            <h2>{t("deductionBoard")}</h2>
            <DeductionMatrix
              storageKey={notesKey}
              solvedLines={solvedLines}
              onCrossedChange={setCrossed}
              onLockedChange={setLockedBoard}
              canOfferSolve
              busy={busy}
              onSolveBoard={(grid) => {
                void submitSolve(grid);
              }}
            />
          </>
        ) : (
          <>
            <h2>{t("history")}</h2>
            {guesses.length === 0 ? (
              <p className="daily-empty">{t("noGuesses")}</p>
            ) : (
              <>
                <HistoryLineFilter
                  value={lineFilter}
                  counts={lineCounts}
                  onChange={setLineFilter}
                />
                {filteredGuesses.length > 0 ? (
                  <ul className="history" aria-label={t("history")}>
                    {filteredGuesses.map((entry) =>
                      entry.kind === "line" ? (
                        <li key={entry.n}>
                          <span dir="ltr">
                            {lineLabel(entry.axis, entry.index)}: {entry.values.join(" ")}
                          </span>{" "}
                          <Coins gold={entry.gold} silver={entry.silver} />
                        </li>
                      ) : (
                        <li
                          key={entry.n}
                          className={!entry.correct && entry.grid ? "solve-wrong" : undefined}
                        >
                          {entry.correct ? t("correctBang") : t("dailyWrongSolve")}
                          {!entry.correct && entry.grid ? (
                            <HistAttemptMini grid={entry.grid} />
                          ) : null}
                        </li>
                      ),
                    )}
                  </ul>
                ) : null}
              </>
            )}
          </>
        )}
      </div>

      <GuessPanel
        disabled={busy}
        myTurn
        crossed={crossed}
        locked={lockedBoard}
        queued={null}
        onQueue={() => {}}
        onCancelQueue={() => {}}
        disabledLines={usedLineLabels}
        linesLocked={linesLocked}
        onGuess={(axis, index, values) => {
          void submitLine(axis, index, values);
        }}
        onOpenSolve={() => {
          setSolveGrid(freshSolveGrid());
          setSelected({ row: 0, col: 0 });
          setSolveOpen(true);
        }}
      />

      {guessVisible && guessPopup ? (
        <div
          key={guessPopup.n}
          ref={guessDialogRef}
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="guess-result-title"
          onClick={() => setGuessPopup(null)}
        >
          <div className="modal guess-result-modal" onClick={(e) => e.stopPropagation()}>
            <p className="guess-result-kicker">{t("yourGuess")}</p>
            <h2
              id="guess-result-title"
              className="guess-result-title"
              tabIndex={-1}
              data-dialog-initial-focus=""
            >
              <span dir="ltr">
                {t("lineLabel", { label: lineLabel(guessPopup.axis, guessPopup.index) })}
              </span>
            </h2>
            <div
              className="guess-result-digits"
              dir="ltr"
              aria-label={t("guessDigits", { digits: guessPopup.values.join(" ") })}
            >
              {guessPopup.values.map((v, i) => (
                <span key={i} className="guess-result-digit">
                  {v}
                </span>
              ))}
            </div>
            <div className="guess-result-coins">
              <Coins decorative gold={guessPopup.gold} silver={guessPopup.silver} />
            </div>
            <p className="guess-result-summary">
              {guessPopup.gold <= 0 && guessPopup.silver <= 0 ? (
                t("miss")
              ) : (
                <>
                  {guessPopup.gold > 0 ? (
                    <RichText id="goldCount" values={{ gold: guessPopup.gold }} />
                  ) : null}
                  {guessPopup.gold > 0 && guessPopup.silver > 0 ? " · " : null}
                  {guessPopup.silver > 0 ? (
                    <RichText id="silverCount" values={{ silver: guessPopup.silver }} />
                  ) : null}
                </>
              )}
            </p>
            <button type="button" className="btn btn-primary" onClick={() => setGuessPopup(null)}>
              {t("continue")}
            </button>
          </div>
        </div>
      ) : null}

      {solveOpen ? (
        <div
          ref={solveDialogRef}
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="weekend-solve-title"
        >
          <div className="modal solve-modal">
            <button
              type="button"
              className="solve-modal-close"
              aria-label={t("cancelSolve")}
              onClick={() => setSolveOpen(false)}
            >
              ×
            </button>
            <h2 id="weekend-solve-title">{t("solveGrid")}</h2>
            <p className="daily-solve-help">
              {linesLocked && isPreRevealed ? t("weekendFinalSolve") : t("placeDigits")}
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
                  setSolveOpen(false);
                  void submitSolve(solveGrid as Grid);
                }}
              >
                {t("submitSolve")}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {giveUpOpen ? (
        <ConfirmDialog
          message={t("weekendGiveUpAsk")}
          detail={t("weekendGiveUpBody")}
          confirmLabel={t("weekendGiveUp")}
          cancelLabel={t("dailyGiveUpCancel")}
          destructive
          onCancel={() => setGiveUpOpen(false)}
          onConfirm={() => {
            void confirmGiveUp();
          }}
        />
      ) : null}

      {exitOpen ? (
        <ConfirmDialog
          message={t("weekendExitAsk")}
          detail={t("weekendExitBody")}
          confirmLabel={t("dailyExitConfirm")}
          cancelLabel={t("dailyExitCancel")}
          onCancel={() => setExitOpen(false)}
          onConfirm={() => {
            setExitOpen(false);
            onExit();
          }}
        />
      ) : null}
    </section>
  );
}
