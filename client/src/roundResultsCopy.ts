import type { PublicRoomState } from "@shared/types";

/** English column of the #66 spec. Hebrew and RTL stay on #67. */

export const PLAY_AGAIN_ERROR = "Couldn’t send. Try again.";

export const HIDDEN_CODE = "Code not revealed";

export function winnerTitle(viewerIsWinner: boolean, winnerName: string): string {
  return viewerIsWinner ? "You won!" : `Winner: ${winnerName}`;
}

export function winnerSubtitle(targetName: string, guesses: number): string {
  if (guesses === 1) return `Cracked ${targetName}’s code in 1 guess`;
  return `Cracked ${targetName}’s code in ${guesses} guesses`;
}

/** Visible stats inflect: "1 guess", "1 wrong solve". */
export function statsLine(guesses: number, wrongSolves: number): string {
  const guessLabel = guesses === 1 ? "1 guess" : `${guesses} guesses`;
  const wrongLabel = wrongSolves === 1 ? "1 wrong solve" : `${wrongSolves} wrong solves`;
  return `${guessLabel} · ${wrongLabel}`;
}

/** Results stay up after an early Play again vote. Waiting room is only before results exist. */
export function showsResultsScreen(
  state: PublicRoomState | null,
  playerId: string | null,
  viewingBoard: boolean,
): boolean {
  return Boolean(state?.results && state.phase === "playing" && playerId && !viewingBoard);
}

export function showsRestartWaitingRoom(
  state: PublicRoomState | null,
  playerId: string | null,
): boolean {
  if (!state || state.phase !== "playing" || !playerId || state.results) return false;
  return Boolean(state.players.find((player) => player.id === playerId)?.wantsRestart);
}

export function roundAnnounce(winnerName: string): string {
  return `Round over. Winner: ${winnerName}`;
}

export function waitingForPlayers(count: number): string {
  const noun = count === 1 ? "player" : "players";
  return `Waiting for ${count} ${noun} to confirm`;
}

/** "Waiting for Ada to reconnect… 0:45". Seconds are ceiled so 1ms still reads 0:01. */
export function reconnectWaitLabel(name: string, remainMs: number): string {
  const total = Math.max(0, Math.ceil(remainMs / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `Waiting for ${name} to reconnect… ${minutes}:${String(seconds).padStart(2, "0")}`;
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
  const snap = state.results?.entries.find((entry) => entry.playerId === id)?.playerName;
  if (snap) return snap;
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
