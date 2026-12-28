import type { Axis, Grid, LineValues } from "@shared/types";

export type DailyStatusKind = "unplayed" | "in_progress" | "solved" | "gave_up";

export type DailyStreak = { current: number; best: number };

export type DailyLineGuess = {
  n: number;
  kind: "line";
  axis: Axis;
  index: number;
  values: LineValues;
  gold: number;
  silver: number;
};

export type DailySolveGuess = {
  n: number;
  kind: "solve";
  /** Present ONLY when `correct === false`. Never attach the winning/secret grid. */
  grid?: Grid;
  correct: boolean;
};

export type DailyGuess = DailyLineGuess | DailySolveGuess;

export type DailyStatusResponse = {
  dailyDate: string;
  challengeNo: number;
  status: DailyStatusKind;
  nextResetAt: number;
  serverNow: number;
  streak: DailyStreak;
  result: null | { solveMs: number; guessesCount: number; rewardBase: number };
  /** Wave 1: Streak Freezes owned. */
  streakFreeze?: number;
  /** Wave 1: show the "Streak Freeze used" banner once, then ack. */
  freezeNotice?: boolean;
};

export type DailyStartResponse = {
  dailyDate: string;
  challengeNo: number;
  status: DailyStatusKind;
  previousDay: boolean;
  startedAt: number;
  serverNow: number;
  guessesCount: number;
  guesses: DailyGuess[];
  solveMs?: number;
  finishedAt?: number;
  code?: Grid;
  rewardBase?: number;
  streak?: DailyStreak;
};

export type DailyGuessLineBody = {
  dailyDate: string;
  kind: "line";
  axis: Axis;
  index: number;
  values: LineValues;
};

export type DailyGuessSolveBody = {
  dailyDate: string;
  kind: "solve";
  grid: Grid;
};

export type DailyGuessResponse = {
  status: DailyStatusKind;
  n: number;
  gold?: number;
  silver?: number;
  correct?: boolean;
  guessesCount: number;
  solveMs?: number;
  finishedAt?: number;
  code?: Grid;
  rewardBase?: number;
  streak?: DailyStreak;
  guesses?: DailyGuess[];
};

export type DailyGiveUpResponse = {
  status: "gave_up";
  code: Grid;
  guessesCount: number;
  rewardBase: 0;
  streak: DailyStreak;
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

export type DailyLeaderboardResponse = {
  scope: "global" | "friends";
  dailyDate: string;
  challengeNo: number;
  totalSolvers: number;
  rows: DailyLeaderboardRow[];
  me: null | { rank: number; solveMs: number; guessesCount: number; listed: boolean };
  viewerHasHandle: boolean;
};

export type DailyFinishedAttempt = {
  dailyDate: string;
  challengeNo: number;
  status: "solved" | "gave_up";
  guesses: DailyGuess[];
  guessesCount: number;
  solveMs: number | null;
  code: Grid;
  rewardBase: number;
  streak: DailyStreak;
  nextResetAt: number;
  serverNow: number;
  /** Wave 1 archive run: no coins / leaderboard. */
  archive?: boolean;
};
