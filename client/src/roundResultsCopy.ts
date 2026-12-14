import type { PublicRoomState } from "@shared/types";

/** English column of the #66 visual spec. Hebrew copy waits for i18n. */

export const PLAY_AGAIN_ERROR = "Couldn’t send. Try again.";

export function winnerTitle(viewerIsWinner: boolean, winnerName: string): string {
  return viewerIsWinner ? "You won!" : `Winner: ${winnerName}`;
}

export function winnerSubtitle(targetName: string, guesses: number): string {
  if (guesses === 1) return `Cracked ${targetName}’s code in 1 guess`;
  return `Cracked ${targetName}’s code in ${guesses} guesses`;
}

/** Visible stats line follows the spec table, including when the count is 1. */
export function statsLine(guesses: number, wrongSolves: number): string {
  return `${guesses} guesses · ${wrongSolves} wrong solves`;
}

export function roundAnnounce(winnerName: string): string {
  return `Round over. Winner: ${winnerName}`;
}

export function waitingForPlayers(count: number): string {
  return `Waiting for ${count} players to confirm`;
}

export function rankAriaLabel(input: {
  place: number | null;
  name: string;
  solved: boolean;
  guesses: number;
  wrongSolves: number;
}): string {
  const status = input.solved ? "Solved" : "Did not solve";
  const place = input.place == null ? "" : `Place ${input.place}, `;
  const guesses = input.guesses === 1 ? "1 guess" : `${input.guesses} guesses`;
  const wrong = input.wrongSolves === 1 ? "1 wrong solve" : `${input.wrongSolves} wrong solves`;
  return `${place}${input.name}, ${status}, ${guesses}, ${wrong}`;
}

export function winnerName(state: PublicRoomState): string {
  const id = state.results?.winnerId;
  if (!id) return "";
  const seated = state.players.find((player) => player.id === id);
  if (seated) return seated.name;
  for (const entry of state.history) {
    if (entry.kind === "solve" && entry.correct && entry.playerId === id) return entry.playerName;
  }
  return "";
}

export function winnerTarget(state: PublicRoomState): { name: string | null; guesses: number } {
  const results = state.results;
  if (!results) return { name: null, guesses: 0 };
  const entry = results.entries.find((item) => item.playerId === results.winnerId);
  if (entry) return { name: entry.targetName, guesses: entry.guessCount };
  let name: string | null = null;
  for (const item of state.history) {
    if (item.kind === "solve" && item.correct && item.playerId === results.winnerId) {
      name = item.targetName;
      break;
    }
  }
  const guesses = state.history.filter(
    (item) => item.kind === "guess" && item.playerId === results.winnerId,
  ).length;
  return { name, guesses };
}

/** Connected humans who have not confirmed play again. Bots vote on their own. */
export function pendingPlayAgain(state: PublicRoomState): number {
  return state.players.filter((player) => player.connected && !player.isBot && !player.wantsRestart)
    .length;
}
