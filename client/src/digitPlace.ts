/**
 * Shared placement for the code grid and the 3-digit guess.
 * A digit lives in one cell. After a place, selection walks forward to the next empty cell.
 */

export function placeDigit(
  values: readonly (number | null)[],
  index: number,
  digit: number,
): (number | null)[] {
  const next = values.map((value) => (value === digit ? null : value));
  next[index] = digit;
  return next;
}

export function clearDigit(values: readonly (number | null)[], index: number): (number | null)[] {
  const next = values.slice();
  next[index] = null;
  return next;
}

/** The next empty cell after `from`, wrapping. Null when nothing is empty. */
export function nextEmptyIndex(values: readonly (number | null)[], from: number): number | null {
  const count = values.length;
  if (count === 0) return null;
  for (let step = 1; step <= count; step++) {
    const index = (((from + step) % count) + count) % count;
    if (values[index] === null) return index;
  }
  return null;
}
