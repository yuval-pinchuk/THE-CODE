import type { HistoryEntry } from "../../shared/types";

/**
 * Count the viewer's own line guesses and solve attempts (room + vs-computer).
 * Matches the shared definition in the v74 guess-counter options (option C).
 */
export function countMyGuesses(
  history: readonly HistoryEntry[],
  playerId: string,
): number {
  let n = 0;
  for (const entry of history) {
    if (entry.playerId !== playerId) continue;
    if (entry.kind === "guess" || entry.kind === "solve") n += 1;
  }
  return n;
}
