import type { Grid, LineValues } from "./types.js";

export const DAILY_EPOCH = "2026-11-12";
export const DAILY_REWARD_BASE = 15;
export const DAILY_SHARE_MAX_ROWS = 12;
export const DAILY_LEADERBOARD_TOP = 50;

export type DailyAttemptStatus = "in_progress" | "solved" | "gave_up";
export type DailyCardStatus = "unplayed" | DailyAttemptStatus;
export type DailyLeaderboardScope = "global" | "friends";

export type DailyLineGuess = {
  n: number;
  kind: "line";
  axis: "row" | "col";
  index: number;
  values: LineValues;
  gold: number;
  silver: number;
  at?: number;
};

export type DailySolveGuess = {
  n: number;
  kind: "solve";
  /** Present ONLY when `correct === false`. Never attach the winning/secret grid. */
  grid?: Grid;
  correct: boolean;
  at?: number;
};

export type DailyGuess = DailyLineGuess | DailySolveGuess;

export type DailyStreakView = { current: number; best: number };

export type DailyStatusResult = {
  solveMs: number | null;
  guessesCount: number;
  rewardBase: number;
};

export type DailyStatusResponse = {
  dailyDate: string;
  challengeNo: number;
  status: DailyCardStatus;
  nextResetAt: number;
  serverNow: number;
  streak: DailyStreakView;
  result: DailyStatusResult | null;
  /** Wave 1: streak freezes owned (0 when guest row missing). */
  streakFreeze?: number;
  /** Wave 1: show the non-blocking freeze banner once. */
  freezeNotice?: boolean;
};

export type DailyStartInProgress = {
  dailyDate: string;
  challengeNo: number;
  status: "in_progress";
  previousDay: boolean;
  startedAt: number;
  serverNow: number;
  guessesCount: number;
  guesses: DailyGuess[];
};

export type DailyStartFinished = {
  dailyDate: string;
  challengeNo: number;
  status: "solved" | "gave_up";
  previousDay: boolean;
  startedAt: number;
  serverNow: number;
  guessesCount: number;
  guesses: DailyGuess[];
  finishedAt: number;
  solveMs: number | null;
  rewardBase: number;
  streak: DailyStreakView;
  code: Grid;
};

export type DailyStartResponse = DailyStartInProgress | DailyStartFinished;

export type DailyGuessContinue = {
  status: "in_progress";
  n: number;
  guessesCount: number;
  gold?: number;
  silver?: number;
  correct?: false;
};

export type DailyGuessSolved = {
  status: "solved";
  n: number;
  guessesCount: number;
  solveMs: number;
  finishedAt: number;
  code: Grid;
  rewardBase: number;
  streak: DailyStreakView;
  guesses: DailyGuess[];
};

export type DailyGiveUpResponse = {
  status: "gave_up";
  code: Grid;
  guessesCount: number;
  rewardBase: number;
  streak: DailyStreakView;
  guesses: DailyGuess[];
};

export type DailyLeaderboardRow = {
  rank: number;
  userId: string;
  handle: string;
  avatar: unknown;
  solveMs: number;
  guessesCount: number;
  isMe: boolean;
};

export type DailyLeaderboardMe = {
  rank: number | null;
  solveMs: number;
  guessesCount: number;
  listed: boolean;
};

export type DailyLeaderboardResponse = {
  scope: DailyLeaderboardScope;
  dailyDate: string;
  challengeNo: number;
  totalSolvers: number;
  rows: DailyLeaderboardRow[];
  me: DailyLeaderboardMe | null;
  viewerHasHandle: boolean;
};

/** Format a solve duration as mm:ss, or h:mm:ss once it reaches one hour. */
export function formatSolveTime(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  if (hours > 0) return `${hours}:${mm}:${ss}`;
  return `${mm}:${ss}`;
}

/**
 * Wordle-style squares for one guess. Never includes digits or the secret code.
 * Line: gold 🟨 then silver ⬜ then the rest ⬛ (always 3). Wrong solve: ❌. Correct: 🟨🟨🟨.
 */
export function guessShareSquares(guess: DailyGuess): string {
  if (guess.kind === "solve") {
    return guess.correct ? "🟨🟨🟨" : "❌";
  }
  const gold = Math.max(0, Math.min(3, guess.gold | 0));
  const silver = Math.max(0, Math.min(3 - gold, guess.silver | 0));
  const empty = 3 - gold - silver;
  return "🟨".repeat(gold) + "⬜".repeat(silver) + "⬛".repeat(empty);
}

export function buildShareGrid(guesses: readonly DailyGuess[]): string {
  const rows = guesses.slice(0, DAILY_SHARE_MAX_ROWS).map(guessShareSquares);
  if (guesses.length > DAILY_SHARE_MAX_ROWS) rows.push("…");
  return rows.join("\n");
}

export type ShareTextInput = {
  challengeNo: number;
  status: "solved" | "gave_up";
  guesses: readonly DailyGuess[];
  solveMs?: number | null;
  streakCurrent?: number;
  locale?: "he" | "en";
};

/** Share text in Wordle style. Digits appear only for challenge #, time, counts, and streak. */
export function buildShareText(input: ShareTextInput): string {
  const locale = input.locale ?? "en";
  const count = input.guesses.length;
  const lines: string[] = [];
  if (locale === "he") {
    lines.push(`Nine Lock · אתגר יומי #${input.challengeNo}`);
    if (input.status === "solved") {
      lines.push(
        `נפתר ב־${formatSolveTime(input.solveMs ?? 0)} · ${count} ניחושים`,
      );
    } else {
      lines.push(`הניסיון הסתיים בלי פתרון · ${count} ניחושים`);
    }
  } else {
    lines.push(`Nine Lock · Daily Challenge #${input.challengeNo}`);
    if (input.status === "solved") {
      const noun = count === 1 ? "guess" : "guesses";
      lines.push(
        `Solved in ${formatSolveTime(input.solveMs ?? 0)} · ${count} ${noun}`,
      );
    } else {
      lines.push(`Attempt ended unsolved · ${count} guesses`);
    }
  }
  const grid = buildShareGrid(input.guesses);
  if (grid) lines.push(grid);
  const streak = input.streakCurrent ?? 0;
  if (input.status === "solved" && streak >= 2) {
    lines.push(locale === "he" ? `🔥 רצף: ${streak}` : `🔥 Streak: ${streak}`);
  }
  return lines.join("\n");
}
