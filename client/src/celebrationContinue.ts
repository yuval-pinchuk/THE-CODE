import type { PublicPlayer } from "@shared/types";

type ContinuePlayer = Pick<PublicPlayer, "id" | "hasSolved" | "wantsRestart" | "isBot">;

/**
 * Whether the solve celebration offers "Continue".
 * Hidden when nobody left in the round still has to solve (restart voters ignored),
 * and in a game against the computer once the viewer has solved: the only ones left
 * guessing are bots, so Continue would only let the player watch the computer guess.
 * Between people, Continue stays as before.
 */
export function canContinueAfterSolve(players: ContinuePlayer[], viewerId: string): boolean {
  const stillPlaying = players.filter((p) => !p.hasSolved && !p.wantsRestart);
  if (stillPlaying.length === 0) return false;
  const viewer = players.find((p) => p.id === viewerId);
  if (viewer?.hasSolved && stillPlaying.every((p) => p.isBot)) return false;
  return true;
}

/** True when Continue is hidden only because the viewer won and just bots remain. */
export function isSoloWinOverBots(players: ContinuePlayer[], viewerId: string): boolean {
  const stillPlaying = players.filter((p) => !p.hasSolved && !p.wantsRestart);
  const viewer = players.find((p) => p.id === viewerId);
  return Boolean(viewer?.hasSolved) && stillPlaying.length > 0 && stillPlaying.every((p) => p.isBot);
}
