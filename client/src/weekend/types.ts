import type { Axis, Grid, LineValues } from "@shared/types";
import type { DailyGuess, DailyLeaderboardRow } from "../daily/types";

export const WEEKEND_BLITZ_MS = 120_000;
export const WEEKEND_LINE_GUESS_MAX = 4;
/** Twist A reveals row X (row index 2). */
export const WEEKEND_REVEALED_ROW_INDEX = 2;

export type WeekendTwist = "pre_revealed_4max" | "no_repeat_line" | "blitz_120";

export type WeekendAttemptStatus = "in_progress" | "solved" | "failed" | "gave_up";

export type WeekendGuess = DailyGuess;

export type WeekendAttemptView = {
  status: WeekendAttemptStatus;
  startedAt: number;
  deadlineAt: number | null;
  guessesCount: number;
  guesses?: WeekendGuess[];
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
  /** Twist A: row X digits once the attempt has started. */
  revealedRowX?: LineValues;
};

export type WeekendStartResponse = WeekendStatusResponse & {
  weekendId: string;
  twist: WeekendTwist;
  endsAt: number;
  attempt: WeekendAttemptView;
};

export type WeekendGuessLineBody = {
  weekendId: string;
  kind: "line";
  axis: Axis;
  index: number;
  values: LineValues;
};

export type WeekendGuessSolveBody = {
  weekendId: string;
  kind: "solve";
  grid: Grid;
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
  guesses: WeekendGuess[];
};

export type WeekendGuessResponse = WeekendGuessContinue | WeekendGuessFinished;

export type WeekendGiveUpResponse = {
  status: "gave_up";
  code: Grid;
  guessesCount: number;
  rewardBase: 0;
  guesses: WeekendGuess[];
  finishedAt: number;
};

export type WeekendLeaderboardScope = "global" | "friends";

export type WeekendLeaderboardRow = DailyLeaderboardRow;

export type WeekendLeaderboardResponse = {
  scope: WeekendLeaderboardScope;
  weekendId: string;
  twist: WeekendTwist;
  totalSolvers: number;
  rows: WeekendLeaderboardRow[];
  me: null | { rank: number | null; solveMs: number; guessesCount: number; listed: boolean };
  viewerHasHandle: boolean;
  /** True when the viewer is #1 global or #1 among friends at read time. */
  crown: boolean;
};

export type WeekendFinishedStatus = "solved" | "failed" | "gave_up";

export type WeekendFinishedAttempt = {
  weekendId: string;
  twist: WeekendTwist;
  status: WeekendFinishedStatus;
  guesses: WeekendGuess[];
  guessesCount: number;
  solveMs: number | null;
  code: Grid;
  rewardBase: number;
  endsAt: number;
  serverNow: number;
};

export function isWeekendFinished(status: WeekendAttemptStatus | undefined): status is WeekendFinishedStatus {
  return status === "solved" || status === "failed" || status === "gave_up";
}
