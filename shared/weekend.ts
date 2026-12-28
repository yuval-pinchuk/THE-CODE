import type { Grid, LineValues } from "./types.js";
import type { DailyGuess, DailyLeaderboardMe, DailyLeaderboardRow } from "./daily.js";

export const WEEKEND_REWARD_BASE = 20;
export const WEEKEND_BLITZ_MS = 120_000;
export const WEEKEND_LEADERBOARD_TOP = 50;

export const WEEKEND_TWISTS = [
  "pre_revealed_4max",
  "no_repeat_line",
  "blitz_120",
] as const;

export type WeekendTwist = (typeof WEEKEND_TWISTS)[number];

export type WeekendAttemptStatus =
  | "in_progress"
  | "solved"
  | "failed"
  | "gave_up";

export type WeekendLeaderboardScope = "global" | "friends";

export type WeekendAttemptView = {
  status: WeekendAttemptStatus;
  startedAt: number;
  deadlineAt: number | null;
  guessesCount: number;
  guesses?: DailyGuess[];
  finishedAt?: number | null;
  solveMs?: number | null;
  rewardBase?: number;
  code?: Grid;
};

export type WeekendStatusResponse = {
  active: boolean;
  weekendId: string | null;
  twist: WeekendTwist | null;
  serverNow: number;
  endsAt: number | null;
  attempt: WeekendAttemptView | null;
  /** Twist A: row X (index 2) digits once the attempt has started. */
  revealedRowX?: LineValues;
};

export type WeekendStartResponse = WeekendStatusResponse & {
  weekendId: string;
  twist: WeekendTwist;
  endsAt: number;
  attempt: WeekendAttemptView;
};

export type WeekendGuessContinue = {
  status: "in_progress";
  n: number;
  guessesCount: number;
  gold?: number;
  silver?: number;
  correct?: false;
  lineGuessesLocked?: boolean;
};

export type WeekendGuessFinished = {
  status: "solved" | "failed";
  n: number;
  guessesCount: number;
  solveMs?: number;
  finishedAt: number;
  code: Grid;
  rewardBase: number;
  guesses: DailyGuess[];
};

export type WeekendGuessResponse = WeekendGuessContinue | WeekendGuessFinished;

export type WeekendGiveUpResponse = {
  status: "gave_up";
  code: Grid;
  guessesCount: number;
  rewardBase: 0;
  guesses: DailyGuess[];
  finishedAt: number;
};

export type WeekendLeaderboardResponse = {
  scope: WeekendLeaderboardScope;
  weekendId: string;
  twist: WeekendTwist;
  totalSolvers: number;
  rows: DailyLeaderboardRow[];
  me: DailyLeaderboardMe | null;
  viewerHasHandle: boolean;
  /** True when viewer is #1 global or #1 among friends at read time. */
  crown: boolean;
};

export function isWeekendTwist(value: unknown): value is WeekendTwist {
  return (
    typeof value === "string" &&
    (WEEKEND_TWISTS as readonly string[]).includes(value)
  );
}
