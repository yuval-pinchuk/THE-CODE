import type { PublicRoomState } from "@shared/types";
import { postComputerMatch } from "./api";
import { readDeviceToken } from "./storage";

const reported = new Set<string>();

function sumGuessMedals(state: PublicRoomState, playerId: string) {
  let guesses = 0;
  let gold = 0;
  let silver = 0;
  for (const entry of state.history) {
    if (entry.kind !== "guess" || entry.playerId !== playerId) continue;
    guesses += 1;
    gold += entry.gold;
    silver += entry.silver;
  }
  return { guesses, gold, silver };
}

/**
 * Report a vs-computer match once per roundId. Safe to call from AppShell
 * on results / leave / restart — server is idempotent.
 */
export function reportComputerMatchStats(
  state: PublicRoomState,
  playerId: string,
  outcome: "solved" | "unsolved" | "abandoned",
): void {
  if (!state.vsComputer) return;
  if (!readDeviceToken()) return;
  const matchId = state.roundId;
  if (!matchId) return;
  const key = `${matchId}:${outcome}`;
  // Allow a later solved to supersede abandoned only if not yet applied server-side;
  // still de-dupe identical client retries.
  if (reported.has(matchId) && outcome !== "solved") return;
  if (reported.has(key)) return;

  const difficulty = state.difficulty;
  if (difficulty !== "easy" && difficulty !== "medium" && difficulty !== "hard") return;

  const medals = sumGuessMedals(state, playerId);
  reported.add(matchId);
  reported.add(key);
  void postComputerMatch({
    matchId,
    difficulty,
    outcome,
    guesses: medals.guesses,
    goldGuessMedals: medals.gold,
    silverGuessMedals: medals.silver,
  }).catch(() => {
    reported.delete(matchId);
    reported.delete(key);
  });
}

/** Test helper. */
export function clearComputerStatsReportsForTests(): void {
  reported.clear();
}
