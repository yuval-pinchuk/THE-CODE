import type { PublicPlayer } from "@shared/types";

type ContinuePlayer = Pick<PublicPlayer, "id" | "hasSolved" | "wantsRestart" | "isBot">;

/**
 * True in a solo game against the computer (the viewer is the only person in the room)
 * once the viewer has solved and only bots are still guessing.
 */
export function isSoloWinOverBots(players: ContinuePlayer[], viewerId: string): boolean {
  const viewer = players.find((p) => p.id === viewerId);
  if (!viewer?.hasSolved || viewer.isBot) return false;
  if (players.some((p) => !p.isBot && p.id !== viewerId)) return false;
  const stillPlaying = players.filter((p) => !p.hasSolved && !p.wantsRestart);
  return stillPlaying.length > 0 && stillPlaying.every((p) => p.isBot);
}

/**
 * Whether the solve celebration offers "Continue".
 * Hidden when nobody left in the round still has to solve (restart voters ignored),
 * and after winning a solo game against the computer, where Continue would only let
 * the player watch the computer keep guessing. Rooms with other people keep it as before.
 */
export function canContinueAfterSolve(players: ContinuePlayer[], viewerId: string): boolean {
  if (isSoloWinOverBots(players, viewerId)) return false;
  return players.some((p) => !p.hasSolved && !p.wantsRestart);
}
