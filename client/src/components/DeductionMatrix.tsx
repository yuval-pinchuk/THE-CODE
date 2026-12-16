import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { Axis, Grid, LineValues, LockedBoard } from "@shared/types";
import { COL_LABELS, ROW_LABELS } from "@shared/types";
import ConfirmDialog from "./ConfirmDialog";
import { safeLocalStorage } from "../safeStorage";
import { useI18n, type Translate } from "../i18n/I18nProvider";
import { RichText } from "../i18n/RichText";

export type SolvedLine = {
  id: string;
  axis: Axis;
  index: number;
  values: LineValues;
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
  /** Pins the large digit editor on this cell (how-to-play highlight). */
  editorCell?: { row: number; col: number } | null;
};

type NotesState = {
  crossed: boolean[][][];
  locked: (number | null)[][];
  appliedSolvedIds: string[];
  /** Crosses added automatically because another cell holds that digit big (not manual taps). */
  auto: boolean[][][];
};

const SOLE_SURVIVOR_MS = 2000;
const LONG_PRESS_MS = 1000;

/** One-time "long press = lock" hint. Cleared through safeLocalStorage. */
export const HOLD_LOCK_HINT_KEY = "ninelock_hold_lock_hint_dismissed";

function defaultCrossed(): boolean[][][] {
  return Array.from({ length: 3 }, () =>
    Array.from({ length: 3 }, () => Array.from({ length: 9 }, () => false)),
  );
}

function defaultLocked(): (number | null)[][] {
  return Array.from({ length: 3 }, () =>
    Array.from({ length: 3 }, () => null as number | null),
  );
}

/** Spoken cell id: "A X", not "A-X". The hyphen form is only the visible header. */
function spokenCell(col: string, row: string): string {
  return `${col} ${row}`;
}

function digitLists(crossed: boolean[]): { possible: string[]; eliminated: string[] } {
  const possible: string[] = [];
  const eliminated: string[] = [];
  for (let i = 0; i < 9; i++) {
    (crossed[i] ? eliminated : possible).push(String(i + 1));
  }
  return { possible, eliminated };
}

/** English accessible name for a mini-grid cell. Hebrew goes through t(). */
export function deductionCellLabel(col: string, row: string, crossed: boolean[]): string {
  const cell = spokenCell(col, row);
  const { possible, eliminated } = digitLists(crossed);
  if (possible.length === 9) return `Cell ${cell}: all digits possible. Tap to edit.`;
  return `Cell ${cell}: possible ${possible.join(", ")}; crossed out ${eliminated.join(", ")}. Tap to edit.`;
}

function notesAria(t: Translate, col: string, row: string, crossed: boolean[]): string {
  const cell = spokenCell(col, row);
  const { possible, eliminated } = digitLists(crossed);
  if (possible.length === 9) return t("cellNotesAll", { cell });
  return t("cellNotesSome", {
    cell,
    possible: possible.join(", "),
    crossed: eliminated.join(", "),
  });
}

function boardHasMarks(notes: NotesState): boolean {
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      if (notes.locked[r][c] !== null) return true;
      if (notes.crossed[r][c].some(Boolean)) return true;
    }
  }
  return false;
}

/** Hardware Back closes an open notes-reset confirm. App calls this. */
let closeNotesReset: (() => void) | null = null;

export function cancelOpenNotesReset(): boolean {
  if (!closeNotesReset) return false;
  closeNotesReset();
  return true;
}

function soleSurvivor(cell: boolean[]): number | null {
  const open: number[] = [];
  for (let i = 0; i < 9; i++) {
    if (!cell[i]) open.push(i + 1);
  }
  return open.length === 1 ? open[0] : null;
}

/** Digits already shown large on the deduction board, for prefilling a solve. */
export function deductionSolveSeed(storageKey: string): (number | null)[][] {
  const notes = loadNotes(storageKey);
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

/** Full 3×3 of large digits (locked or sole survivor), or null if incomplete/invalid. */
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

function emptyNotes(): NotesState {
  return {
    crossed: defaultCrossed(),
    locked: defaultLocked(),
    appliedSolvedIds: [],
    auto: defaultCrossed(),
  };
}

/** Saved crosses for a board, or null when nothing is saved yet. */
export function readCrossed(storageKey: string): boolean[][][] | null {
  try {
    const raw = safeLocalStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) return parsed as boolean[][][];
    return (parsed as Partial<NotesState>).crossed ?? null;
  } catch {
    return null;
  }
}

function loadNotes(storageKey: string): NotesState {
  let notes: NotesState;
  try {
    const raw = safeLocalStorage.getItem(storageKey);
    if (!raw) {
      notes = emptyNotes();
    } else {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        notes = {
          ...emptyNotes(),
          crossed: parsed as boolean[][][],
        };
      } else {
        const obj = parsed as Partial<NotesState>;
        notes = {
          crossed: obj.crossed ?? defaultCrossed(),
          locked: obj.locked ?? defaultLocked(),
          appliedSolvedIds: obj.appliedSolvedIds ?? [],
          auto: obj.auto ?? defaultCrossed(),
        };
      }
    }
  } catch {
    notes = emptyNotes();
  }
  cascadeBigDigits(notes);
  return notes;
}

function cloneNotes(prev: NotesState): NotesState {
  return {
    crossed: prev.crossed.map((row) => row.map((cell) => [...cell])),
    locked: prev.locked.map((row) => [...row]),
    appliedSolvedIds: [...prev.appliedSolvedIds],
    auto: prev.auto.map((row) => row.map((cell) => [...cell])),
  };
}

/** Digits currently shown large (locked or sole survivor) anywhere on the board. */
function bigDigitSet(notes: NotesState): Set<number> {
  const set = new Set<number>();
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const digit = notes.locked[r][c] ?? soleSurvivor(notes.crossed[r][c]);
      if (digit !== null) set.add(digit);
    }
  }
  return set;
}

/**
 * Digits that were big before and no longer are: undo only the crosses we added
 * automatically for them. Repeats because freeing a digit can un-big other cells.
 */
function releaseFreedDigits(next: NotesState, before: Set<number>) {
  let prevSet = before;
  for (let pass = 0; pass < 9; pass++) {
    const cur = bigDigitSet(next);
    const freed = [...prevSet].filter((d) => !cur.has(d));
    if (freed.length === 0) break;
    for (const d of freed) {
      const idx = d - 1;
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
          if (next.auto[r][c][idx]) {
            next.crossed[r][c][idx] = false;
            next.auto[r][c][idx] = false;
          }
        }
      }
    }
    reconcileLocks(next);
    prevSet = cur;
  }
}

function reconcileLocks(next: NotesState) {
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const survivor = soleSurvivor(next.crossed[r][c]);
      if (survivor === null) {
        next.locked[r][c] = null;
      } else if (next.locked[r][c] !== null && next.locked[r][c] !== survivor) {
        next.locked[r][c] = null;
      }
    }
  }
}

/** When a cell shows a single digit big, keep that digit exclusive board-wide. */
function promoteBigDigit(next: NotesState, r: number, c: number, digit: number) {
  for (let d = 0; d < 9; d++) {
    next.crossed[r][c][d] = d + 1 !== digit;
    if (d + 1 === digit) next.auto[r][c][d] = false;
  }

  const idx = digit - 1;
  for (let rr = 0; rr < 3; rr++) {
    for (let cc = 0; cc < 3; cc++) {
      if (rr === r && cc === c) continue;
      if (next.locked[rr][cc] === digit) continue;
      if (!next.crossed[rr][cc][idx]) {
        next.crossed[rr][cc][idx] = true;
        next.auto[rr][cc][idx] = true;
      }
    }
  }
  reconcileLocks(next);
}

function cascadeBigDigits(next: NotesState) {
  for (let pass = 0; pass < 9; pass++) {
    let changed = false;
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const digit = next.locked[r][c] ?? soleSurvivor(next.crossed[r][c]);
        if (digit === null) continue;

        let localChange = false;
        for (let d = 0; d < 9; d++) {
          const shouldCross = d + 1 !== digit;
          if (next.crossed[r][c][d] !== shouldCross) {
            next.crossed[r][c][d] = shouldCross;
            if (!shouldCross) next.auto[r][c][d] = false;
            localChange = true;
          }
        }

        const idx = digit - 1;
        for (let rr = 0; rr < 3; rr++) {
          for (let cc = 0; cc < 3; cc++) {
            if (rr === r && cc === c) continue;
            if (next.locked[rr][cc] === digit) continue;
            if (!next.crossed[rr][cc][idx]) {
              next.crossed[rr][cc][idx] = true;
              next.auto[rr][cc][idx] = true;
              localChange = true;
            }
          }
        }

        if (localChange) {
          reconcileLocks(next);
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
}

function lockCell(next: NotesState, r: number, c: number) {
  const survivor = soleSurvivor(next.crossed[r][c]);
  if (survivor === null) return;
  next.locked[r][c] = survivor;
  promoteBigDigit(next, r, c, survivor);
  cascadeBigDigits(next);
}

function applySolvedToNotes(notes: NotesState, line: SolvedLine): NotesState {
  if (notes.appliedSolvedIds.includes(line.id)) return notes;

  const next = cloneNotes(notes);
  const before = bigDigitSet(notes);

  for (let i = 0; i < 3; i++) {
    const r = line.axis === "row" ? line.index : i;
    const c = line.axis === "col" ? line.index : i;
    const value = line.values[i];
    for (let d = 0; d < 9; d++) {
      next.crossed[r][c][d] = d + 1 !== value;
      // This cell's marks are now decided by the solved value, not by auto crosses.
      next.auto[r][c][d] = false;
    }
    next.locked[r][c] = value;
    promoteBigDigit(next, r, c, value);
  }
  cascadeBigDigits(next);
  // Digits that were big before (e.g. a 3 that is now 4) stop being big: undo their auto crosses.
  releaseFreedDigits(next, before);
  next.appliedSolvedIds.push(line.id);
  return next;
}

export default function DeductionMatrix({
  storageKey,
  solvedLines = [],
  onLockedChange,
  onCrossedChange,
  canOfferSolve = false,
  busy = false,
  onSolveBoard,
  editorCell = null,
}: Props) {
  const { t, locale } = useI18n();
  const [notes, setNotes] = useState<NotesState>(() => loadNotes(storageKey));
  const [editing, setEditing] = useState<{ r: number; c: number } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [live, setLive] = useState("");
  const [hintDismissed, setHintDismissed] = useState(
    () => safeLocalStorage.getItem(HOLD_LOCK_HINT_KEY) === "1",
  );
  const [holding, setHolding] = useState<{ r: number; c: number; digitIndex: number } | null>(
    null,
  );
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRef = useRef<{ r: number; c: number } | null>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressDone = useRef(false);
  const editorRef = useRef<HTMLDivElement>(null);
  const cellRefs = useRef(new Map<string, HTMLButtonElement>());
  const focusReturn = useRef<string | null>(null);
  const pendingLive = useRef<string | null>(null);
  /** Cells unlocked by a tap. The 2s auto-lock waits for a later digit toggle. */
  const noAutoLock = useRef(new Set<string>());
  const notesRef = useRef(notes);
  notesRef.current = notes;
  const onLockedChangeRef = useRef(onLockedChange);
  onLockedChangeRef.current = onLockedChange;
  const onCrossedChangeRef = useRef(onCrossedChange);
  onCrossedChangeRef.current = onCrossedChange;
  const lastSentLocked = useRef<string>("");

  useEffect(() => {
    onCrossedChangeRef.current?.(notes.crossed);
  }, [notes.crossed]);

  useEffect(() => {
    setNotes(loadNotes(storageKey));
    setEditing(null);
    setConfirmReset(false);
    setHolding(null);
    noAutoLock.current.clear();
    clearTimer();
    clearLongPress();
    lastSentLocked.current = "";
  }, [storageKey]);

  useEffect(() => {
    safeLocalStorage.setItem(storageKey, JSON.stringify(notes));
  }, [notes, storageKey]);

  useEffect(() => {
    const locked = notes.locked.map((row) => [...row]) as LockedBoard;
    const key = JSON.stringify(locked);
    if (key === lastSentLocked.current) return;
    const t = window.setTimeout(() => {
      lastSentLocked.current = key;
      onLockedChangeRef.current?.(locked);
    }, 250);
    return () => window.clearTimeout(t);
  }, [notes.locked]);

  useEffect(() => {
    if (solvedLines.length === 0) return;
    setNotes((prev) => {
      let next = prev;
      let changed = false;
      for (const line of solvedLines) {
        const applied = applySolvedToNotes(next, line);
        if (applied !== next) {
          next = applied;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
    setEditing(null);
    clearTimer();
  }, [solvedLines]);

  useEffect(
    () => () => {
      clearTimer();
      clearLongPress();
    },
    [],
  );

  function clearTimer() {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    pendingRef.current = null;
  }

  function clearLongPress() {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
    setHolding(null);
  }

  function commitPending(next: NotesState, except?: { r: number; c: number }) {
    const pending = pendingRef.current;
    if (!pending) return;
    if (except && pending.r === except.r && pending.c === except.c) return;
    lockCell(next, pending.r, pending.c);
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    pendingRef.current = null;
  }

  function armPending(r: number, c: number, crossed: boolean[][][], locked: (number | null)[][]) {
    if (soleSurvivor(crossed[r][c]) === null || locked[r][c] !== null) {
      if (pendingRef.current?.r === r && pendingRef.current?.c === c) clearTimer();
      return;
    }
    if (timerRef.current) clearTimeout(timerRef.current);
    pendingRef.current = { r, c };
    timerRef.current = setTimeout(() => {
      setNotes((prev) => {
        const next = cloneNotes(prev);
        lockCell(next, r, c);
        return next;
      });
      setEditing((cur) => {
        if (cur?.r === r && cur?.c === c) {
          focusReturn.current = `${r}:${c}`;
          return null;
        }
        return cur;
      });
      pendingRef.current = null;
      timerRef.current = null;
    }, SOLE_SURVIVOR_MS);
  }

  function toggle(r: number, c: number, digitIndex: number) {
    noAutoLock.current.delete(`${r}:${c}`);
    setNotes((prev) => {
      const before = bigDigitSet(prev);
      const next = cloneNotes(prev);
      commitPending(next, { r, c });
      next.crossed[r][c][digitIndex] = !next.crossed[r][c][digitIndex];
      next.auto[r][c][digitIndex] = false;
      reconcileLocks(next);
      const survivor = soleSurvivor(next.crossed[r][c]);
      if (survivor !== null) {
        promoteBigDigit(next, r, c, survivor);
        cascadeBigDigits(next);
      }
      releaseFreedDigits(next, before);
      if (next.crossed[r][c][digitIndex]) {
        const left = next.crossed[r][c].filter((on) => !on).length;
        pendingLive.current = t("crossedLive", {
          digit: digitIndex + 1,
          cell: spokenCell(COL_LABELS[c], ROW_LABELS[r]),
          n: left,
        });
      } else {
        pendingLive.current = null;
      }
      queueMicrotask(() => armPending(r, c, next.crossed, next.locked));
      return next;
    });
    setEditing({ r, c });
  }

  useEffect(() => {
    if (!pendingLive.current) return;
    setLive(pendingLive.current);
    pendingLive.current = null;
  }, [notes]);

  function longPressSelect(r: number, c: number, digitIndex: number) {
    longPressDone.current = true;
    lockSoleDigit(r, c, digitIndex);
  }

  function lockSoleDigit(r: number, c: number, digitIndex: number) {
    const digit = digitIndex + 1;
    clearLongPress();
    clearTimer();
    noAutoLock.current.delete(`${r}:${c}`);
    setLive(t("lockedLive", { digit, cell: spokenCell(COL_LABELS[c], ROW_LABELS[r]) }));
    setNotes((prev) => {
      const before = bigDigitSet(prev);
      const next = cloneNotes(prev);
      commitPending(next, { r, c });
      for (let d = 0; d < 9; d++) {
        next.crossed[r][c][d] = d !== digitIndex;
        next.auto[r][c][d] = false;
      }
      next.locked[r][c] = digit;
      promoteBigDigit(next, r, c, digit);
      cascadeBigDigits(next);
      releaseFreedDigits(next, before);
      return next;
    });
    focusReturn.current = `${r}:${c}`;
    setEditing(null);
  }

  function onDigitPointerDown(r: number, c: number, digitIndex: number) {
    longPressDone.current = false;
    clearLongPress();
    setHolding({ r, c, digitIndex });
    longPressTimer.current = setTimeout(() => {
      longPressSelect(r, c, digitIndex);
    }, LONG_PRESS_MS);
  }

  function onDigitPointerEnd() {
    clearLongPress();
  }

  function openBigCell(r: number, c: number) {
    const wasLocked = notesRef.current.locked[r][c] !== null;
    if (wasLocked) noAutoLock.current.add(`${r}:${c}`);
    setNotes((prev) => {
      const next = cloneNotes(prev);
      commitPending(next, { r, c });
      next.locked[r][c] = null;
      if (!wasLocked) queueMicrotask(() => armPending(r, c, next.crossed, next.locked));
      return next;
    });
    if (wasLocked) {
      setLive(t("lockRemoved", { cell: spokenCell(COL_LABELS[c], ROW_LABELS[r]) }));
    }
    setEditing({ r, c });
  }

  function focusCell(r: number, c: number) {
    setNotes((prev) => {
      const next = cloneNotes(prev);
      commitPending(next, { r, c });
      return next;
    });
  }

  function reset() {
    clearTimer();
    clearLongPress();
    noAutoLock.current.clear();
    focusReturn.current = null;
    setEditing(null);
    setConfirmReset(false);
    setLive("");
    setNotes({
      crossed: defaultCrossed(),
      locked: defaultLocked(),
      appliedSolvedIds: notesRef.current.appliedSolvedIds,
      auto: defaultCrossed(),
    });
  }

  useEffect(() => {
    if (!confirmReset) return;
    closeNotesReset = () => setConfirmReset(false);
    return () => {
      closeNotesReset = null;
    };
  }, [confirmReset]);

  useEffect(() => {
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const survivor = soleSurvivor(notes.crossed[r][c]);
        if (survivor === null || notes.locked[r][c] !== null) continue;
        if (noAutoLock.current.has(`${r}:${c}`)) continue;
        if (!(pendingRef.current?.r === r && pendingRef.current?.c === c)) {
          armPending(r, c, notes.crossed, notes.locked);
        }
      }
    }
  }, [notes.crossed, notes.locked, editing]);

  function dismissHoldHint() {
    safeLocalStorage.setItem(HOLD_LOCK_HINT_KEY, "1");
    setHintDismissed(true);
  }

  function bigDigit(r: number, c: number): number {
    return notes.locked[r][c] ?? soleSurvivor(notes.crossed[r][c]) ?? 0;
  }

  const completeGrid = useMemo(() => completeBoardGrid(notes), [notes]);
  const active = editorCell ? { r: editorCell.row, c: editorCell.col } : editing;
  const activeKey = active ? `${active.r}:${active.c}` : "";

  useEffect(() => {
    if (!activeKey) {
      const key = focusReturn.current;
      if (!key) return;
      focusReturn.current = null;
      cellRefs.current.get(key)?.focus();
      return;
    }
    const editor = editorRef.current;
    if (!editor) return;
    const reduce =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const behavior: ScrollBehavior = reduce ? "auto" : "smooth";
    const reveal = () => {
      const viewport = window.visualViewport;
      const top = viewport ? viewport.offsetTop : 0;
      let bottom = viewport ? viewport.offsetTop + viewport.height : window.innerHeight;
      const safe = document.querySelector(".safe-area-bar");
      if (safe) {
        const safeRect = safe.getBoundingClientRect();
        if (safeRect.height > 0) bottom = Math.min(bottom, safeRect.top);
      }
      const sticky = document.querySelector(".coach-card");
      if (sticky) {
        const stickyRect = sticky.getBoundingClientRect();
        if (stickyRect.height > 0) bottom = Math.min(bottom, stickyRect.top);
      }
      const margin = 12;
      editor.style.scrollMarginTop = `${margin}px`;
      editor.style.scrollMarginBottom = `${Math.max(margin, window.innerHeight - bottom)}px`;
      const rect = editor.getBoundingClientRect();
      const inView = rect.height > 0 && rect.top >= top && rect.bottom <= bottom;
      if (!inView) editor.scrollIntoView({ block: "nearest", inline: "nearest", behavior });
    };
    reveal();
    editor.querySelector<HTMLButtonElement>(".deduction-digit")?.focus();
    const viewport = window.visualViewport;
    viewport?.addEventListener("resize", reveal);
    return () => viewport?.removeEventListener("resize", reveal);
  }, [activeKey]);

  function renderEditorDigit(r: number, c: number, i: number, rowLabel: string, colLabel: string) {
    const isHolding = holding?.r === r && holding?.c === c && holding.digitIndex === i;
    return (
      <button
        key={i}
        type="button"
        className={`deduction-digit ${notes.crossed[r][c][i] ? "out" : ""} ${isHolding ? "holding" : ""}`}
        data-guide={`note-${rowLabel}${colLabel}-${i + 1}`}
        aria-pressed={notes.crossed[r][c][i]}
        onPointerDown={(e) => {
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          onDigitPointerDown(r, c, i);
        }}
        onPointerUp={onDigitPointerEnd}
        onPointerCancel={onDigitPointerEnd}
        onLostPointerCapture={onDigitPointerEnd}
        onClick={(e) => {
          e.stopPropagation();
          if (longPressDone.current) {
            longPressDone.current = false;
            return;
          }
          toggle(r, c, i);
        }}
        aria-label={t("toggleDigit", { digit: i + 1, cell: spokenCell(colLabel, rowLabel) })}
      >
        {i + 1}
      </button>
    );
  }

  return (
    <div>
      {hintDismissed ? null : (
        <div className="deduction-hint" data-hold-hint="open">
          <p>{t("holdHint")}</p>
          <button type="button" className="deduction-hint-dismiss" onClick={dismissHoldHint}>
            {t("dismissHint")}
          </button>
        </div>
      )}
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
              const isActive = active?.r === r && active?.c === c;
              const cellKey = `${r}:${c}`;
              // A dashed pending digit means the 2s timer is armed. After an unlock,
              // the timer stays off until a later toggle, so the cell stays a notes grid.
              const showBig =
                !isActive &&
                (notes.locked[r][c] !== null ||
                  (soleSurvivor(notes.crossed[r][c]) !== null && !noAutoLock.current.has(cellKey)));
              const bindCell = (node: HTMLButtonElement | null) => {
                if (node) cellRefs.current.set(cellKey, node);
                else cellRefs.current.delete(cellKey);
              };
              if (showBig) {
                const digit = bigDigit(r, c);
                const pending = notes.locked[r][c] === null;
                return (
                  <button
                    key={`${rowLabel}${colLabel}`}
                    ref={bindCell}
                    type="button"
                    data-cell={`${colLabel}-${rowLabel}`}
                    className={`deduction-cell deduction-cell-big ${pending ? "pending" : "locked"}`}
                    onClick={() => openBigCell(r, c)}
                    aria-label={t(pending ? "cellIs" : "cellLocked", {
                      cell: spokenCell(colLabel, rowLabel),
                      digit,
                    })}
                  >
                    <span className="deduction-big-digit">{digit}</span>
                    {pending ? null : (
                      <span className="deduction-lock" aria-hidden="true">
                        🔒
                      </span>
                    )}
                  </button>
                );
              }
              return (
                <button
                  key={`${rowLabel}${colLabel}`}
                  ref={bindCell}
                  type="button"
                  data-cell={`${colLabel}-${rowLabel}`}
                  className={`deduction-cell ${isActive ? "is-selected" : ""}`}
                  aria-expanded={isActive}
                  aria-controls={isActive ? "deduction-editor" : undefined}
                  aria-label={notesAria(t, colLabel, rowLabel, notes.crossed[r][c])}
                  onClick={() => {
                    if (!editorCell && editing?.r === r && editing?.c === c) {
                      focusReturn.current = cellKey;
                      setEditing(null);
                      return;
                    }
                    focusCell(r, c);
                    setEditing({ r, c });
                  }}
                >
                  <span className="deduction-mini" aria-hidden="true">
                    {Array.from({ length: 9 }, (_, i) => (
                      <span
                        key={i}
                        className={`deduction-mini-digit ${notes.crossed[r][c][i] ? "out" : ""}`}
                      >
                        {i + 1}
                      </span>
                    ))}
                  </span>
                </button>
              );
            })}
            {active?.r === r ? (
              <div
                className="deduction-editor"
                id="deduction-editor"
                ref={editorRef}
                dir={locale === "he" ? "rtl" : "ltr"}
              >
                <p className="deduction-editor-label" id="deduction-editor-label">
                  <RichText
                    id="editorStatus"
                    values={{
                      cell: `${COL_LABELS[active.c]}-${ROW_LABELS[active.r]}`,
                      n: notes.crossed[active.r][active.c].filter((on) => !on).length,
                    }}
                  />
                </p>
                <div className="deduction-editor-grid" dir="ltr" role="group" aria-labelledby="deduction-editor-label">
                  {Array.from({ length: 9 }, (_, i) =>
                    renderEditorDigit(active.r, active.c, i, ROW_LABELS[active.r], COL_LABELS[active.c]),
                  )}
                </div>
                <div className="deduction-editor-actions">
                  {(() => {
                    const only = soleSurvivor(notes.crossed[active.r][active.c]);
                    const cellSpoken = spokenCell(COL_LABELS[active.c], ROW_LABELS[active.r]);
                    return (
                      <>
                        <button
                          type="button"
                          className="btn btn-secondary deduction-lock-digit"
                          aria-disabled={only === null}
                          aria-describedby="deduction-lock-hint"
                          onClick={() => {
                            if (only === null) return;
                            lockSoleDigit(active.r, active.c, only - 1);
                          }}
                        >
                          <span aria-hidden="true">🔒</span>
                          {t("lockDigit")}
                        </button>
                        <p
                          id="deduction-lock-hint"
                          className={`deduction-lock-hint${only === null ? "" : " is-ready"}`}
                        >
                          {only === null ? (
                            t("lockNeedMore")
                          ) : (
                            <RichText id="lockReady" values={{ digit: only, cell: cellSpoken }} />
                          )}
                        </p>
                      </>
                    );
                  })()}
                  <button
                    type="button"
                    className="btn btn-secondary deduction-done"
                    onClick={() => {
                      if (editorCell) return;
                      focusReturn.current = `${active.r}:${active.c}`;
                      setEditing(null);
                    }}
                  >
                    {t("done")}
                  </button>
                </div>
              </div>
            ) : null}
          </Fragment>
        ))}
      </div>
      <div className="sr-only" role="status" aria-live="polite">
        {live}
      </div>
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
      </div>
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
    </div>
  );
}

/** Instruction and legend above the board. Bot opponents never show the raw name "Computer". */
export function NotesIntro({ name, bot = false }: { name: string | null; bot?: boolean }) {
  const { t } = useI18n();
  const botOpponent = bot || name === "Computer";
  return (
    <>
      <p className="notes-instruction">
        {botOpponent ? t("crossOutBot") : <RichText id="crossOut" values={{ name: name ?? t("yourTarget") }} />}
      </p>
      <p className="notes-legend">
        <span className="notes-legend-possible" aria-hidden="true">
          5
        </span>
        <span>{t("legendPossible")}</span>
        <span className="notes-legend-crossed" aria-hidden="true">
          5
        </span>
        <span>{t("legendCrossed")}</span>
      </p>
    </>
  );
}
