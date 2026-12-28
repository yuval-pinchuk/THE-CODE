import type { SocialDb } from "../db/index.js";
import type { Axis, Grid, LineValues } from "../../shared/types.js";
import {
  DAILY_LEADERBOARD_TOP,
  DAILY_REWARD_BASE,
  type DailyGiveUpResponse,
  type DailyGuess,
  type DailyGuessContinue,
  type DailyGuessSolved,
  type DailyLeaderboardResponse,
  type DailyLeaderboardScope,
  type DailyStartResponse,
  type DailyStatusResponse,
  type DailyStreakView,
} from "../../shared/daily.js";
import {
  getLine,
  gridsEqual,
  isValidCode,
  isValidLineValues,
  scoreLine,
} from "../game.js";
import {
  addUtcDays,
  challengeNoForDate,
  generateDailyCode,
  getDailyCodeSecret,
  isDailyDateString,
  nextUtcMidnightMs,
  utcDateString,
  utcDayStartMs,
} from "./code.js";
import {
  clearBridge,
  consumeItem,
  ensureConsumablesRow,
  getBridgeDate,
  getInventory,
  setBridgeAndNotice,
} from "../shop/consumables.js";

export type DailyOk<T> = { ok: true; data: T };
export type DailyErr = {
  ok: false;
  status: number;
  code: string;
  attemptStatus?: "solved" | "gave_up";
  /** Present on `daily_expired` so the client can start today's challenge. */
  todayDate?: string;
  /** Wire alias for older clients (`error` mirrors `code` on expiry). */
  error?: string;
};
export type DailyResult<T> = DailyOk<T> | DailyErr;

type AttemptRow = {
  user_id: string;
  daily_date: string;
  challenge_no: number;
  status: "in_progress" | "solved" | "gave_up";
  started_at: number;
  finished_at: number | null;
  solve_ms: number | null;
  guesses_count: number;
  guesses_json: string;
  reward_base: number;
  coins_claimed_at: number | null;
};

type StreakRow = {
  user_id: string;
  current_streak: number;
  best_streak: number;
  last_solved_date: string | null;
  updated_at: number;
};

type ViewerRow = {
  id: string;
  handle: string | null;
};

function unavailable(): DailyErr {
  return { ok: false, status: 503, code: "unavailable" };
}

function requireSecret(): string | DailyErr {
  const secret = getDailyCodeSecret();
  if (!secret) return unavailable();
  return secret;
}

function isErr(value: string | DailyErr): value is DailyErr {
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

/** API guesses omit the stored `at` timestamp to match the spec examples. */
export function publicGuesses(guesses: DailyGuess[]): DailyGuess[] {
  return guesses.map((g) => {
    if (g.kind === "line") {
      return {
        n: g.n,
        kind: "line",
        axis: g.axis,
        index: g.index,
        values: g.values,
        gold: g.gold,
        silver: g.silver,
      };
    }
    // Privacy: never expose the winning/secret grid on a correct solve.
    return g.correct
      ? { n: g.n, kind: "solve", correct: g.correct }
      : { n: g.n, kind: "solve", grid: g.grid, correct: g.correct };
  });
}

function loadAttempt(
  db: SocialDb,
  userId: string,
  dailyDate: string,
): AttemptRow | undefined {
  return db
    .prepare(
      `SELECT user_id, daily_date, challenge_no, status, started_at, finished_at,
              solve_ms, guesses_count, guesses_json, reward_base, coins_claimed_at
         FROM daily_attempts WHERE user_id = ? AND daily_date = ?`,
    )
    .get(userId, dailyDate) as AttemptRow | undefined;
}

/**
 * Close any in-progress official Daily rows from prior UTC days as give-up.
 * Does NOT touch streaks — a missed day is for Streak Freeze / displayedStreak.
 */
export function forfeitExpiredAttempts(
  db: SocialDb,
  userId: string,
  todayUtc: string,
): number {
  const rows = db
    .prepare(
      `SELECT user_id, daily_date, challenge_no, status, started_at, finished_at,
              solve_ms, guesses_count, guesses_json, reward_base, coins_claimed_at
         FROM daily_attempts
        WHERE user_id = ? AND status = 'in_progress' AND daily_date < ?`,
    )
    .all(userId, todayUtc) as AttemptRow[];
  let closed = 0;
  const update = db.prepare(
    `UPDATE daily_attempts
        SET status = 'gave_up',
            finished_at = ?,
            solve_ms = NULL,
            reward_base = 0
      WHERE user_id = ? AND daily_date = ? AND status = 'in_progress'`,
  );
  for (const row of rows) {
    const midnight = Date.parse(`${addUtcDays(row.daily_date, 1)}T00:00:00.000Z`);
    const expiredAt = Math.max(row.started_at, Number.isFinite(midnight) ? midnight : row.started_at);
    const result = update.run(expiredAt, userId, row.daily_date);
    if (result.changes === 1) closed += 1;
  }
  return closed;
}

function dailyExpiredErr(todayUtc: string): DailyErr {
  return {
    ok: false,
    status: 409,
    code: "daily_expired",
    error: "daily_expired",
    attemptStatus: "gave_up",
    todayDate: todayUtc,
  };
}

function loadStreak(db: SocialDb, userId: string): StreakRow | undefined {
  return db
    .prepare(
      `SELECT user_id, current_streak, best_streak, last_solved_date, updated_at
         FROM daily_streaks WHERE user_id = ?`,
    )
    .get(userId) as StreakRow | undefined;
}

function utcDayGap(later: string, earlier: string): number {
  return Math.round((utcDayStartMs(later) - utcDayStartMs(earlier)) / 86_400_000);
}

/**
 * Displayed streak: current if last_solved_date is today or yesterday UTC,
 * or a live streak-freeze bridge covers yesterday.
 */
export function displayedStreak(
  db: SocialDb,
  userId: string,
  todayUtc: string,
): DailyStreakView {
  const row = loadStreak(db, userId);
  if (!row) return { current: 0, best: 0 };
  const yesterday = addUtcDays(todayUtc, -1);
  let live =
    row.last_solved_date === todayUtc || row.last_solved_date === yesterday;
  if (!live) {
    const bridge = getBridgeDate(db, userId);
    if (
      bridge === yesterday &&
      row.last_solved_date === addUtcDays(bridge, -1)
    ) {
      live = true;
    }
  }
  return {
    current: live ? row.current_streak : 0,
    best: row.best_streak,
  };
}

/**
 * Lazy streak-freeze evaluation (no cron). Applies only for exactly one missed day
 * (gap === 2). Returns whether a freeze was consumed this call.
 */
export function evaluateStreakFreeze(
  db: SocialDb,
  userId: string,
  todayUtc: string,
  nowMs: number,
): boolean {
  const streak = loadStreak(db, userId);
  if (!streak?.last_solved_date || streak.current_streak < 1) return false;
  const gap = utcDayGap(todayUtc, streak.last_solved_date);
  if (gap !== 2) return false;
  const yesterday = addUtcDays(todayUtc, -1);
  const cons = ensureConsumablesRow(db, userId, nowMs);
  if (cons.bridge_date === yesterday) return false;
  if (cons.streak_freeze < 1) return false;
  if (!consumeItem(db, userId, "streak_freeze", nowMs, `freeze:${yesterday}`)) {
    return false;
  }
  setBridgeAndNotice(db, userId, yesterday, nowMs);
  return true;
}

function applySolveStreak(
  db: SocialDb,
  userId: string,
  dailyDate: string,
  nowMs: number,
): DailyStreakView {
  const existing = loadStreak(db, userId);
  const yesterday = addUtcDays(dailyDate, -1);
  const bridge = getBridgeDate(db, userId);
  const bridgeLive =
    bridge === yesterday &&
    existing?.last_solved_date === addUtcDays(bridge, -1);
  let current: number;
  if (!existing) {
    current = 1;
  } else if (existing.last_solved_date === dailyDate) {
    current = existing.current_streak;
  } else if (existing.last_solved_date === yesterday || bridgeLive) {
    current = existing.current_streak + 1;
  } else {
    current = 1;
  }
  const best = Math.max(existing?.best_streak ?? 0, current);
  db.prepare(
    `INSERT INTO daily_streaks (user_id, current_streak, best_streak, last_solved_date, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       current_streak = excluded.current_streak,
       best_streak = excluded.best_streak,
       last_solved_date = excluded.last_solved_date,
       updated_at = excluded.updated_at`,
  ).run(userId, current, best, dailyDate, nowMs);
  if (bridge) clearBridge(db, userId, nowMs);
  return { current, best };
}

function applyGiveUpStreak(
  db: SocialDb,
  userId: string,
  nowMs: number,
): DailyStreakView {
  const existing = loadStreak(db, userId);
  const best = existing?.best_streak ?? 0;
  db.prepare(
    `INSERT INTO daily_streaks (user_id, current_streak, best_streak, last_solved_date, updated_at)
     VALUES (?, 0, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       current_streak = 0,
       updated_at = excluded.updated_at`,
  ).run(userId, best, existing?.last_solved_date ?? null, nowMs);
  clearBridge(db, userId, nowMs);
  return { current: 0, best };
}

function dailyCode(secret: string, dailyDate: string): Grid {
  return generateDailyCode(secret, dailyDate);
}

function startPayload(
  secret: string,
  row: AttemptRow,
  previousDay: boolean,
  nowMs: number,
  db: SocialDb,
  userId: string,
): DailyStartResponse {
  const guesses = publicGuesses(parseGuesses(row.guesses_json));
  if (row.status === "in_progress") {
    return {
      dailyDate: row.daily_date,
      challengeNo: row.challenge_no,
      status: "in_progress",
      previousDay,
      startedAt: row.started_at,
      serverNow: nowMs,
      guessesCount: row.guesses_count,
      guesses,
    };
  }
  const today = utcDateString(nowMs);
  return {
    dailyDate: row.daily_date,
    challengeNo: row.challenge_no,
    status: row.status,
    previousDay,
    startedAt: row.started_at,
    serverNow: nowMs,
    guessesCount: row.guesses_count,
    guesses,
    finishedAt: row.finished_at ?? nowMs,
    solveMs: row.solve_ms,
    rewardBase: row.reward_base,
    streak: displayedStreak(db, userId, today),
    code: dailyCode(secret, row.daily_date),
  };
}

export function getDailyStatus(
  db: SocialDb,
  userId: string,
  nowMs: number,
): DailyResult<DailyStatusResponse> {
  const secret = requireSecret();
  if (isErr(secret)) return secret;

  const today = utcDateString(nowMs);
  const run = db.transaction(() => {
    forfeitExpiredAttempts(db, userId, today);
    evaluateStreakFreeze(db, userId, today, nowMs);
    const todayRow = loadAttempt(db, userId, today);
    const dailyDate = today;
    const challengeNo = todayRow?.challenge_no ?? challengeNoForDate(today);
    const status = todayRow ? todayRow.status : "unplayed";
    const result =
      todayRow && todayRow.status !== "in_progress"
        ? {
            solveMs: todayRow.solve_ms,
            guessesCount: todayRow.guesses_count,
            rewardBase: todayRow.reward_base,
          }
        : null;
    const inventory = getInventory(db, userId, nowMs);
    return {
      dailyDate,
      challengeNo,
      status,
      nextResetAt: nextUtcMidnightMs(nowMs),
      serverNow: nowMs,
      streak: displayedStreak(db, userId, today),
      result,
      streakFreeze: inventory.streakFreeze,
      freezeNotice: inventory.freezeNotice,
    } satisfies DailyStatusResponse;
  });

  return { ok: true, data: run() };
}

export function startDaily(
  db: SocialDb,
  userId: string,
  nowMs: number,
): DailyResult<DailyStartResponse> {
  const secret = requireSecret();
  if (isErr(secret)) return secret;

  const today = utcDateString(nowMs);
  const run = db.transaction(() => {
    forfeitExpiredAttempts(db, userId, today);
    evaluateStreakFreeze(db, userId, today, nowMs);

    const challengeNo = challengeNoForDate(today);
    db.prepare(
      `INSERT INTO daily_attempts (user_id, daily_date, challenge_no, started_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT (user_id, daily_date) DO NOTHING`,
    ).run(userId, today, challengeNo, nowMs);

    const row = loadAttempt(db, userId, today);
    if (!row) return null;
    return startPayload(secret, row, false, nowMs, db, userId);
  });

  const data = run();
  if (!data) return { ok: false, status: 500, code: "invalid" };
  return { ok: true, data };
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

export function submitDailyGuess(
  db: SocialDb,
  userId: string,
  body: unknown,
  nowMs: number,
): DailyResult<DailyGuessContinue | DailyGuessSolved> {
  const secret = requireSecret();
  if (isErr(secret)) return secret;

  const raw = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  // Client-supplied solveMs / solve_ms is ignored; the server clock is authoritative.
  void raw.solveMs;
  void raw.solve_ms;

  const dailyDate = raw.dailyDate;
  if (!isDailyDateString(dailyDate)) {
    return { ok: false, status: 400, code: "invalid_guess" };
  }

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

  const today = utcDateString(nowMs);
  if (dailyDate > today) {
    return { ok: false, status: 400, code: "invalid_guess" };
  }

  const run = db.transaction(() => {
    forfeitExpiredAttempts(db, userId, today);
    if (dailyDate < today) {
      return { err: dailyExpiredErr(today) };
    }

    const row = loadAttempt(db, userId, dailyDate);
    if (!row) return { err: { ok: false, status: 409, code: "not_started" } as DailyErr };
    if (row.status !== "in_progress") {
      return {
        err: {
          ok: false,
          status: 409,
          code: "attempt_finished",
          attemptStatus: row.status,
        } as DailyErr,
      };
    }

    const code = dailyCode(secret, row.daily_date);
    const guesses = parseGuesses(row.guesses_json);
    const n = guesses.length + 1;

    if (kind === "line" && line) {
      const truth = getLine(code, line.axis, line.index);
      const scored = scoreLine(line.values, truth);
      const entry: DailyGuess = {
        n,
        kind: "line",
        axis: line.axis,
        index: line.index,
        values: line.values,
        gold: scored.gold,
        silver: scored.silver,
        at: nowMs,
      };
      guesses.push(entry);
      db.prepare(
        `UPDATE daily_attempts
            SET guesses_json = ?, guesses_count = ?
          WHERE user_id = ? AND daily_date = ? AND status = 'in_progress'`,
      ).run(JSON.stringify(guesses), guesses.length, userId, dailyDate);
      const data: DailyGuessContinue = {
        status: "in_progress",
        n,
        gold: scored.gold,
        silver: scored.silver,
        guessesCount: guesses.length,
      };
      return { data };
    }

    const correct = gridsEqual(grid!, code);
    const entry: DailyGuess = {
      n,
      kind: "solve",
      correct,
      at: nowMs,
      // Privacy: never persist the winning/secret grid on a correct solve.
      ...(correct ? {} : { grid: grid! }),
    };
    guesses.push(entry);

    if (!correct) {
      db.prepare(
        `UPDATE daily_attempts
            SET guesses_json = ?, guesses_count = ?
          WHERE user_id = ? AND daily_date = ? AND status = 'in_progress'`,
      ).run(JSON.stringify(guesses), guesses.length, userId, dailyDate);
      const data: DailyGuessContinue = {
        status: "in_progress",
        n,
        correct: false,
        guessesCount: guesses.length,
      };
      return { data };
    }

    const finishedAt = Math.max(nowMs, row.started_at);
    const solveMs = finishedAt - row.started_at;
    const updated = db
      .prepare(
        `UPDATE daily_attempts
            SET status = 'solved',
                finished_at = ?,
                solve_ms = ?,
                guesses_json = ?,
                guesses_count = ?,
                reward_base = ?
          WHERE user_id = ? AND daily_date = ? AND status = 'in_progress'`,
      )
      .run(
        finishedAt,
        solveMs,
        JSON.stringify(guesses),
        guesses.length,
        DAILY_REWARD_BASE,
        userId,
        dailyDate,
      );
    if (updated.changes !== 1) {
      const latest = loadAttempt(db, userId, dailyDate);
      return {
        err: {
          ok: false,
          status: 409,
          code: "attempt_finished",
          attemptStatus: latest?.status === "gave_up" ? "gave_up" : "solved",
        } as DailyErr,
      };
    }
    const streak = applySolveStreak(db, userId, dailyDate, finishedAt);
    const data: DailyGuessSolved = {
      status: "solved",
      n,
      guessesCount: guesses.length,
      solveMs,
      finishedAt,
      code,
      rewardBase: DAILY_REWARD_BASE,
      streak,
      guesses: publicGuesses(guesses),
    };
    return { data };
  });

  const outcome = run();
  if ("err" in outcome && outcome.err) return outcome.err;
  return { ok: true, data: outcome.data! };
}

export function giveUpDaily(
  db: SocialDb,
  userId: string,
  dailyDate: unknown,
  nowMs: number,
): DailyResult<DailyGiveUpResponse> {
  const secret = requireSecret();
  if (isErr(secret)) return secret;
  if (!isDailyDateString(dailyDate)) {
    return { ok: false, status: 400, code: "invalid" };
  }

  const today = utcDateString(nowMs);
  if (dailyDate > today) {
    return { ok: false, status: 400, code: "invalid_guess" };
  }
  const run = db.transaction(() => {
    forfeitExpiredAttempts(db, userId, today);
    if (dailyDate < today) {
      // Auto-forfeit already closed the row; do not reveal code or reset streak.
      return { err: dailyExpiredErr(today) };
    }

    const row = loadAttempt(db, userId, dailyDate);
    if (!row) return { err: { ok: false, status: 409, code: "not_started" } as DailyErr };
    if (row.status !== "in_progress") {
      return {
        err: {
          ok: false,
          status: 409,
          code: "attempt_finished",
          attemptStatus: row.status,
        } as DailyErr,
      };
    }
    const finishedAt = Math.max(nowMs, row.started_at);
    const updated = db
      .prepare(
        `UPDATE daily_attempts
            SET status = 'gave_up',
                finished_at = ?,
                solve_ms = NULL,
                reward_base = 0
          WHERE user_id = ? AND daily_date = ? AND status = 'in_progress'`,
      )
      .run(finishedAt, userId, dailyDate);
    if (updated.changes !== 1) {
      const latest = loadAttempt(db, userId, dailyDate);
      return {
        err: {
          ok: false,
          status: 409,
          code: "attempt_finished",
          attemptStatus: latest?.status === "solved" ? "solved" : "gave_up",
        } as DailyErr,
      };
    }
    const streak = applyGiveUpStreak(db, userId, finishedAt);
    const guesses = publicGuesses(parseGuesses(row.guesses_json));
    const data: DailyGiveUpResponse = {
      status: "gave_up",
      code: dailyCode(secret, dailyDate),
      guessesCount: row.guesses_count,
      rewardBase: 0,
      streak,
      guesses,
    };
    return { data };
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

const LISTED_SOLVERS_SQL = `
  SELECT a.user_id, u.handle, u.avatar_json, a.solve_ms, a.guesses_count, a.finished_at
    FROM daily_attempts a
    JOIN users u ON u.id = a.user_id
   WHERE a.daily_date = ?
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

function loadListedSolvers(
  db: SocialDb,
  dailyDate: string,
  viewerId: string,
  scope: DailyLeaderboardScope,
): SolverRow[] {
  if (scope === "friends") {
    return db
      .prepare(
        `${LISTED_SOLVERS_SQL}
           AND (a.user_id = ? OR a.user_id IN (
             SELECT CASE WHEN requester_id = ? THEN addressee_id ELSE requester_id END
               FROM friendships
              WHERE status = 'accepted' AND (requester_id = ? OR addressee_id = ?)
           ))
         ${ORDER_SQL}`,
      )
      .all(
        dailyDate,
        viewerId,
        viewerId,
        viewerId,
        viewerId,
        viewerId,
        viewerId,
      ) as SolverRow[];
  }
  return db
    .prepare(`${LISTED_SOLVERS_SQL} ${ORDER_SQL}`)
    .all(dailyDate, viewerId, viewerId) as SolverRow[];
}

export function getDailyLeaderboard(
  db: SocialDb,
  viewer: ViewerRow,
  scopeRaw: unknown,
  dateRaw: unknown,
  nowMs: number,
): DailyResult<DailyLeaderboardResponse> {
  const secret = requireSecret();
  if (isErr(secret)) return secret;

  const scope: DailyLeaderboardScope | null =
    scopeRaw == null || scopeRaw === ""
      ? "global"
      : scopeRaw === "global" || scopeRaw === "friends"
        ? scopeRaw
        : null;
  if (!scope) return { ok: false, status: 400, code: "invalid" };

  const today = utcDateString(nowMs);
  const dailyDate =
    dateRaw == null || dateRaw === ""
      ? today
      : isDailyDateString(dateRaw)
        ? dateRaw
        : null;
  if (!dailyDate) return { ok: false, status: 400, code: "invalid" };

  const listed = loadListedSolvers(db, dailyDate, viewer.id, scope);
  const totalSolvers = listed.length;
  const rows = listed.slice(0, DAILY_LEADERBOARD_TOP).map((row, i) => ({
    rank: i + 1,
    userId: row.user_id,
    handle: row.handle,
    avatar: parseAvatar(row.avatar_json),
    solveMs: row.solve_ms,
    guessesCount: row.guesses_count,
    isMe: row.user_id === viewer.id,
  }));

  const attempt = loadAttempt(db, viewer.id, dailyDate);
  const viewerHasHandle = viewer.handle != null && viewer.handle.length > 0;
  let me: DailyLeaderboardResponse["me"] = null;
  if (attempt && attempt.status === "solved" && attempt.solve_ms != null) {
    if (!viewerHasHandle) {
      me = {
        rank: null,
        solveMs: attempt.solve_ms,
        guessesCount: attempt.guesses_count,
        listed: false,
      };
    } else {
      const idx = listed.findIndex((row) => row.user_id === viewer.id);
      me = {
        rank: idx >= 0 ? idx + 1 : null,
        solveMs: attempt.solve_ms,
        guessesCount: attempt.guesses_count,
        listed: idx >= 0,
      };
    }
  }

  return {
    ok: true,
    data: {
      scope,
      dailyDate,
      challengeNo: challengeNoForDate(dailyDate),
      totalSolvers,
      rows,
      me,
      viewerHasHandle,
    },
  };
}
