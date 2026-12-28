import type { SocialDb } from "../db/index.js";
import type { Axis, Grid, LineValues } from "../../shared/types.js";
import type {
  DailyGiveUpResponse,
  DailyGuess,
  DailyGuessContinue,
  DailyGuessSolved,
  DailyStartResponse,
  DailyStreakView,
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
  utcDateString,
} from "./code.js";
import { consumeItem } from "../shop/consumables.js";
import { publicGuesses, type DailyErr, type DailyResult } from "./service.js";

type ArchiveRow = {
  user_id: string;
  daily_date: string;
  challenge_no: number;
  status: "in_progress" | "solved" | "gave_up";
  started_at: number;
  finished_at: number | null;
  solve_ms: number | null;
  guesses_count: number;
  guesses_json: string;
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

function loadArchive(
  db: SocialDb,
  userId: string,
  dailyDate: string,
): ArchiveRow | undefined {
  return db
    .prepare(
      `SELECT user_id, daily_date, challenge_no, status, started_at, finished_at,
              solve_ms, guesses_count, guesses_json
         FROM daily_archive_attempts WHERE user_id = ? AND daily_date = ?`,
    )
    .get(userId, dailyDate) as ArchiveRow | undefined;
}

function zeroStreak(): DailyStreakView {
  return { current: 0, best: 0 };
}

function archivePayload(
  secret: string,
  row: ArchiveRow,
  nowMs: number,
): DailyStartResponse {
  const guesses = publicGuesses(parseGuesses(row.guesses_json));
  if (row.status === "in_progress") {
    return {
      dailyDate: row.daily_date,
      challengeNo: row.challenge_no,
      status: "in_progress",
      previousDay: true,
      startedAt: row.started_at,
      serverNow: nowMs,
      guessesCount: row.guesses_count,
      guesses,
    };
  }
  return {
    dailyDate: row.daily_date,
    challengeNo: row.challenge_no,
    status: row.status,
    previousDay: true,
    startedAt: row.started_at,
    serverNow: nowMs,
    guessesCount: row.guesses_count,
    guesses,
    finishedAt: row.finished_at ?? nowMs,
    solveMs: row.solve_ms,
    rewardBase: 0,
    streak: zeroStreak(),
    code: generateDailyCode(secret, row.daily_date),
  };
}

export type ArchiveListState =
  | "unplayed"
  | "in_progress"
  | "solved"
  | "gave_up"
  /** Official Daily auto-forfeit / manual give-up — still unlockable with a ticket. */
  | "incomplete"
  /** Official Daily solved — shown as Solved; still unlockable as a fresh archive run. */
  | "official_solved";

/** List of last 30 UTC days before today with archive + official Daily state. */
export function listArchiveDates(
  db: SocialDb,
  userId: string,
  nowMs: number,
): {
  date: string;
  challengeNo: number;
  state: ArchiveListState;
}[] {
  const today = utcDateString(nowMs);
  const out: {
    date: string;
    challengeNo: number;
    state: ArchiveListState;
  }[] = [];
  const officialStmt = db.prepare(
    `SELECT status FROM daily_attempts WHERE user_id = ? AND daily_date = ?`,
  );
  for (let i = 1; i <= 30; i++) {
    const date = addUtcDays(today, -i);
    const row = loadArchive(db, userId, date);
    if (row) {
      out.push({
        date,
        challengeNo: challengeNoForDate(date),
        state: row.status,
      });
      continue;
    }
    const official = officialStmt.get(userId, date) as { status: string } | undefined;
    let state: ArchiveListState = "unplayed";
    if (official?.status === "gave_up") state = "incomplete";
    else if (official?.status === "solved") state = "official_solved";
    out.push({
      date,
      challengeNo: challengeNoForDate(date),
      state,
    });
  }
  return out;
}

export function startArchive(
  db: SocialDb,
  userId: string,
  dateRaw: unknown,
  nowMs: number,
): DailyResult<DailyStartResponse & { archive: true }> {
  const secret = requireSecret();
  if (isErr(secret)) return secret;
  if (!isDailyDateString(dateRaw)) {
    return { ok: false, status: 400, code: "ARCHIVE_DATE_INVALID" };
  }
  const date = dateRaw;
  const today = utcDateString(nowMs);
  const oldest = addUtcDays(today, -30);
  if (date >= today || date < oldest) {
    return { ok: false, status: 400, code: "ARCHIVE_DATE_INVALID" };
  }

  const run = db.transaction(() => {
    const existing = loadArchive(db, userId, date);
    if (existing) {
      return {
        data: { ...archivePayload(secret, existing, nowMs), archive: true as const },
      };
    }
    // Official Daily solved dates replay for free — never consume an Archive Ticket.
    const official = db
      .prepare(`SELECT status FROM daily_attempts WHERE user_id = ? AND daily_date = ?`)
      .get(userId, date) as { status: string } | undefined;
    const freeReplay = official?.status === "solved";
    if (!freeReplay) {
      if (!consumeItem(db, userId, "archive_ticket", nowMs, `archive:${date}`)) {
        return { err: { ok: false, status: 400, code: "NO_TICKETS_LEFT" } as DailyErr };
      }
    }
    const challengeNo = challengeNoForDate(date);
    db.prepare(
      `INSERT INTO daily_archive_attempts
         (user_id, daily_date, challenge_no, started_at)
       VALUES (?, ?, ?, ?)`,
    ).run(userId, date, challengeNo, nowMs);
    const row = loadArchive(db, userId, date);
    if (!row) {
      return { err: { ok: false, status: 500, code: "invalid" } as DailyErr };
    }
    return {
      data: { ...archivePayload(secret, row, nowMs), archive: true as const },
    };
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

export function submitArchiveGuess(
  db: SocialDb,
  userId: string,
  body: unknown,
  nowMs: number,
): DailyResult<DailyGuessContinue | (DailyGuessSolved & { rewardBase: 0 })> {
  const secret = requireSecret();
  if (isErr(secret)) return secret;
  const raw = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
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

  const run = db.transaction(() => {
    const row = loadArchive(db, userId, dailyDate);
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
    const code = generateDailyCode(secret, row.daily_date);
    const guesses = parseGuesses(row.guesses_json);
    const n = guesses.length + 1;

    if (kind === "line" && line) {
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
        `UPDATE daily_archive_attempts
            SET guesses_json = ?, guesses_count = ?
          WHERE user_id = ? AND daily_date = ? AND status = 'in_progress'`,
      ).run(JSON.stringify(guesses), guesses.length, userId, dailyDate);
      return {
        data: {
          status: "in_progress" as const,
          n,
          gold: scored.gold,
          silver: scored.silver,
          guessesCount: guesses.length,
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
      db.prepare(
        `UPDATE daily_archive_attempts
            SET guesses_json = ?, guesses_count = ?
          WHERE user_id = ? AND daily_date = ? AND status = 'in_progress'`,
      ).run(JSON.stringify(guesses), guesses.length, userId, dailyDate);
      return {
        data: {
          status: "in_progress" as const,
          n,
          correct: false as const,
          guessesCount: guesses.length,
        },
      };
    }

    const finishedAt = Math.max(nowMs, row.started_at);
    const solveMs = finishedAt - row.started_at;
    db.prepare(
      `UPDATE daily_archive_attempts
          SET status = 'solved',
              finished_at = ?,
              solve_ms = ?,
              guesses_json = ?,
              guesses_count = ?
        WHERE user_id = ? AND daily_date = ? AND status = 'in_progress'`,
    ).run(finishedAt, solveMs, JSON.stringify(guesses), guesses.length, userId, dailyDate);

    return {
      data: {
        status: "solved" as const,
        n,
        guessesCount: guesses.length,
        solveMs,
        finishedAt,
        code,
        rewardBase: 0 as const,
        streak: zeroStreak(),
        guesses: publicGuesses(guesses),
      },
    };
  });

  const outcome = run();
  if ("err" in outcome && outcome.err) return outcome.err;
  return { ok: true, data: outcome.data! };
}

export function giveUpArchive(
  db: SocialDb,
  userId: string,
  dailyDate: unknown,
  nowMs: number,
): DailyResult<DailyGiveUpResponse & { rewardBase: 0 }> {
  const secret = requireSecret();
  if (isErr(secret)) return secret;
  if (!isDailyDateString(dailyDate)) {
    return { ok: false, status: 400, code: "invalid" };
  }

  const run = db.transaction(() => {
    const row = loadArchive(db, userId, dailyDate);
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
    db.prepare(
      `UPDATE daily_archive_attempts
          SET status = 'gave_up', finished_at = ?, solve_ms = NULL
        WHERE user_id = ? AND daily_date = ? AND status = 'in_progress'`,
    ).run(finishedAt, userId, dailyDate);
    return {
      data: {
        status: "gave_up" as const,
        code: generateDailyCode(secret, dailyDate),
        guessesCount: row.guesses_count,
        rewardBase: 0 as const,
        streak: zeroStreak(),
        guesses: publicGuesses(parseGuesses(row.guesses_json)),
      },
    };
  });

  const outcome = run();
  if ("err" in outcome && outcome.err) return outcome.err;
  return { ok: true, data: outcome.data! };
}
