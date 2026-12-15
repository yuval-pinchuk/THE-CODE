import type { PublicRoomState } from "@shared/types";
import type { Locale } from "./i18n/locale";
import { translate } from "./i18n/translate";

/** English when locale is omitted, so existing callers stay byte-identical. */

export const PLAY_AGAIN_ERROR = "Couldn’t send. Try again.";

export const HIDDEN_CODE = "Code not revealed";

function loc(locale?: Locale): Locale {
  return locale ?? "en";
}

export function winnerTitle(viewerIsWinner: boolean, winnerName: string, locale?: Locale): string {
  return viewerIsWinner
    ? translate(loc(locale), "youWon")
    : translate(loc(locale), "winnerOther", { name: winnerName });
}

export function winnerSubtitle(targetName: string, guesses: number, locale?: Locale): string {
  if (guesses === 1) return translate(loc(locale), "winnerSub1", { target: targetName });
  return translate(loc(locale), "winnerSub", { target: targetName, n: guesses });
}

/** Visible stats inflect: "1 guess", "1 wrong solve". */
export function statsLine(guesses: number, wrongSolves: number, locale?: Locale): string {
  const language = loc(locale);
  const guessLabel = guesses === 1 ? translate(language, "guessOne") : translate(language, "guessMany", { n: guesses });
  const wrongLabel =
    wrongSolves === 1 ? translate(language, "wrongOne") : translate(language, "wrongMany", { n: wrongSolves });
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

export function roundAnnounce(winnerName: string, locale?: Locale): string {
  return translate(loc(locale), "announce", { name: winnerName });
}

export function waitingForPlayers(count: number, locale?: Locale): string {
  if (count === 1) return translate(loc(locale), "waitingOne");
  return translate(loc(locale), "waitingMany", { n: count });
}

/** "Waiting for Ada to reconnect… 0:45". Seconds are ceiled so 1ms still reads 0:01. */
export function reconnectWaitLabel(name: string, remainMs: number, locale?: Locale): string {
  const total = Math.max(0, Math.ceil(remainMs / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  const clock = `${minutes}:${String(seconds).padStart(2, "0")}`;
  return `${translate(loc(locale), "waitReconnectNamed", { name })} ${clock}`;
}

export function rankAriaLabel(input: {
  place: number | null;
  name: string;
  solved: boolean;
  guesses: number;
  wrongSolves: number;
  locale?: Locale;
}): string {
  const language = loc(input.locale);
  const status = input.solved ? translate(language, "solved") : translate(language, "notSolved");
  const guesses = input.guesses === 1 ? translate(language, "guessOne") : translate(language, "guessMany", { n: input.guesses });
  const wrong =
    input.wrongSolves === 1 ? translate(language, "wrongOne") : translate(language, "wrongMany", { n: input.wrongSolves });
  if (input.place == null) {
    return translate(language, "rankNoPlace", { name: input.name, status, guesses, wrongs: wrong });
  }
  return translate(language, "rankPlace", {
    place: input.place,
    name: input.name,
    status,
    guesses,
    wrongs: wrong,
  });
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
