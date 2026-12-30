import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { Grid, LockedBoard } from "@shared/types";
import { COL_LABELS, ROW_LABELS } from "@shared/types";
import ConfirmDialog from "./ConfirmDialog";
import { safeLocalStorage } from "../safeStorage";
import { playSound } from "../audio/soundEngine";
import { useI18n } from "../i18n/I18nProvider";
import { RichText } from "../i18n/RichText";
import {
  applySolvedLines,
  applySolutionGrid,
  AUTOFILL_ANIM_MS,
  AUTOFILL_WRONG_FADE_MS,
  boardHasMarks,
  emptyNotes,
  lockDigit,
  parseNotes,
  persistSolutionAutofill,
  resetNotes,
  soleSurvivor,
  toggleDigit,
  type NoteEvent,
  type NotesState,
  type SolvedLine,
} from "../notesBoard";

export { persistSolutionAutofill };

export type { SolvedLine };

/** Continuous press duration (ms) to lock a digit as a big digit in the notes board. */
export const LONG_PRESS_LOCK_MS = 1000;
const LONG_PRESS_MOVE_PX = 10;

export type VaultHintControls = {
  /** Remaining Vault Hints in inventory (shown beside the button). */
  count: number;
  /** Disable when phase≠playing, count≤0, already used, or request in flight. */
  disabled: boolean;
  /** After a successful hint this round — button shows hintUsed. */
  used: boolean;
  onRequest: (knownCells: number[]) => Promise<{ row: number; col: number; digit: number }>;
  /** Called after a successful reveal so the parent can decrement inventory / mark used. */
  onSuccess: () => void;
  onError: (code: string) => void;
  /** Notes board reset — clear local used flag (server still enforces one hint/round). */
  onBoardReset?: () => void;
};

type Props = {
  storageKey: string;
  solvedLines?: SolvedLine[];
  /** Fired (debounced) when committed large digits change, for peer peeks. */
  onLockedChange?: (locked: LockedBoard) => void;
  /** Fired whenever the crosses change, so other parts of the game can read them. */
  onCrossedChange?: (crossed: boolean[][][]) => void;
  /** When true and the board has all 9 large digits, show Solve next to Reset. */
  canOfferSolve?: boolean;
  busy?: boolean;
  onSolveBoard?: (grid: Grid) => void;
  /** Vs Computer + signed-in only — omit entirely elsewhere. */
  vaultHint?: VaultHintControls;
  /**
   * When set (with a rising autofillNonce), fill the board from this solve grid
   * with the v74 entrance animation. Parent owns persistence / room emit.
   */
  autofillGrid?: Grid | null;
  autofillNonce?: number;
};

/** Spoken cell id: "A X", not "A-X". The hyphen form is only the visible header. */
function spokenCell(col: string, row: string): string {
  return `${col} ${row}`;
}

/** Hardware Back closes an open notes-reset confirm. App calls this. */
let closeNotesReset: (() => void) | null = null;

export function cancelOpenNotesReset(): boolean {
  if (!closeNotesReset) return false;
  closeNotesReset();
  return true;
}

function loadNotes(storageKey: string): NotesState {
  try {
    const raw = safeLocalStorage.getItem(storageKey);
    if (!raw) return emptyNotes();
    return parseNotes(JSON.parse(raw) as unknown);
  } catch {
    return emptyNotes();
  }
}

/**
 * Apply 3-gold solved lines to stored notes even when DeductionMatrix is unmounted
 * (e.g. player is on History). Idempotent via appliedSolvedIds.
 */
export function syncSolvedLinesToStorage(
  storageKey: string,
  solvedLines: SolvedLine[],
): { notes: NotesState; changed: boolean } {
  const prev = loadNotes(storageKey);
  const next = applySolvedLines(prev, solvedLines);
  const changed = next !== prev;
  if (changed) {
    try {
      safeLocalStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      /* blocked / quota — still return applied notes */
    }
  }
  return { notes: next, changed };
}

/** Saved crosses for a board, or null when nothing is saved yet (and no solved lines). */
export function readCrossed(
  storageKey: string,
  solvedLines: SolvedLine[] = [],
): boolean[][][] | null {
  try {
    const raw = safeLocalStorage.getItem(storageKey);
    if (!raw && solvedLines.length === 0) return null;
    const notes = applySolvedLines(loadNotes(storageKey), solvedLines);
    return notes.crossed;
  } catch {
    if (solvedLines.length === 0) return null;
    return applySolvedLines(emptyNotes(), solvedLines).crossed;
  }
}

/** Digits already shown large on the deduction board, for prefilling a solve. */
export function deductionSolveSeed(
  storageKey: string,
  solvedLines: SolvedLine[] = [],
): (number | null)[][] {
  const notes = applySolvedLines(loadNotes(storageKey), solvedLines);
  const grid: (number | null)[][] = [
    [null, null, null],
    [null, null, null],
    [null, null, null],
  ];
  const seen = new Set<number>();
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const digit = notes.locked[r][c] ?? soleSurvivor(notes.crossed[r][c]);
      if (digit === null || seen.has(digit)) continue;
      seen.add(digit);
      grid[r][c] = digit;
    }
  }
  return grid;
}

function completeBoardGrid(notes: NotesState): Grid | null {
  const grid: number[][] = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  const seen = new Set<number>();
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const digit = notes.locked[r][c] ?? soleSurvivor(notes.crossed[r][c]);
      if (digit === null || seen.has(digit)) return null;
      seen.add(digit);
      grid[r][c] = digit;
    }
  }
  return seen.size === 9 ? (grid as Grid) : null;
}

type AutofillKind = "keep" | "wrong" | "empty";

export default function DeductionMatrix({
  storageKey,
  solvedLines = [],
  onLockedChange,
  onCrossedChange,
  canOfferSolve = false,
  busy = false,
  onSolveBoard,
  vaultHint,
  autofillGrid = null,
  autofillNonce = 0,
}: Props) {
  const { t } = useI18n();
  const [notes, setNotes] = useState<NotesState>(() => loadNotes(storageKey));
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmHint, setConfirmHint] = useState(false);
  const [hintBusy, setHintBusy] = useState(false);
  const [hintCell, setHintCell] = useState<{ row: number; col: number } | null>(null);
  const [live, setLive] = useState("");
  const [autofillKinds, setAutofillKinds] = useState<Record<string, AutofillKind> | null>(null);
  const pendingLive = useRef<NoteEvent | null>(null);
  const notesRef = useRef(notes);
  notesRef.current = notes;
  const onLockedChangeRef = useRef(onLockedChange);
  onLockedChangeRef.current = onLockedChange;
  const onCrossedChangeRef = useRef(onCrossedChange);
  onCrossedChangeRef.current = onCrossedChange;
  const vaultHintRef = useRef(vaultHint);
  vaultHintRef.current = vaultHint;
  const lastSentLocked = useRef<string>("");
  const lastAutofillNonce = useRef(0);
  const solvedRef = useRef(solvedLines);
  solvedRef.current = solvedLines;
  const longPressTimer = useRef<number | null>(null);
  const longPressStart = useRef<{ x: number; y: number } | null>(null);
  const longPressDone = useRef(false);

  function clearLongPress() {
    if (longPressTimer.current !== null) {
      window.clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
    longPressStart.current = null;
  }

  useEffect(() => clearLongPress, []);

  useEffect(() => {
    onCrossedChangeRef.current?.(notes.crossed);
  }, [notes.crossed]);

  useEffect(() => {
    clearLongPress();
    longPressDone.current = false;
    setNotes(loadNotes(storageKey));
    setConfirmReset(false);
    setConfirmHint(false);
    setHintBusy(false);
    setHintCell(null);
    lastSentLocked.current = "";
  }, [storageKey]);

  useEffect(() => {
    safeLocalStorage.setItem(storageKey, JSON.stringify(notes));
  }, [notes, storageKey]);

  useEffect(() => {
    const locked = notes.locked.map((row) => [...row]) as LockedBoard;
    const key = JSON.stringify(locked);
    if (key === lastSentLocked.current) return;
    const timer = window.setTimeout(() => {
      lastSentLocked.current = key;
      onLockedChangeRef.current?.(locked);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [notes.locked]);

  useEffect(() => {
    if (solvedLines.length === 0) return;
    setNotes((prev) => {
      const next = applySolvedLines(prev, solvedLines);
      return next === prev ? prev : next;
    });
  }, [solvedLines]);

  useEffect(() => {
    if (!autofillGrid || !autofillNonce || autofillNonce === lastAutofillNonce.current) return;
    lastAutofillNonce.current = autofillNonce;
    const prev = notesRef.current;
    const kinds: Record<string, AutofillKind> = {};
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const key = `${r}${c}`;
        const before = prev.locked[r][c];
        const after = autofillGrid[r][c];
        if (before === after) kinds[key] = "keep";
        else if (before !== null) kinds[key] = "wrong";
        else kinds[key] = "empty";
      }
    }
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const announce = () => setLive(t("boardFilledWithSolution"));
    const applyFull = () => setNotes((cur) => applySolutionGrid(cur, autofillGrid));
    if (reduced) {
      applyFull();
      announce();
      setAutofillKinds(null);
      return;
    }
    const hasWrong = Object.values(kinds).includes("wrong");
    setAutofillKinds(kinds);
    if (!hasWrong) {
      // Empties (and any replacements) enter together at t=0.
      applyFull();
      announce();
      const clear = window.setTimeout(() => setAutofillKinds(null), AUTOFILL_ANIM_MS + 40);
      return () => window.clearTimeout(clear);
    }
    // Fill empties at t=0; keep wrong digits for the 0–40ms coral flash.
    setNotes((cur) => {
      const staged: NotesState = {
        crossed: cur.crossed.map((row) => row.map((cell) => [...cell])),
        locked: cur.locked.map((row) => [...row]),
        appliedSolvedIds: [...cur.appliedSolvedIds],
        auto: cur.auto.map((row) => row.map((cell) => [...cell])),
      };
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
          if (kinds[`${r}${c}`] === "wrong") staged.locked[r][c] = autofillGrid[r][c];
        }
      }
      const filled = applySolutionGrid(staged, autofillGrid);
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
          if (kinds[`${r}${c}`] === "wrong") filled.locked[r][c] = cur.locked[r][c];
        }
      }
      return filled;
    });
    announce();
    const replaceWrong = window.setTimeout(() => {
      applyFull();
      const enter: Record<string, AutofillKind> = {};
      for (const [key, kind] of Object.entries(kinds)) {
        enter[key] = kind === "wrong" ? "empty" : kind;
      }
      setAutofillKinds(enter);
    }, AUTOFILL_WRONG_FADE_MS);
    const clear = window.setTimeout(
      () => setAutofillKinds(null),
      AUTOFILL_ANIM_MS + AUTOFILL_WRONG_FADE_MS + 40,
    );
    return () => {
      window.clearTimeout(replaceWrong);
      window.clearTimeout(clear);
    };
  }, [autofillGrid, autofillNonce, t]);

  useEffect(() => {
    if (!pendingLive.current) return;
    const event = pendingLive.current;
    pendingLive.current = null;
    if (event.type === "cross") {
      setLive(t("crossedLive", { digit: event.digit, cell: spokenCell(event.col, event.row) }));
    } else if (event.type === "lock") {
      setLive(t("lockedLive", { digit: event.digit, cell: spokenCell(event.col, event.row) }));
    } else {
      setLive(t("lockRemoved", { cell: spokenCell(event.col, event.row) }));
    }
  }, [notes, t]);

  function onDigit(r: number, c: number, digitIndex: number) {
    playSound("tap");
    setNotes((prev) => {
      const result = toggleDigit(prev, r, c, digitIndex);
      if (result.notes === prev) return prev;
      pendingLive.current = result.event;
      return result.notes;
    });
  }

  function onLongPressLock(r: number, c: number, digitIndex: number) {
    clearLongPress();
    longPressDone.current = true;
    setNotes((prev) => {
      const result = lockDigit(prev, r, c, digitIndex);
      if (result.notes === prev) return prev;
      pendingLive.current = result.event;
      return result.notes;
    });
  }

  function startLongPress(r: number, c: number, digitIndex: number, x: number, y: number) {
    clearLongPress();
    longPressDone.current = false;
    longPressStart.current = { x, y };
    longPressTimer.current = window.setTimeout(() => {
      longPressTimer.current = null;
      longPressStart.current = null;
      onLongPressLock(r, c, digitIndex);
    }, LONG_PRESS_LOCK_MS);
  }

  function reset() {
    clearLongPress();
    longPressDone.current = false;
    setConfirmReset(false);
    setHintCell(null);
    setLive("");
    pendingLive.current = null;
    setNotes(resetNotes(solvedRef.current));
    vaultHintRef.current?.onBoardReset?.();
  }

  function knownCellsFromNotes(state: NotesState): number[] {
    const cells: number[] = [];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        if (state.locked[r][c] !== null) cells.push(r * 3 + c);
      }
    }
    return cells;
  }

  async function applyVaultHint() {
    const controls = vaultHintRef.current;
    if (!controls || hintBusy) return;
    setConfirmHint(false);
    setHintBusy(true);
    try {
      const result = await controls.onRequest(knownCellsFromNotes(notesRef.current));
      setNotes((prev) => {
        const locked = lockDigit(prev, result.row, result.col, result.digit - 1);
        if (locked.notes !== prev) pendingLive.current = locked.event;
        return locked.notes;
      });
      setHintCell({ row: result.row, col: result.col });
      playSound("guess_hit");
      controls.onSuccess();
    } catch (err) {
      const code =
        err && typeof err === "object" && "code" in err
          ? String((err as { code: unknown }).code)
          : "error";
      controls.onError(code);
    } finally {
      setHintBusy(false);
    }
  }

  useEffect(() => {
    if (!confirmReset) return;
    closeNotesReset = () => setConfirmReset(false);
    return () => {
      closeNotesReset = null;
    };
  }, [confirmReset]);

  const completeGrid = useMemo(() => completeBoardGrid(notes), [notes]);
  const hintDisabled =
    !vaultHint ||
    vaultHint.disabled ||
    vaultHint.used ||
    vaultHint.count <= 0 ||
    hintBusy ||
    busy;

  const actions = (
    <div className="deduction-actions">
      {canOfferSolve && completeGrid && onSolveBoard ? (
        <button
          type="button"
          className="btn btn-coral deduction-solve"
          disabled={busy}
          onClick={() => onSolveBoard(completeGrid)}
        >
          {t("solve")}
        </button>
      ) : null}
      <div className="deduction-actions-secondary">
        <button
          type="button"
          className="btn btn-secondary deduction-reset"
          aria-disabled={!boardHasMarks(notes)}
          onClick={() => {
            if (!boardHasMarks(notes)) return;
            setConfirmReset(true);
          }}
        >
          {t("resetNotes")}
        </button>
        {vaultHint ? (
          <button
            type="button"
            className="btn btn-secondary vault-hint-btn"
            disabled={hintDisabled}
            aria-label={`${t("hintButton")} ${vaultHint.count}`}
            onClick={() => {
              if (hintDisabled) return;
              setConfirmHint(true);
            }}
          >
            {vaultHint.used ? (
              t("hintUsed")
            ) : (
              <>
                {t("hintButton")}{" "}
                <bdi dir="ltr">{vaultHint.count}</bdi>
              </>
            )}
          </button>
        ) : null}
      </div>
    </div>
  );

  return (
    <div>
      {/*
        The board stays left-to-right in Hebrew. A B C run left to right and
        X Y Z run top to bottom, matching the code grid and the guess chips.
        Mirroring it would put column A on the right.
      */}
      <div className="deduction" dir="ltr">
        <div />
        {COL_LABELS.map((label) => (
          <div key={label} className="grid-col-label">
            {label}
          </div>
        ))}
        {ROW_LABELS.map((rowLabel, r) => (
          <Fragment key={rowLabel}>
            <div className="grid-row-label">{rowLabel}</div>
            {COL_LABELS.map((colLabel, c) => {
              const lockedDigit = notes.locked[r][c];
              const cellSpoken = spokenCell(colLabel, rowLabel);
              const isHintCell =
                hintCell !== null && hintCell.row === r && hintCell.col === c;
              if (lockedDigit !== null) {
                const af = autofillKinds?.[`${r}${c}`];
                const afClass =
                  af === "wrong" ? " autofill-wrong" : af === "empty" ? " autofill-in" : "";
                return (
                  <div
                    key={`${rowLabel}${colLabel}`}
                    data-cell={`${colLabel}-${rowLabel}`}
                    className={`deduction-cell locked${isHintCell ? " hint-cell" : ""}${afClass}`}
                  >
                    <button
                      type="button"
                      className="deduction-big-digit"
                      aria-label={t("digitLocked", { digit: lockedDigit, cell: cellSpoken })}
                      onPointerDown={() => {
                        longPressDone.current = false;
                      }}
                      onClick={() => {
                        if (longPressDone.current) {
                          longPressDone.current = false;
                          return;
                        }
                        const crossed = notes.crossed[r][c].findIndex(Boolean);
                        if (crossed >= 0) onDigit(r, c, crossed);
                      }}
                    >
                      {lockedDigit}
                    </button>
                  </div>
                );
              }
              return (
                <div
                  key={`${rowLabel}${colLabel}`}
                  data-cell={`${colLabel}-${rowLabel}`}
                  className={`deduction-cell${isHintCell ? " hint-cell" : ""}`}
                >
                  <div className="deduction-mini">
                    {Array.from({ length: 9 }, (_, i) => {
                      const digit = i + 1;
                      const crossed = notes.crossed[r][c][i];
                      return (
                        <button
                          key={digit}
                          type="button"
                          className={`deduction-mini-digit${crossed ? " out" : ""}`}
                          data-guide={`note-${rowLabel}${colLabel}-${digit}`}
                          aria-pressed={crossed}
                          aria-label={t("toggleDigit", { digit, cell: cellSpoken })}
                          onPointerDown={(e) => {
                            if (e.pointerType === "mouse" && e.button !== 0) return;
                            startLongPress(r, c, i, e.clientX, e.clientY);
                          }}
                          onPointerMove={(e) => {
                            const start = longPressStart.current;
                            if (!start) return;
                            if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > LONG_PRESS_MOVE_PX) {
                              clearLongPress();
                            }
                          }}
                          onPointerUp={clearLongPress}
                          onPointerCancel={clearLongPress}
                          onPointerLeave={clearLongPress}
                          onLostPointerCapture={clearLongPress}
                          onContextMenu={(e) => e.preventDefault()}
                          onClick={() => {
                            if (longPressDone.current) {
                              longPressDone.current = false;
                              return;
                            }
                            onDigit(r, c, i);
                          }}
                        >
                          {digit}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </Fragment>
        ))}
      </div>
      <div className="sr-only" role="status" aria-live="polite">
        {live}
      </div>
      {actions}
      {confirmReset ? (
        <ConfirmDialog
          message={t("resetNotesTitle")}
          detail={t("resetNotesBody")}
          confirmLabel={t("resetNotesConfirm")}
          destructive
          onCancel={() => setConfirmReset(false)}
          onConfirm={reset}
        />
      ) : null}
      {confirmHint ? (
        <ConfirmDialog
          message={t("hintConfirm")}
          confirmLabel={t("hintButton")}
          onCancel={() => setConfirmHint(false)}
          onConfirm={() => {
            void applyVaultHint();
          }}
        />
      ) : null}
    </div>
  );
}

/**
 * Instruction and legend on one row above the board.
 * The sample digits are not counts: the words carry the possible/crossed styles.
 * Bot opponents never show the raw name "Computer".
 */
export function NotesIntro({ name, bot = false }: { name: string | null; bot?: boolean }) {
  const { t } = useI18n();
  const botOpponent = bot || name === "Computer";
  return (
    <div className="notes-intro">
      <p className="notes-instruction">
        {botOpponent ? t("crossOutBot") : <RichText id="crossOut" values={{ name: name ?? t("yourTarget") }} />}
      </p>
    </div>
  );
}
