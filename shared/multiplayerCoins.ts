/** Multiplayer coin rewards. Keep in sync with client avatar economy. */

export function multiplayerCoinsForOrder(
  solveOrder: number | null,
  opts: { someoneSolved: boolean; forfeited?: boolean },
): number {
  if (opts.forfeited) return 0;
  if (!opts.someoneSolved) return 0;
  if (solveOrder == null) return 10;
  if (solveOrder === 1) return 30;
  if (solveOrder === 2) return 25;
  if (solveOrder === 3) return 20;
  return 15;
}
