import { Capacitor } from "@capacitor/core";
import { Share } from "@capacitor/share";
import { copyText } from "../social/copyText";
import { translate } from "../i18n/translate";
import type { Locale } from "../i18n/locale";
import { formatSolveTime } from "./format";
import type { DailyGuess } from "./types";

export const DAILY_SHARE_EMOJI = {
  gold: "🟨",
  silver: "⬜",
  empty: "⬛",
  wrongSolve: "❌",
} as const;

const SHARE_ROW_CAP = 12;

export function guessShareRow(guess: DailyGuess): string {
  if (guess.kind === "solve") {
    return guess.correct ? `${DAILY_SHARE_EMOJI.gold}${DAILY_SHARE_EMOJI.gold}${DAILY_SHARE_EMOJI.gold}` : DAILY_SHARE_EMOJI.wrongSolve;
  }
  const gold = Math.max(0, Math.min(3, Math.floor(guess.gold)));
  const silver = Math.max(0, Math.min(3 - gold, Math.floor(guess.silver)));
  const empty = 3 - gold - silver;
  return (
    DAILY_SHARE_EMOJI.gold.repeat(gold) +
    DAILY_SHARE_EMOJI.silver.repeat(silver) +
    DAILY_SHARE_EMOJI.empty.repeat(empty)
  );
}

export function buildGuessGrid(guesses: DailyGuess[]): string {
  const rows = guesses.slice(0, SHARE_ROW_CAP).map(guessShareRow);
  if (guesses.length > SHARE_ROW_CAP) rows.push("…");
  return rows.join("\n");
}

export function buildDailyShareText(input: {
  locale: Locale;
  challengeNo: number;
  status: "solved" | "gave_up";
  solveMs: number | null;
  guessesCount: number;
  guesses: DailyGuess[];
  streak: number;
}): string {
  const n = `#${input.challengeNo}`;
  const grid = buildGuessGrid(input.guesses);
  const g = input.guessesCount;
  let text: string;
  if (input.status === "solved") {
    text = translate(input.locale, "dailyShareSolved", {
      n,
      t: formatSolveTime(input.solveMs ?? 0),
      g,
      grid,
    });
  } else {
    text = translate(input.locale, "dailyShareGaveUp", { n, g, grid });
  }
  if (input.streak >= 2) {
    text += translate(input.locale, "dailyShareStreakSuffix", { n: input.streak });
  }
  return text;
}

function isShareCancel(err: unknown): boolean {
  if (err instanceof DOMException && (err.name === "AbortError" || err.name === "NotAllowedError")) {
    return true;
  }
  if (err && typeof err === "object" && "message" in err) {
    const message = String((err as { message?: unknown }).message ?? "").toLowerCase();
    if (message.includes("cancel") || message.includes("abort") || message.includes("dismiss")) {
      return true;
    }
  }
  return false;
}

export type ShareOutcome = "shared" | "copied" | "cancelled" | "failed";

export async function shareDailyResult(text: string): Promise<ShareOutcome> {
  if (Capacitor.isNativePlatform()) {
    try {
      await Share.share({ title: "Nine Lock", text });
      return "shared";
    } catch (err) {
      if (isShareCancel(err)) return "cancelled";
    }
  }
  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share({ title: "Nine Lock", text });
      return "shared";
    } catch (err) {
      if (isShareCancel(err)) return "cancelled";
    }
  }
  const copied = await copyText(text);
  return copied ? "copied" : "failed";
}
