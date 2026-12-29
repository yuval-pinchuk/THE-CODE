import type { Axis, LockedBoard } from "./types.js";

export type PrefillChoice = { axis: Axis; index: number };

/** Locked digits along a guess line (row X/Y/Z or col A/B/C), slots 0..2. */
export function lockedDigitsForLine(
  locked: LockedBoard | null | undefined,
  choice: PrefillChoice,
): (number | null)[] {
  if (!locked) return [null, null, null];
  if (choice.axis === "row") {
    return [locked[choice.index][0], locked[choice.index][1], locked[choice.index][2]];
  }
  return [locked[0][choice.index], locked[1][choice.index], locked[2][choice.index]];
}

/** If the same digit is locked twice on a line, keep only the first slot. */
function uniqueFirstLocks(digits: readonly (number | null)[]): (number | null)[] {
  const seen = new Set<number>();
  return digits.map((d) => {
    if (d === null) return null;
    if (seen.has(d)) return null;
    seen.add(d);
    return d;
  });
}

function clearDigitElsewhere(
  values: (number | null)[],
  keepIndex: number,
  digit: number,
  prefilled: Set<number>,
): void {
  for (let j = 0; j < values.length; j++) {
    if (j === keepIndex) continue;
    if (values[j] === digit) {
      values[j] = null;
      prefilled.delete(j);
    }
  }
}

export type PrefillResult = {
  values: (number | null)[];
  prefilled: Set<number>;
  /** How many slots were newly filled from notes on this call (for aria-live). */
  filledCount: number;
};

/**
 * Apply notes-board locks into the guess draft.
 * - chooseLine: place every locked digit (overwrite), clear duplicates elsewhere.
 * - sync: react to lock changes without overwriting player-typed slots.
 */
export function applyLockedPrefill(
  values: readonly (number | null)[],
  prefilled: ReadonlySet<number>,
  choice: PrefillChoice | null,
  locked: LockedBoard | null | undefined,
  mode: "chooseLine" | "sync" = "chooseLine",
): PrefillResult {
  const next = values.slice() as (number | null)[];
  const nextPref = new Set<number>();

  if (!choice || !locked) {
    return { values: next, prefilled: nextPref, filledCount: 0 };
  }

  const lineLocks = uniqueFirstLocks(lockedDigitsForLine(locked, choice));
  let filledCount = 0;

  if (mode === "chooseLine") {
    for (let i = 0; i < 3; i++) {
      const d = lineLocks[i];
      if (d === null) continue;
      clearDigitElsewhere(next, i, d, nextPref);
      next[i] = d;
      nextPref.add(i);
      filledCount += 1;
    }
    return { values: next, prefilled: nextPref, filledCount };
  }

  // sync — preserve typed digits; update/clear only still-prefilled slots.
  for (let i = 0; i < 3; i++) {
    if (prefilled.has(i)) nextPref.add(i);
  }

  for (let i = 0; i < 3; i++) {
    const lockD = lineLocks[i];
    if (nextPref.has(i)) {
      if (lockD === null) {
        next[i] = null;
        nextPref.delete(i);
      } else if (next[i] !== lockD) {
        clearDigitElsewhere(next, i, lockD, nextPref);
        next[i] = lockD;
        nextPref.add(i);
        filledCount += 1;
      }
      continue;
    }

    // Typed or empty: only fill empty slots with a new lock.
    if (lockD !== null && next[i] === null) {
      clearDigitElsewhere(next, i, lockD, nextPref);
      next[i] = lockD;
      nextPref.add(i);
      filledCount += 1;
    }
  }

  return { values: next, prefilled: nextPref, filledCount };
}

/** First empty slot index, or null when the draft is full. */
export function firstEmptySlot(values: readonly (number | null)[]): number | null {
  const idx = values.findIndex((v) => v === null);
  return idx === -1 ? null : idx;
}
