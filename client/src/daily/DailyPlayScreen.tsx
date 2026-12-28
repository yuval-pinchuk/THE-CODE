import { useEffect, useMemo, useRef, useState } from "react";
import type { Axis, Grid, LineValues } from "@shared/types";
import { COL_LABELS, ROW_LABELS } from "@shared/types";
import { BackPriority, useBackHandler } from "../backStack";
import { playGuessResult, playSound } from "../audio/soundEngine";
import SoundQuickToggle from "../components/SoundQuickToggle";
import ConfirmDialog from "../components/ConfirmDialog";
import Coins from "../components/Coins";
import DeductionMatrix, { type SolvedLine } from "../components/DeductionMatrix";
import DigitTray from "../components/DigitTray";
import GuessPanel from "../components/GuessPanel";
import HistAttemptMini from "../components/HistAttemptMini";
import HistoryLineFilter from "../components/HistoryLineFilter";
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
import { SocialApiError } from "./api";
import { giveUpDaily, guessDaily, startDaily } from "./api";
import { challengeNumberLabel, formatSolveTime } from "./format";
import type { DailyGuess, DailyStartResponse } from "./types";

type Props = {
  attempt: DailyStartResponse;
  onExit: () => void;
  onFinished: (next: DailyStartResponse) => void;
  onToast: (message: string) => void;
};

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

export default function DailyPlayScreen({ attempt, onExit, onFinished, onToast }: Props) {
  const { t } = useI18n();
  const [guesses, setGuesses] = useState<DailyGuess[]>(attempt.guesses ?? []);
  const [guessesCount, setGuessesCount] = useState(attempt.guessesCount);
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
  const [guessPopup, setGuessPopup] = useState<Extract<DailyGuess, { kind: "line" }> | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const receivedAt = useRef(Date.now());
  const notesKey = notesStorageKey("daily", "self", attempt.dailyDate);
  const [crossed, setCrossed] = useState<boolean[][][] | null>(null);
  const guessVisible =
    Boolean(guessPopup) && !solveOpen && !giveUpOpen && !exitOpen;
  const solveDialogRef = useDialogA11y(solveOpen, () => setSolveOpen(false));
  const guessDialogRef = useDialogA11y(guessVisible, () => setGuessPopup(null), guessPopup?.n ?? null);

  const n = challengeNumberLabel(attempt.challengeNo);
  const elapsedMs = Math.max(0, attempt.serverNow - attempt.startedAt + (now - receivedAt.current));
  const timer = formatSolveTime(elapsedMs);

  useEffect(() => {
    receivedAt.current = Date.now();
  }, [attempt.startedAt, attempt.serverNow]);

  // Reset line filter on new day / new attempt session.
  useEffect(() => {
    setLineFilter("all");
  }, [attempt.dailyDate, attempt.challengeNo, attempt.startedAt]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  useBackHandler(() => setSolveOpen(false), solveOpen, BackPriority.solve);
  useBackHandler(() => setGuessPopup(null), guessVisible, BackPriority.guessResult);
  useBackHandler(
    () => setExitOpen(true),
    !solveOpen && !giveUpOpen && !exitOpen && !guessVisible,
    BackPriority.screen,
  );

  const solvedLines = useMemo<SolvedLine[]>(
    () =>
      guesses
        .filter((g): g is Extract<DailyGuess, { kind: "line" }> => g.kind === "line" && g.gold === 3)
        .map((g) => ({
          id: `daily-${g.n}`,
          axis: g.axis,
          index: g.index,
          values: g.values,
        })),
    [guesses],
  );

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

  function placeSolve(digit: number) {
    if (!selected) return;
    setSolveGrid((prev) => {
      const next = prev.map((row) => [...row]);
      next[selected.row][selected.col] = digit;
      return next;
    });
    setSelected(nextEmptyCell(solveGrid, selected));
  }

  async function reloadFinished() {
    const next = await startDaily();
    onFinished(next);
  }

  async function submitLine(axis: Axis, index: number, values: LineValues) {
    if (busy) return;
    setBusy(true);
    try {
      const res = await guessDaily({
        dailyDate: attempt.dailyDate,
        kind: "line",
        axis,
        index,
        values,
      });
      const entry: Extract<DailyGuess, { kind: "line" }> = {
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
      // One popup only — set (replace), never append a second modal.
      setGuessPopup(entry);
      playGuessResult(entry.gold, entry.silver);
    } catch (err) {
      if (err instanceof SocialApiError && (err.code === "offline" || err.status === 0)) {
        onToast(t("dailyOfflineGuess"));
      } else if (err instanceof SocialApiError && err.status === 409) {
        onToast(t("dailyAlreadyEnded"));
        try {
          await reloadFinished();
        } catch {
          onExit();
        }
      }
    } finally {
      setBusy(false);
    }
  }

  async function submitSolve(grid: Grid) {
    if (busy) return;
    setBusy(true);
    try {
      const res = await guessDaily({
        dailyDate: attempt.dailyDate,
        kind: "solve",
        grid,
      });
      if (res.status === "solved") {
        setGuessPopup(null);
        onFinished({
          ...attempt,
          status: "solved",
          guessesCount: res.guessesCount,
          guesses: res.guesses ?? [...guesses, { n: res.n, kind: "solve", correct: true }],
          solveMs: res.solveMs,
          finishedAt: res.finishedAt,
          code: res.code,
          rewardBase: res.rewardBase,
          streak: res.streak ?? attempt.streak,
          serverNow: Date.now(),
        });
        return;
      }
      setGuesses((prev) => [...prev, { n: res.n, kind: "solve", grid, correct: false }]);
      setGuessesCount(res.guessesCount);
      setWrongSolve(true);
      playSound("guess_miss");
    } catch (err) {
      if (err instanceof SocialApiError && (err.code === "offline" || err.status === 0)) {
        onToast(t("dailyOfflineGuess"));
      } else if (err instanceof SocialApiError && err.status === 409) {
        onToast(t("dailyAlreadyEnded"));
        try {
          await reloadFinished();
        } catch {
          onExit();
        }
      }
    } finally {
      setBusy(false);
    }
  }

  async function confirmGiveUp() {
    setGiveUpOpen(false);
    setGuessPopup(null);
    setBusy(true);
    try {
      const res = await giveUpDaily(attempt.dailyDate);
      onFinished({
        ...attempt,
        status: "gave_up",
        guessesCount: res.guessesCount,
        guesses: res.guesses,
        code: res.code,
        rewardBase: 0,
        streak: res.streak,
        serverNow: Date.now(),
      });
    } catch (err) {
      if (err instanceof SocialApiError && (err.code === "offline" || err.status === 0)) {
        onToast(t("dailyOfflineGuess"));
      } else if (err instanceof SocialApiError && err.status === 409) {
        try {
          await reloadFinished();
        } catch {
          onExit();
        }
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="daily-play" aria-label={t("dailyPlayTitle", { n })}>
      <header className="daily-play-head">
        <button
          type="button"
          className="daily-back"
          aria-label={t("dailyBackHome")}
          onClick={() => setExitOpen(true)}
        >
          <span aria-hidden="true">←</span>
        </button>
        <h2 className="daily-play-title">
          <RichText id="dailyPlayTitle" values={{ n }} />
        </h2>
        <span
          className="daily-timer nl-timer"
          dir="ltr"
          aria-label={t("dailyTimerAria", { t: timer })}
        >
          {timer}
        </span>
        <SoundQuickToggle />
      </header>
      <div className="daily-play-meta">
        <span>
          <RichText id="dailyGuessesCount" values={{ n: guessesCount }} />
        </span>
        <button type="button" className="daily-giveup" onClick={() => setGiveUpOpen(true)}>
          {t("dailyGiveUp")}
        </button>
      </div>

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
        queued={null}
        onQueue={() => {}}
        onCancelQueue={() => {}}
        onGuess={(axis, index, values) => {
          void submitLine(axis, index, values);
        }}
        onOpenSolve={() => {
          setSolveGrid(emptyGrid());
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
          aria-labelledby="daily-solve-title"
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
            <h2 id="daily-solve-title">{t("solveGrid")}</h2>
            <p className="daily-solve-help">{t("placeDigits")}</p>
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
          message={t("dailyGiveUpAsk")}
          detail={t("dailyGiveUpBody")}
          confirmLabel={t("dailyGiveUpConfirm")}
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
          message={t("dailyExitAsk")}
          detail={t("dailyExitBody")}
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
