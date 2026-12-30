import type { Axis, Grid, LineValues, LockedBoard } from "../../shared/types";
import { COL_LABELS, ROW_LABELS } from "../../shared/types";
import { safeLocalStorage } from "./safeStorage";

/** Autofill entrance timing (named constants — easy to tweak). */
export const AUTOFILL_ANIM_MS = 80;
export const AUTOFILL_WRONG_FADE_MS = 40;
/** Hold the filled board before the win dialog when Lock Snap is not playing. */
export const AUTOFILL_DIALOG_HOLD_MS = 300;

export type SolvedLine = {
  id: string;
  axis: Axis;
  index: number;
  values: LineValues;
};

export type NotesState = {
  crossed: boolean[][][];
  locked: (number | null)[][];
  appliedSolvedIds: string[];
  /** Crosses added by a lock in another cell. Manual crosses stay false. */
  auto: boolean[][][];
};

export type NoteEvent =
  | { type: "cross"; digit: number; col: string; row: string }
  | { type: "lock"; digit: number; col: string; row: string }
  | { type: "unlock"; col: string; row: string };

function blankDigits(): boolean[] {
  return Array.from({ length: 9 }, () => false);
}

function grid3<T>(fill: () => T): T[][] {
  return Array.from({ length: 3 }, () => Array.from({ length: 3 }, fill));
}

export function emptyNotes(): NotesState {
  return {
    crossed: grid3(blankDigits),
    locked: grid3(() => null as number | null),
    appliedSolvedIds: [],
    auto: grid3(blankDigits),
  };
}

export function cloneNotes(prev: NotesState): NotesState {
  return {
    crossed: prev.crossed.map((row) => row.map((cell) => [...cell])),
    locked: prev.locked.map((row) => [...row]),
    appliedSolvedIds: [...prev.appliedSolvedIds],
    auto: prev.auto.map((row) => row.map((cell) => [...cell])),
  };
}

/** The one uncrossed digit, or null when the cell has any other count. */
export function soleSurvivor(cell: boolean[]): number | null {
  let digit: number | null = null;
  for (let i = 0; i < 9; i++) {
    if (cell[i]) continue;
    if (digit !== null) return null;
    digit = i + 1;
  }
  return digit;
}

function lockedDigitSet(notes: NotesState): Set<number> {
  const set = new Set<number>();
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const digit = notes.locked[r][c];
      if (digit !== null) set.add(digit);
    }
  }
  return set;
}

/** Undo auto crosses of a digit that is no longer locked anywhere. Manual crosses stay. */
function releaseAuto(notes: NotesState, digit: number) {
  const idx = digit - 1;
  if (idx < 0 || idx > 8) return;
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      if (!notes.auto[r][c][idx]) continue;
      notes.crossed[r][c][idx] = false;
      notes.auto[r][c][idx] = false;
    }
  }
}

/**
 * Lock one cell on `digit` and auto-cross that digit in every other unlocked cell.
 * Crosses already present stay manual (auto remains false). Locked cells keep their own display.
 */
export function lockCell(notes: NotesState, r: number, c: number, digit: number) {
  notes.locked[r][c] = digit;
  for (let d = 0; d < 9; d++) {
    notes.crossed[r][c][d] = d + 1 !== digit;
    notes.auto[r][c][d] = false;
  }
  const idx = digit - 1;
  for (let rr = 0; rr < 3; rr++) {
    for (let cc = 0; cc < 3; cc++) {
      if (rr === r && cc === c) continue;
      if (notes.locked[rr][cc] !== null) continue;
      if (!notes.crossed[rr][cc][idx]) {
        notes.crossed[rr][cc][idx] = true;
        notes.auto[rr][cc][idx] = true;
      }
    }
  }
}

/** Lock every unlocked sole survivor, repeating so each new lock can create the next. */
export function cascadeLocks(notes: NotesState) {
  for (let pass = 0; pass < 9; pass++) {
    let changed = false;
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        if (notes.locked[r][c] !== null) continue;
        const survivor = soleSurvivor(notes.crossed[r][c]);
        if (survivor === null) continue;
        lockCell(notes, r, c, survivor);
        changed = true;
      }
    }
    if (!changed) break;
  }
}

function releaseFreed(notes: NotesState, before: Set<number>) {
  const after = lockedDigitSet(notes);
  for (const digit of before) {
    if (!after.has(digit)) releaseAuto(notes, digit);
  }
}

/** 3-gold result: lock the guessed cells once. A second call with the same id is a no-op. */
export function applySolvedLine(notes: NotesState, line: SolvedLine): NotesState {
  if (notes.appliedSolvedIds.includes(line.id)) return notes;
  const next = cloneNotes(notes);
  const before = lockedDigitSet(next);
  for (let i = 0; i < 3; i++) {
    const r = line.axis === "row" ? line.index : i;
    const c = line.axis === "col" ? line.index : i;
    const value = line.values[i];
    const prev = next.locked[r][c];
    if (prev !== null && prev !== value) {
      next.locked[r][c] = null;
      releaseAuto(next, prev);
    }
    lockCell(next, r, c, value);
  }
  cascadeLocks(next);
  releaseFreed(next, before);
  next.appliedSolvedIds.push(line.id);
  return next;
}

export function applySolvedLines(notes: NotesState, lines: SolvedLine[]): NotesState {
  let next = notes;
  for (const line of lines) next = applySolvedLine(next, line);
  return next;
}

/** Clear the board, then put 3-gold locks back. Each result is applied once. */
export function resetNotes(lines: SolvedLine[]): NotesState {
  return applySolvedLines(emptyNotes(), lines);
}

/**
 * Fill every cell with the accepted solve grid (Yuval v74: really persist).
 * Correct existing locks are left alone; wrong locks are replaced; empties fill.
 */
export function applySolutionGrid(notes: NotesState, grid: Grid): NotesState {
  const next = cloneNotes(notes);
  const before = lockedDigitSet(next);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const digit = grid[r][c];
      const prev = next.locked[r][c];
      if (prev === digit) continue;
      if (prev !== null) {
        next.locked[r][c] = null;
        releaseAuto(next, prev);
      }
      lockCell(next, r, c, digit);
    }
  }
  cascadeLocks(next);
  releaseFreed(next, before);
  return next;
}

function loadNotesFromStorage(storageKey: string): NotesState {
  try {
    const raw = safeLocalStorage.getItem(storageKey);
    if (!raw) return emptyNotes();
    return parseNotes(JSON.parse(raw) as unknown);
  } catch {
    return emptyNotes();
  }
}

/**
 * Persist the accepted solve grid into notes.locked (Yuval: really saved).
 * Uses safeLocalStorage so blocked WebViews cannot unmount the app.
 */
export function persistSolutionAutofill(storageKey: string, grid: Grid): NotesState {
  const next = applySolutionGrid(loadNotesFromStorage(storageKey), grid);
  try {
    safeLocalStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    /* blocked / quota */
  }
  return next;
}

export function lockedBoardFromNotes(notes: NotesState): LockedBoard {
  return notes.locked.map((row) => [...row]) as LockedBoard;
}

function asBoolGrid(value: unknown): boolean[][][] | null {
  if (!Array.isArray(value) || value.length !== 3) return null;
  const rows: boolean[][][] = [];
  for (const row of value) {
    if (!Array.isArray(row) || row.length !== 3) return null;
    const cells: boolean[][] = [];
    for (const cell of row) {
      if (!Array.isArray(cell) || cell.length !== 9) return null;
      cells.push(cell.map((item) => item === true));
    }
    rows.push(cells);
  }
  return rows;
}

function asLocked(value: unknown): (number | null)[][] | null {
  if (!Array.isArray(value) || value.length !== 3) return null;
  const rows: (number | null)[][] = [];
  for (const row of value) {
    if (!Array.isArray(row) || row.length !== 3) return null;
    rows.push(
      row.map((item) => (typeof item === "number" && item >= 1 && item <= 9 ? item : null)),
    );
  }
  return rows;
}

/**
 * Lock any sole survivor left over from the old pending state.
 * Saved crosses stay as stored, including an auto cross the player turned back on.
 */
export function normalizeNotes(notes: NotesState): NotesState {
  const next = cloneNotes(notes);
  cascadeLocks(next);
  return next;
}

export function parseNotes(raw: unknown): NotesState {
  if (Array.isArray(raw)) {
    const crossed = asBoolGrid(raw);
    return normalizeNotes({ ...emptyNotes(), crossed: crossed ?? emptyNotes().crossed });
  }
  if (!raw || typeof raw !== "object") return emptyNotes();
  const obj = raw as Partial<NotesState>;
  const base = emptyNotes();
  return normalizeNotes({
    crossed: asBoolGrid(obj.crossed) ?? base.crossed,
    locked: asLocked(obj.locked) ?? base.locked,
    appliedSolvedIds: Array.isArray(obj.appliedSolvedIds)
      ? obj.appliedSolvedIds.filter((id): id is string => typeof id === "string")
      : [],
    auto: asBoolGrid(obj.auto) ?? base.auto,
  });
}

export function boardHasMarks(notes: NotesState): boolean {
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      if (notes.locked[r][c] !== null) return true;
      if (notes.crossed[r][c].some(Boolean)) return true;
    }
  }
  return false;
}

/**
 * Tap one mini digit.
 * A locked digit does nothing. A crossed digit in a locked cell unlocks and restores
 * only the auto crosses that lock added. A tap that leaves one digit locks at once and cascades.
 */
export function toggleDigit(
  notes: NotesState,
  r: number,
  c: number,
  digitIndex: number,
): { notes: NotesState; event: NoteEvent | null } {
  if (r < 0 || c < 0 || r > 2 || c > 2 || digitIndex < 0 || digitIndex > 8) {
    return { notes, event: null };
  }
  const col = COL_LABELS[c];
  const row = ROW_LABELS[r];
  const locked = notes.locked[r][c];
  if (locked !== null) {
    if (digitIndex + 1 === locked) return { notes, event: null };
    if (!notes.crossed[r][c][digitIndex]) return { notes, event: null };
    const next = cloneNotes(notes);
    next.locked[r][c] = null;
    next.crossed[r][c][digitIndex] = false;
    next.auto[r][c][digitIndex] = false;
    releaseAuto(next, locked);
    return { notes: next, event: { type: "unlock", col, row } };
  }

  const next = cloneNotes(notes);
  const nowCrossed = !next.crossed[r][c][digitIndex];
  next.crossed[r][c][digitIndex] = nowCrossed;
  next.auto[r][c][digitIndex] = false;
  if (!nowCrossed) return { notes: next, event: null };

  const survivor = soleSurvivor(next.crossed[r][c]);
  if (survivor === null) {
    return { notes: next, event: { type: "cross", digit: digitIndex + 1, col, row } };
  }
  lockCell(next, r, c, survivor);
  cascadeLocks(next);
  return { notes: next, event: { type: "lock", digit: survivor, col, row } };
}

/**
 * Long-press one mini digit (1000ms) to lock it as the big digit in that cell.
 * Crosses all other digits in the cell, auto-crosses this digit in other unlocked cells,
 * and cascades any resulting sole survivors.
 */
export function lockDigit(
  notes: NotesState,
  r: number,
  c: number,
  digitIndex: number,
): { notes: NotesState; event: NoteEvent | null } {
  if (r < 0 || c < 0 || r > 2 || c > 2 || digitIndex < 0 || digitIndex > 8) {
    return { notes, event: null };
  }
  const digit = digitIndex + 1;
  if (notes.locked[r][c] === digit) {
    return { notes, event: null };
  }
  const col = COL_LABELS[c];
  const row = ROW_LABELS[r];
  const next = cloneNotes(notes);
  const before = lockedDigitSet(next);
  const prevLocked = next.locked[r][c];
  if (prevLocked !== null) {
    next.locked[r][c] = null;
    releaseAuto(next, prevLocked);
  }
  lockCell(next, r, c, digit);
  cascadeLocks(next);
  releaseFreed(next, before);
  return { notes: next, event: { type: "lock", digit, col, row } };
}
