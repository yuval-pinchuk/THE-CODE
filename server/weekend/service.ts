import type { SocialDb } from "../db/index.js";
import type { Axis, Grid, LineValues } from "../../shared/types.js";
import type { DailyGuess } from "../../shared/daily.js";
import {
  WEEKEND_BLITZ_MS,
  WEEKEND_LEADERBOARD_TOP,
  WEEKEND_REWARD_BASE,
  type WeekendGiveUpResponse,
  type WeekendGuessResponse,
  type WeekendLeaderboardResponse,
  type WeekendLeaderboardScope,
  type WeekendStartResponse,
  type WeekendStatusResponse,
  type WeekendTwist,
} from "../../shared/weekend.js";
import {
  getLine,
  gridsEqual,
  isValidCode,
  isValidLineValues,
  scoreLine,
} from "../game.js";
import { getDailyCodeSecret } from "../daily/code.js";
import { publicGuesses } from "../daily/service.js";
import {
  generateWeekendCode,
  weekendTwistFor,
  weekendWindow,
} from "./time.js";

export type WeekendOk<T> = { ok: true; data: T };
export type WeekendErr = {
  ok: false;
  status: number;
  code: string;
  attemptStatus?: string;
};
export type WeekendResult<T> = WeekendOk<T> | WeekendErr;

type AttemptRow = {
  user_id: string;
  weekend_id: string;
  twist: WeekendTwist;
  status: "in_progress" | "solved" | "failed" | "gave_up";
  started_at: number;
  deadline_at: number | null;
  finished_at: number | null;
  solve_ms: number | null;
  guesses_count: number;
  guesses_json: string;
  reward_base: number;
  coins_claimed_at: number | null;
};

function unavailable(): WeekendErr {
  return { ok: false, status: 503, code: "unavailable" };
}

function requireSecret(): string | WeekendErr {
  const secret = getDailyCodeSecret();
  if (!secret) return unavailable();
  return secret;
}

function isErr(value: string | WeekendErr): value is WeekendErr {
  return typeof value !== "string";
}

function parseGuesses(json: string): DailyGuess[] {
  try {
    const parsed = JSON.parse(json) as unknown;
    return Array.isArray(parsed) ? (parsed as DailyGuess[]) : [];
  } catch {
    return [];
  }
}

function loadAttempt(
  db: SocialDb,
  userId: string,
  weekendId: string,
): AttemptRow | undefined {
  return db
    .prepare(
      `SELECT user_id, weekend_id, twist, status, started_at, deadline_at,
              finished_at, solve_ms, guesses_count, guesses_json, reward_base,
              coins_claimed_at
         FROM weekend_attempts WHERE user_id = ? AND weekend_id = ?`,
    )
    .get(userId, weekendId) as AttemptRow | undefined;
}

function countLineGuesses(guesses: DailyGuess[]): number {
  return guesses.filter((g) => g.kind === "line").length;
}

function lineGuessesLocked(twist: WeekendTwist, guesses: DailyGuess[]): boolean {
  const lines = countLineGuesses(guesses);
  if (twist === "pre_revealed_4max") return lines >= 4;
  if (twist === "no_repeat_line") return lines >= 6;
  return false;
}

function markFailedIfNeeded(
  db: SocialDb,
  row: AttemptRow,
  nowMs: number,
  windowEndsAt: number,
): AttemptRow {
  if (row.status !== "in_progress") return row;
  const timedOut =
    (row.deadline_at !== null && nowMs > row.deadline_at) ||
    nowMs > windowEndsAt;
  if (!timedOut) return row;
  const finishedAt = Math.min(
    Math.max(nowMs, row.started_at),
    row.deadline_at ?? windowEndsAt,
  );
  db.prepare(
    `UPDATE weekend_attempts
        SET status = 'failed', finished_at = ?, solve_ms = NULL, reward_base = 0
      WHERE user_id = ? AND weekend_id = ? AND status = 'in_progress'`,
  ).run(finishedAt, row.user_id, row.weekend_id);
  return loadAttempt(db, row.user_id, row.weekend_id) ?? row;
}

function attemptView(
  secret: string,
  row: AttemptRow,
  nowMs: number,
  includeCode: boolean,
): NonNullable<WeekendStatusResponse["attempt"]> {
  const guesses = parseGuesses(row.guesses_json);
  const base = {
    status: row.status,
    startedAt: row.started_at,
    deadlineAt: row.deadline_at,
    guessesCount: row.guesses_count,
    guesses: publicGuesses(guesses),
    finishedAt: row.finished_at,
    solveMs: row.solve_ms,
    rewardBase: row.reward_base,
  };
  if (includeCode && row.status !== "in_progress") {
    return {
      ...base,
      code: generateWeekendCode(secret, row.weekend_id),
    };
  }
  return base;
}

function revealedRowX(secret: string, weekendId: string, twist: WeekendTwist): LineValues | undefined {
  if (twist !== "pre_revealed_4max") return undefined;
  const code = generateWeekendCode(secret, weekendId);
  return [code[2]![0]!, code[2]![1]!, code[2]![2]!] as LineValues;
}

export function getWeekendStatus(
  db: SocialDb,
  userId: string,
  nowMs: number,
): WeekendResult<WeekendStatusResponse> {
  const secret = requireSecret();
  if (isErr(secret)) return secret;

  const window = weekendWindow(nowMs);
  if (!window) {
    return {
      ok: true,
      data: {
        active: false,
        weekendId: null,
        twist: null,
        serverNow: nowMs,
        endsAt: null,
        attempt: null,
      },
    };
  }

  const twist = weekendTwistFor(secret, window.weekendId);
  const run = db.transaction(() => {
    let row = loadAttempt(db, userId, window.weekendId);
    if (row) row = markFailedIfNeeded(db, row, nowMs, window.endsAt);
    return {
      active: true,
      weekendId: window.weekendId,
      twist,
      serverNow: nowMs,
      endsAt: window.endsAt,
      attempt: row ? attemptView(secret, row, nowMs, true) : null,
      revealedRowX:
        row && row.status === "in_progress"
          ? revealedRowX(secret, window.weekendId, twist)
          : undefined,
    } satisfies WeekendStatusResponse;
  });

  return { ok: true, data: run() };
}

export function startWeekend(
  db: SocialDb,
  userId: string,
  nowMs: number,
): WeekendResult<WeekendStartResponse> {
  const secret = requireSecret();
  if (isErr(secret)) return secret;
  const window = weekendWindow(nowMs);
  if (!window) {
    return { ok: false, status: 409, code: "WEEKEND_CLOSED" };
  }
  const twist = weekendTwistFor(secret, window.weekendId);

  const run = db.transaction(() => {
    let row = loadAttempt(db, userId, window.weekendId);
    if (row) {
      row = markFailedIfNeeded(db, row, nowMs, window.endsAt);
      if (row.status !== "in_progress") {
        return {
          err: {
            ok: false,
            status: 409,
            code: "ALREADY_FINISHED",
            attemptStatus: row.status,
          } as WeekendErr,
        };
      }
    } else {
      const deadlineAt =
        twist === "blitz_120"
          ? Math.min(nowMs + WEEKEND_BLITZ_MS, window.endsAt)
          : window.endsAt;
      db.prepare(
        `INSERT INTO weekend_attempts
           (user_id, weekend_id, twist, started_at, deadline_at)
         VALUES (?, ?, ?, ?, ?)`,
      ).run(userId, window.weekendId, twist, nowMs, deadlineAt);
      row = loadAttempt(db, userId, window.weekendId)!;
    }

    const data: WeekendStartResponse = {
      active: true,
      weekendId: window.weekendId,
      twist,
      serverNow: nowMs,
      endsAt: window.endsAt,
      attempt: attemptView(secret, row, nowMs, false),
      revealedRowX: revealedRowX(secret, window.weekendId, twist),
    };
    return { data };
  });

  const outcome = run();
  if ("err" in outcome && outcome.err) return outcome.err;
  return { ok: true, data: outcome.data! };
}

function parseLineGuess(body: Record<string, unknown>): {
  axis: Axis;
  index: number;
  values: LineValues;
} | null {
  const axis = body.axis;
  const index = body.index;
  if (axis !== "row" && axis !== "col") return null;
  if (typeof index !== "number" || !Number.isInteger(index) || index < 0 || index > 2) {
    return null;
  }
  if (!isValidLineValues(body.values)) return null;
  return { axis, index, values: body.values };
}

export function submitWeekendGuess(
  db: SocialDb,
  userId: string,
  body: unknown,
  nowMs: number,
): WeekendResult<WeekendGuessResponse> {
  const secret = requireSecret();
  if (isErr(secret)) return secret;
  const window = weekendWindow(nowMs);
  if (!window) {
    return { ok: false, status: 409, code: "WEEKEND_CLOSED" };
  }

  const raw = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const kind = raw.kind;
  if (kind !== "line" && kind !== "solve") {
    return { ok: false, status: 400, code: "invalid_guess" };
  }

  let line: { axis: Axis; index: number; values: LineValues } | null = null;
  let grid: Grid | null = null;
  if (kind === "line") {
    line = parseLineGuess(raw);
    if (!line) return { ok: false, status: 400, code: "invalid_guess" };
  } else {
    if (!isValidCode(raw.grid)) {
      return { ok: false, status: 400, code: "invalid_guess" };
    }
    grid = raw.grid;
  }

  const run = db.transaction(() => {
    let row = loadAttempt(db, userId, window.weekendId);
    if (!row) return { err: { ok: false, status: 409, code: "not_started" } as WeekendErr };
    row = markFailedIfNeeded(db, row, nowMs, window.endsAt);
    if (row.status !== "in_progress") {
      return {
        err: {
          ok: false,
          status: 409,
          code: "ALREADY_FINISHED",
          attemptStatus: row.status,
        } as WeekendErr,
      };
    }

    const code = generateWeekendCode(secret, row.weekend_id);
    const guesses = parseGuesses(row.guesses_json);
    const n = guesses.length + 1;
    const twist = row.twist;

    if (kind === "line" && line) {
      if (lineGuessesLocked(twist, guesses)) {
        return { err: { ok: false, status: 409, code: "LINE_GUESSES_LOCKED" } as WeekendErr };
      }
      if (twist === "no_repeat_line") {
        const used = guesses.some(
          (g) =>
            g.kind === "line" && g.axis === line!.axis && g.index === line!.index,
        );
        if (used) {
          return {
            err: { ok: false, status: 409, code: "LINE_ALREADY_GUESSED" } as WeekendErr,
          };
        }
      }
      const truth = getLine(code, line.axis, line.index);
      const scored = scoreLine(line.values, truth);
      guesses.push({
        n,
        kind: "line",
        axis: line.axis,
        index: line.index,
        values: line.values,
        gold: scored.gold,
        silver: scored.silver,
        at: nowMs,
      });
      db.prepare(
        `UPDATE weekend_attempts
            SET guesses_json = ?, guesses_count = ?
          WHERE user_id = ? AND weekend_id = ? AND status = 'in_progress'`,
      ).run(JSON.stringify(guesses), guesses.length, userId, window.weekendId);
      return {
        data: {
          status: "in_progress" as const,
          n,
          gold: scored.gold,
          silver: scored.silver,
          guessesCount: guesses.length,
          lineGuessesLocked: lineGuessesLocked(twist, guesses),
        },
      };
    }

    const correct = gridsEqual(grid!, code);
    guesses.push({
      n,
      kind: "solve",
      correct,
      at: nowMs,
      ...(correct ? {} : { grid: grid! }),
    });

    if (!correct) {
      // Wrong full-solve before the line limit does not end the attempt (same as Daily),
      // unless line guesses are already locked — then it fails.
      if (lineGuessesLocked(twist, guesses.slice(0, -1))) {
        const finishedAt = Math.max(nowMs, row.started_at);
        db.prepare(
          `UPDATE weekend_attempts
              SET status = 'failed',
                  finished_at = ?,
                  solve_ms = NULL,
                  reward_base = 0,
                  guesses_json = ?,
                  guesses_count = ?
            WHERE user_id = ? AND weekend_id = ? AND status = 'in_progress'`,
        ).run(
          finishedAt,
          JSON.stringify(guesses),
          guesses.length,
          userId,
          window.weekendId,
        );
        return {
          data: {
            status: "failed" as const,
            n,
            guessesCount: guesses.length,
            finishedAt,
            code,
            rewardBase: 0,
            guesses: publicGuesses(guesses),
          },
        };
      }
      db.prepare(
        `UPDATE weekend_attempts
            SET guesses_json = ?, guesses_count = ?
          WHERE user_id = ? AND weekend_id = ? AND status = 'in_progress'`,
      ).run(JSON.stringify(guesses), guesses.length, userId, window.weekendId);
      return {
        data: {
          status: "in_progress" as const,
          n,
          correct: false as const,
          guessesCount: guesses.length,
          lineGuessesLocked: lineGuessesLocked(twist, guesses),
        },
      };
    }

    const finishedAt = Math.max(nowMs, row.started_at);
    const solveMs = finishedAt - row.started_at;
    db.prepare(
      `UPDATE weekend_attempts
          SET status = 'solved',
              finished_at = ?,
              solve_ms = ?,
              guesses_json = ?,
              guesses_count = ?,
              reward_base = ?
        WHERE user_id = ? AND weekend_id = ? AND status = 'in_progress'`,
    ).run(
      finishedAt,
      solveMs,
      JSON.stringify(guesses),
      guesses.length,
      WEEKEND_REWARD_BASE,
      userId,
      window.weekendId,
    );
    return {
      data: {
        status: "solved" as const,
        n,
        guessesCount: guesses.length,
        solveMs,
        finishedAt,
        code,
        rewardBase: WEEKEND_REWARD_BASE,
        guesses: publicGuesses(guesses),
      },
    };
  });

  const outcome = run();
  if ("err" in outcome && outcome.err) return outcome.err;
  return { ok: true, data: outcome.data! };
}

export function giveUpWeekend(
  db: SocialDb,
  userId: string,
  nowMs: number,
): WeekendResult<WeekendGiveUpResponse> {
  const secret = requireSecret();
  if (isErr(secret)) return secret;
  const window = weekendWindow(nowMs);
  if (!window) {
    return { ok: false, status: 409, code: "WEEKEND_CLOSED" };
  }

  const run = db.transaction(() => {
    let row = loadAttempt(db, userId, window.weekendId);
    if (!row) return { err: { ok: false, status: 409, code: "not_started" } as WeekendErr };
    row = markFailedIfNeeded(db, row, nowMs, window.endsAt);
    if (row.status !== "in_progress") {
      return {
        err: {
          ok: false,
          status: 409,
          code: "ALREADY_FINISHED",
          attemptStatus: row.status,
        } as WeekendErr,
      };
    }
    const finishedAt = Math.max(nowMs, row.started_at);
    db.prepare(
      `UPDATE weekend_attempts
          SET status = 'gave_up', finished_at = ?, solve_ms = NULL, reward_base = 0
        WHERE user_id = ? AND weekend_id = ? AND status = 'in_progress'`,
    ).run(finishedAt, userId, window.weekendId);
    return {
      data: {
        status: "gave_up" as const,
        code: generateWeekendCode(secret, window.weekendId),
        guessesCount: row.guesses_count,
        rewardBase: 0 as const,
        guesses: publicGuesses(parseGuesses(row.guesses_json)),
        finishedAt,
      },
    };
  });

  const outcome = run();
  if ("err" in outcome && outcome.err) return outcome.err;
  return { ok: true, data: outcome.data! };
}

type SolverRow = {
  user_id: string;
  handle: string;
  avatar_json: string | null;
  solve_ms: number;
  guesses_count: number;
  finished_at: number;
};

function parseAvatar(json: string | null): unknown {
  if (!json) return null;
  try {
    return JSON.parse(json) as unknown;
  } catch {
    return null;
  }
}

const LISTED_SQL = `
  SELECT a.user_id, u.handle, u.avatar_json, a.solve_ms, a.guesses_count, a.finished_at
    FROM weekend_attempts a
    JOIN users u ON u.id = a.user_id
   WHERE a.weekend_id = ?
     AND a.status = 'solved'
     AND a.solve_ms IS NOT NULL
     AND a.finished_at IS NOT NULL
     AND u.handle IS NOT NULL
     AND u.deleted_at IS NULL
     AND NOT EXISTS (
       SELECT 1 FROM blocks b
        WHERE (b.blocker_id = ? AND b.blocked_id = a.user_id)
           OR (b.blocker_id = a.user_id AND b.blocked_id = ?)
     )
`;

const ORDER_SQL = ` ORDER BY a.solve_ms ASC, a.guesses_count ASC, a.finished_at ASC`;

function loadListed(
  db: SocialDb,
  weekendId: string,
  viewerId: string,
  scope: WeekendLeaderboardScope,
): SolverRow[] {
  if (scope === "friends") {
    return db
      .prepare(
        `${LISTED_SQL}
           AND (
             a.user_id = ?
             OR EXISTS (
               SELECT 1 FROM friendships f
                WHERE f.status = 'accepted'
                  AND ((f.requester_id = ? AND f.addressee_id = a.user_id)
                    OR (f.addressee_id = ? AND f.requester_id = a.user_id))
             )
           )
         ${ORDER_SQL}`,
      )
      .all(weekendId, viewerId, viewerId, viewerId, viewerId, viewerId) as SolverRow[];
  }
  return db
    .prepare(`${LISTED_SQL}${ORDER_SQL}`)
    .all(weekendId, viewerId, viewerId) as SolverRow[];
}

export function getWeekendLeaderboard(
  db: SocialDb,
  viewer: { id: string; handle: string | null },
  scopeRaw: unknown,
  weekendIdRaw: unknown,
  nowMs: number,
): WeekendResult<WeekendLeaderboardResponse> {
  const secret = requireSecret();
  if (isErr(secret)) return secret;

  const scope: WeekendLeaderboardScope =
    scopeRaw === "friends" ? "friends" : "global";
  let weekendId: string;
  if (typeof weekendIdRaw === "string" && /^\d{4}-W\d{2}$/.test(weekendIdRaw)) {
    weekendId = weekendIdRaw;
  } else {
    const window = weekendWindow(nowMs);
    if (!window) {
      return { ok: false, status: 400, code: "invalid" };
    }
    weekendId = window.weekendId;
  }

  const twist = weekendTwistFor(secret, weekendId);
  const solvers = loadListed(db, weekendId, viewer.id, scope);
  const totalSolvers = solvers.length;
  const rows = solvers.slice(0, WEEKEND_LEADERBOARD_TOP).map((s, i) => ({
    rank: i + 1,
    userId: s.user_id,
    handle: s.handle,
    avatar: parseAvatar(s.avatar_json),
    solveMs: s.solve_ms,
    guessesCount: s.guesses_count,
    isMe: s.user_id === viewer.id,
  }));

  const myRow = solvers.find((s) => s.user_id === viewer.id);
  const viewerHasHandle = Boolean(viewer.handle);
  const me = myRow
    ? {
        rank: solvers.indexOf(myRow) + 1,
        solveMs: myRow.solve_ms,
        guessesCount: myRow.guesses_count,
        listed: viewerHasHandle,
      }
    : null;

  const crown =
    Boolean(myRow) &&
    viewerHasHandle &&
    solvers[0]?.user_id === viewer.id;

  return {
    ok: true,
    data: {
      scope,
      weekendId,
      twist,
      totalSolvers,
      rows,
      me: viewerHasHandle ? me : me ? { ...me, listed: false, rank: null } : null,
      viewerHasHandle,
      crown,
    },
  };
}
