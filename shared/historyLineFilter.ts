import type { Axis } from "./types.js";
import { COL_LABELS, ROW_LABELS } from "./types.js";

export type LineLetter = "A" | "B" | "C" | "X" | "Y" | "Z";
export type LineKey = "all" | LineLetter;
export type LineCounts = Record<LineLetter, number>;

export function emptyLineCounts(): LineCounts {
  return { A: 0, B: 0, C: 0, X: 0, Y: 0, Z: 0 };
}

export function lineLetterFromAxis(axis: Axis, index: number): LineLetter | null {
  const label = axis === "row" ? ROW_LABELS[index] : COL_LABELS[index];
  if (label === "A" || label === "B" || label === "C" || label === "X" || label === "Y" || label === "Z") {
    return label;
  }
  return null;
}

/** Count line guesses after any prior filter (e.g. player filter). Solves are ignored. */
export function countLineGuesses(
  entries: ReadonlyArray<{ kind: string; axis?: Axis; index?: number }>,
): LineCounts {
  const counts = emptyLineCounts();
  for (const entry of entries) {
    if (entry.kind !== "guess" && entry.kind !== "line") continue;
    if (entry.axis == null || entry.index == null) continue;
    const letter = lineLetterFromAxis(entry.axis, entry.index);
    if (letter) counts[letter] += 1;
  }
  return counts;
}

/**
 * Display-only line filter. `all` keeps every entry (including full 3×3 solves).
 * A letter keeps only line/guess entries on that axis+index.
 */
export function filterHistoryByLine<T extends { kind: string; axis?: Axis; index?: number }>(
  entries: readonly T[],
  filter: LineKey,
): T[] {
  if (filter === "all") return [...entries];
  return entries.filter((entry) => {
    if (entry.kind !== "guess" && entry.kind !== "line") return false;
    if (entry.axis == null || entry.index == null) return false;
    return lineLetterFromAxis(entry.axis, entry.index) === filter;
  });
}
