/**
 * Issue #132 — Daily Challenge server (schema, code, attempts, leaderboard).
 */
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, describe, test } from "node:test";
import express from "express";
import {
  closeSocialDb,
  getSocialDb,
  migrateSocialDb,
  resetSocialDbForTests,
} from "../server/db/index.ts";
import {
  bootstrapAccount,
  findUserByToken,
  setHandle,
} from "../server/social/account.ts";
import {
  acceptFriendRequest,
  blockUser,
  sendFriendRequest,
} from "../server/social/friends.ts";
import {
  DAILY_EPOCH,
  addUtcDays,
  challengeNoForDate,
  generateDailyCode,
  getDailyCodeSecret,
  nextUtcMidnightMs,
  utcDateString,
} from "../server/daily/code.ts";
import {
  getDailyLeaderboard,
  getDailyStatus,
  giveUpDaily,
  startDaily,
  submitDailyGuess,
} from "../server/daily/service.ts";
import { mountDailyRoutes } from "../server/daily/routes.ts";
import { isValidCode } from "../server/game.ts";
import {
  buildShareGrid,
  buildShareText,
  formatSolveTime,
  guessShareSquares,
} from "../shared/daily.ts";
import type { Grid } from "../shared/types.ts";

const repoRoot = path.join(import.meta.dirname, "..");
const SECRET = "test-daily-secret-132";
const DAY = "2026-12-23";
const DAY_MS = Date.UTC(2026, 11, 23, 15, 0, 0);
const NEXT_DAY_MS = Date.UTC(2026, 11, 24, 0, 10, 0);

function tempDbPath(): string {
  return path.join(
    os.tmpdir(),
    `nine-lock-daily-${process.pid}-${Date.now()}-${Math.random()}.sqlite`,
  );
}

function makeUser(handle: string | null, now = DAY_MS) {
  const db = getSocialDb();
  const snap = bootstrapAccount(db, {});
  const user = findUserByToken(db, snap.deviceToken!)!;
  if (handle) {
    assert.equal(setHandle(db, user, handle, now).ok, true);
  }
  return {
    user: findUserByToken(db, snap.deviceToken!)!,
    token: snap.deviceToken!,
  };
}

function solveAttempt(userId: string, nowMs: number, dailyDate = utcDateString(nowMs)) {
  const started = startDaily(getSocialDb(), userId, nowMs);
  assert.equal(started.ok, true);
  if (!started.ok) throw new Error("start failed");
  const date = started.data.dailyDate;
  const code = generateDailyCode(SECRET, date);
  const solved = submitDailyGuess(
    getSocialDb(),
    userId,
    { dailyDate: date, kind: "solve", grid: code, solveMs: 1 },
    nowMs + 5_000,
  );
  assert.equal(solved.ok, true);
  if (!solved.ok || solved.data.status !== "solved") throw new Error("solve failed");
  return { date, code, solved: solved.data, dailyDate };
}

function listen(app: express.Express): Promise<{ server: Server; port: number }> {
  const server = createServer(app);
  return new Promise((resolve, reject) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        reject(new Error("no port"));
        return;
      }
      resolve({ server, port: addr.port });
    });
  });
}

beforeEach(() => {
  process.env.DAILY_CODE_SECRET = SECRET;
  resetSocialDbForTests(tempDbPath());
});

after(() => {
  closeSocialDb({ unlink: true });
});

describe("issue #132 schema", () => {
  test("daily tables and ix_daily_lb exist; no code/secret column", () => {
    const sql = readFileSync(path.join(repoRoot, "server/db/schema.sql"), "utf8");
    assert.match(sql, /CREATE TABLE IF NOT EXISTS daily_attempts/);
    assert.match(sql, /CREATE INDEX IF NOT EXISTS ix_daily_lb/);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS daily_streaks/);
    const db = getSocialDb();
    const tables = db
      .prepare(
        `SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'daily%' ORDER BY name`,
      )
      .all() as { name: string }[];
    assert.deepEqual(
      tables.map((t) => t.name),
      ["daily_archive_attempts", "daily_attempts", "daily_streaks"],
    );
    const indexes = db
      .prepare(
        `SELECT name FROM sqlite_master WHERE type='index' AND tbl_name LIKE 'daily%'`,
      )
      .all() as { name: string }[];
    assert.ok(indexes.some((i) => i.name === "ix_daily_lb"));
    const cols = db.prepare(`PRAGMA table_info(daily_attempts)`).all() as { name: string }[];
    assert.equal(
      cols.some((c) => /code|secret/i.test(c.name)),
      false,
      cols.map((c) => c.name).join(","),
    );
  });

  test("migrate is idempotent", () => {
    const db = getSocialDb();
    migrateSocialDb(db);
    migrateSocialDb(db);
    const n = db
      .prepare(
        `SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name='daily_attempts'`,
      )
      .get() as { n: number };
    assert.equal(n.n, 1);
  });
});

describe("issue #132 daily code", () => {
  test("epoch, UTC date, challenge #42 on 2026-12-23, next midnight", () => {
    assert.equal(DAILY_EPOCH, "2026-11-12");
    assert.equal(utcDateString(Date.UTC(2026, 11, 23, 23, 59, 59)), "2026-12-23");
    assert.equal(utcDateString(Date.UTC(2026, 11, 24, 0, 0, 0)), "2026-12-24");
    assert.equal(challengeNoForDate("2026-11-12"), 1);
    assert.equal(challengeNoForDate("2026-12-23"), 42);
    assert.equal(nextUtcMidnightMs("2026-12-23"), Date.UTC(2026, 11, 24));
    assert.equal(nextUtcMidnightMs(Date.UTC(2026, 11, 23, 15, 0, 0)), Date.UTC(2026, 11, 24));
    assert.equal(addUtcDays("2026-12-23", -1), "2026-12-22");
  });

  test("same secret+day is deterministic; days and secrets differ; valid 3×3", () => {
    const a = generateDailyCode(SECRET, DAY);
    const b = generateDailyCode(SECRET, DAY);
    assert.deepEqual(a, b);
    assert.equal(isValidCode(a), true);
    const otherDay = generateDailyCode(SECRET, "2026-12-24");
    assert.notDeepEqual(a, otherDay);
    const otherSecret = generateDailyCode("another-secret", DAY);
    assert.notDeepEqual(a, otherSecret);
  });

  test("two users receive the same code after they finish", () => {
    const a = makeUser("alice_d");
    const b = makeUser("bob_d");
    const sa = solveAttempt(a.user.id, DAY_MS);
    const sb = solveAttempt(b.user.id, DAY_MS + 1_000);
    assert.deepEqual(sa.solved.code, sb.solved.code);
    assert.deepEqual(sa.solved.code, generateDailyCode(SECRET, DAY));
  });

  test("missing or blank secret is null; never a default", () => {
    delete process.env.DAILY_CODE_SECRET;
    assert.equal(getDailyCodeSecret(), null);
    process.env.DAILY_CODE_SECRET = "   ";
    assert.equal(getDailyCodeSecret(), null);
    process.env.DAILY_CODE_SECRET = SECRET;
    assert.equal(getDailyCodeSecret(), SECRET);
  });
});

describe("issue #132 attempts", () => {
  test("status unplayed; start is idempotent and keeps started_at", () => {
    const { user } = makeUser("cara_d");
    const status = getDailyStatus(getSocialDb(), user.id, DAY_MS);
    assert.equal(status.ok, true);
    if (!status.ok) return;
    assert.equal(status.data.status, "unplayed");
    assert.equal(status.data.challengeNo, 42);
    assert.equal(status.data.dailyDate, DAY);
    assert.equal(status.data.result, null);

    const first = startDaily(getSocialDb(), user.id, DAY_MS);
    assert.equal(first.ok, true);
    if (!first.ok) return;
    assert.equal(first.data.status, "in_progress");
    assert.equal("code" in first.data, false);
    const startedAt = first.data.startedAt;
    const second = startDaily(getSocialDb(), user.id, DAY_MS + 9_000);
    assert.equal(second.ok, true);
    if (!second.ok) return;
    assert.equal(second.data.startedAt, startedAt);
    assert.equal(JSON.stringify(second.data).includes('"code"'), false);
  });

  test("resume after guesses returns the same started_at and history", () => {
    const { user } = makeUser("drew_d");
    const start = startDaily(getSocialDb(), user.id, DAY_MS);
    assert.equal(start.ok, true);
    if (!start.ok) return;
    const code = generateDailyCode(SECRET, DAY);
    const guess = submitDailyGuess(
      getSocialDb(),
      user.id,
      { dailyDate: DAY, kind: "line", axis: "row", index: 0, values: [1, 2, 3] },
      DAY_MS + 1_000,
    );
    assert.equal(guess.ok, true);
    if (!guess.ok) return;
    assert.equal(guess.data.status, "in_progress");
    assert.equal(JSON.stringify(guess.data).includes('"code"'), false);
    const resumed = startDaily(getSocialDb(), user.id, DAY_MS + 20_000);
    assert.equal(resumed.ok, true);
    if (!resumed.ok) return;
    assert.equal(resumed.data.startedAt, start.data.startedAt);
    assert.equal(resumed.data.guessesCount, 1);
    assert.equal(resumed.data.guesses.length, 1);
    assert.equal("code" in resumed.data, false);
    void code;
  });

  test("previous-day in_progress is auto-forfeited; start today with previousDay false", () => {
    const { user } = makeUser("erin_d");
    const start = startDaily(getSocialDb(), user.id, DAY_MS);
    assert.equal(start.ok, true);
    const later = startDaily(getSocialDb(), user.id, NEXT_DAY_MS);
    assert.equal(later.ok, true);
    if (!later.ok) return;
    assert.equal(later.data.previousDay, false);
    assert.equal(later.data.dailyDate, "2026-12-24");
    const yday = getSocialDb()
      .prepare(`SELECT status FROM daily_attempts WHERE user_id = ? AND daily_date = ?`)
      .get(user.id, DAY) as { status: string };
    assert.equal(yday.status, "gave_up");

    const status = getDailyStatus(getSocialDb(), user.id, NEXT_DAY_MS);
    assert.equal(status.ok, true);
    if (!status.ok) return;
    assert.equal(status.data.dailyDate, "2026-12-24");
    assert.ok(status.data.status === "unplayed" || status.data.status === "in_progress");
  });

  test("server solve_ms ignores client solveMs and uses finished_at - started_at", () => {
    const { user } = makeUser("finn_d");
    const start = startDaily(getSocialDb(), user.id, DAY_MS);
    assert.equal(start.ok, true);
    if (!start.ok) return;
    const code = generateDailyCode(SECRET, DAY);
    const finishAt = DAY_MS + 161_000;
    const solved = submitDailyGuess(
      getSocialDb(),
      user.id,
      {
        dailyDate: DAY,
        kind: "solve",
        grid: code,
        solveMs: 12,
        solve_ms: 12,
      },
      finishAt,
    );
    assert.equal(solved.ok, true);
    if (!solved.ok || solved.data.status !== "solved") return;
    assert.equal(solved.data.solveMs, 161_000);
    assert.equal(solved.data.finishedAt, finishAt);
    assert.equal(solved.data.rewardBase, 15);
    assert.deepEqual(solved.data.code, code);
    const row = getSocialDb()
      .prepare(`SELECT solve_ms, reward_base, started_at FROM daily_attempts WHERE user_id = ?`)
      .get(user.id) as { solve_ms: number; reward_base: number; started_at: number };
    assert.equal(row.solve_ms, finishAt - row.started_at);
    assert.equal(row.reward_base, 15);
  });

  test("wrong solve is counted and stays in_progress; invalid_guess is not counted", () => {
    const { user } = makeUser("gina_d");
    startDaily(getSocialDb(), user.id, DAY_MS);
    const code = generateDailyCode(SECRET, DAY);
    const wrongGrid: Grid = [
      [code[0][1], code[0][0], code[0][2]],
      [code[1][0], code[1][1], code[1][2]],
      [code[2][0], code[2][1], code[2][2]],
    ];
    const wrong = submitDailyGuess(
      getSocialDb(),
      user.id,
      { dailyDate: DAY, kind: "solve", grid: wrongGrid },
      DAY_MS + 2_000,
    );
    assert.equal(wrong.ok, true);
    if (!wrong.ok) return;
    assert.equal(wrong.data.status, "in_progress");
    if (wrong.data.status === "in_progress") {
      assert.equal(wrong.data.correct, false);
      assert.equal(wrong.data.guessesCount, 1);
    }
    const invalid = submitDailyGuess(
      getSocialDb(),
      user.id,
      { dailyDate: DAY, kind: "line", axis: "row", index: 0, values: [1, 1, 2] },
      DAY_MS + 3_000,
    );
    assert.equal(invalid.ok, false);
    if (invalid.ok) return;
    assert.equal(invalid.status, 400);
    assert.equal(invalid.code, "invalid_guess");
    const row = getSocialDb()
      .prepare(`SELECT status, guesses_count FROM daily_attempts WHERE user_id = ?`)
      .get(user.id) as { status: string; guesses_count: number };
    assert.equal(row.status, "in_progress");
    assert.equal(row.guesses_count, 1);
  });

  test("guess after finish is 409; guess before start is 409 not_started", () => {
    const { user } = makeUser("hank_d");
    const missing = submitDailyGuess(
      getSocialDb(),
      user.id,
      { dailyDate: DAY, kind: "solve", grid: generateDailyCode(SECRET, DAY) },
      DAY_MS,
    );
    assert.equal(missing.ok, false);
    if (!missing.ok) {
      assert.equal(missing.status, 409);
      assert.equal(missing.code, "not_started");
    }
    solveAttempt(user.id, DAY_MS);
    const again = submitDailyGuess(
      getSocialDb(),
      user.id,
      { dailyDate: DAY, kind: "line", axis: "row", index: 0, values: [1, 2, 3] },
      DAY_MS + 8_000,
    );
    assert.equal(again.ok, false);
    if (!again.ok) {
      assert.equal(again.status, 409);
      assert.equal(again.code, "attempt_finished");
      assert.equal(again.attemptStatus, "solved");
    }
    const restart = startDaily(getSocialDb(), user.id, DAY_MS + 9_000);
    assert.equal(restart.ok, true);
    if (!restart.ok) return;
    assert.equal(restart.data.status, "solved");
    assert.ok("code" in restart.data);
  });

  test("give-up resets streak to 0, reward 0, reveals code", () => {
    const { user } = makeUser("iris_d");
    solveAttempt(user.id, Date.UTC(2026, 11, 22, 12, 0, 0));
    startDaily(getSocialDb(), user.id, DAY_MS);
    const gave = giveUpDaily(getSocialDb(), user.id, DAY, DAY_MS + 4_000);
    assert.equal(gave.ok, true);
    if (!gave.ok) return;
    assert.equal(gave.data.status, "gave_up");
    assert.equal(gave.data.rewardBase, 0);
    assert.equal(gave.data.streak.current, 0);
    assert.deepEqual(gave.data.code, generateDailyCode(SECRET, DAY));
    const row = getSocialDb()
      .prepare(
        `SELECT status, solve_ms, reward_base FROM daily_attempts WHERE user_id = ? AND daily_date = ?`,
      )
      .get(user.id, DAY) as { status: string; solve_ms: number | null; reward_base: number };
    assert.equal(row.status, "gave_up");
    assert.equal(row.solve_ms, null);
    assert.equal(row.reward_base, 0);
    const status = getDailyStatus(getSocialDb(), user.id, DAY_MS + 5_000);
    assert.equal(status.ok, true);
    if (!status.ok) return;
    assert.equal(status.data.status, "gave_up");
    assert.equal(status.data.streak.current, 0);
  });

  test("solve after UTC midnight auto-forfeits yesterday and rejects expired guess", () => {
    const { user } = makeUser("jade_d");
    const startAt = Date.UTC(2026, 11, 23, 23, 50, 0);
    startDaily(getSocialDb(), user.id, startAt);
    const code = generateDailyCode(SECRET, DAY);
    const finishAt = Date.UTC(2026, 11, 24, 0, 10, 0);
    const expired = submitDailyGuess(
      getSocialDb(),
      user.id,
      { dailyDate: DAY, kind: "solve", grid: code },
      finishAt,
    );
    assert.equal(expired.ok, false);
    if (expired.ok) return;
    assert.equal(expired.code, "daily_expired");
    const row = getSocialDb()
      .prepare(`SELECT daily_date, status FROM daily_attempts WHERE user_id = ? AND daily_date = ?`)
      .get(user.id, DAY) as { daily_date: string; status: string };
    assert.equal(row.status, "gave_up");
    const next = startDaily(getSocialDb(), user.id, finishAt + 1_000);
    assert.equal(next.ok, true);
    if (!next.ok) return;
    assert.equal(next.data.dailyDate, "2026-12-24");
    assert.equal(next.data.previousDay, false);
    assert.equal(next.data.status, "in_progress");
  });
});

describe("issue #132 streaks", () => {
  test("consecutive solves increment; missed day or give-up restarts at 1; display stale as 0", () => {
    const { user } = makeUser("kyle_d");
    solveAttempt(user.id, Date.UTC(2026, 11, 21, 12, 0, 0));
    let status = getDailyStatus(getSocialDb(), user.id, Date.UTC(2026, 11, 21, 18, 0, 0));
    assert.equal(status.ok && status.data.streak.current, 1);

    solveAttempt(user.id, Date.UTC(2026, 11, 22, 12, 0, 0));
    status = getDailyStatus(getSocialDb(), user.id, Date.UTC(2026, 11, 22, 18, 0, 0));
    assert.equal(status.ok && status.data.streak.current, 2);
    assert.equal(status.ok && status.data.streak.best, 2);

    // Displayed streak stays 2 on the next unplayed day (yesterday solved).
    status = getDailyStatus(getSocialDb(), user.id, Date.UTC(2026, 11, 23, 8, 0, 0));
    assert.equal(status.ok && status.data.streak.current, 2);

    // Skip the 23rd entirely: on the 24th the displayed streak is 0.
    status = getDailyStatus(getSocialDb(), user.id, Date.UTC(2026, 11, 24, 8, 0, 0));
    assert.equal(status.ok && status.data.streak.current, 0);
    assert.equal(status.ok && status.data.streak.best, 2);

    solveAttempt(user.id, Date.UTC(2026, 11, 24, 12, 0, 0));
    status = getDailyStatus(getSocialDb(), user.id, Date.UTC(2026, 11, 24, 18, 0, 0));
    assert.equal(status.ok && status.data.streak.current, 1);
    assert.equal(status.ok && status.data.streak.best, 2);
  });

  test("solving the same daily_date twice does not change streak (idempotent row)", () => {
    const { user } = makeUser("lana_d");
    solveAttempt(user.id, DAY_MS);
    const again = startDaily(getSocialDb(), user.id, DAY_MS + 10_000);
    assert.equal(again.ok, true);
    if (!again.ok) return;
    assert.equal(again.data.status, "solved");
    const streak = getSocialDb()
      .prepare(`SELECT current_streak FROM daily_streaks WHERE user_id = ?`)
      .get(user.id) as { current_streak: number };
    assert.equal(streak.current_streak, 1);
  });
});

describe("issue #132 leaderboard", () => {
  test("global order uses solve_ms, then guesses, then finished_at", () => {
    const a = makeUser("aaa_lb");
    const b = makeUser("bbb_lb");
    const c = makeUser("ccc_lb");
    const db = getSocialDb();
    for (const u of [a, b, c]) {
      db.prepare(
        `INSERT INTO daily_attempts (user_id, daily_date, challenge_no, started_at) VALUES (?, ?, 42, ?)`,
      ).run(u.user.id, DAY, DAY_MS);
    }
    // Same time 60s: fewer guesses wins; then earlier finished_at.
    db.prepare(
      `UPDATE daily_attempts SET status='solved', finished_at=?, solve_ms=60000, guesses_count=3, reward_base=15 WHERE user_id=?`,
    ).run(DAY_MS + 60_000, a.user.id);
    db.prepare(
      `UPDATE daily_attempts SET status='solved', finished_at=?, solve_ms=60000, guesses_count=3, reward_base=15 WHERE user_id=?`,
    ).run(DAY_MS + 65_000, b.user.id);
    db.prepare(
      `UPDATE daily_attempts SET status='solved', finished_at=?, solve_ms=60000, guesses_count=4, reward_base=15 WHERE user_id=?`,
    ).run(DAY_MS + 60_000, c.user.id);

    const board = getDailyLeaderboard(
      db,
      { id: a.user.id, handle: a.user.handle },
      "global",
      DAY,
      DAY_MS + 70_000,
    );
    assert.equal(board.ok, true);
    if (!board.ok) return;
    assert.deepEqual(
      board.data.rows.map((r) => r.handle),
      ["aaa_lb", "bbb_lb", "ccc_lb"],
    );
    assert.equal(board.data.rows[0]!.rank, 1);
    assert.equal(board.data.me?.rank, 1);
    assert.equal(board.data.me?.listed, true);
  });

  test("friends tab lists accepted friends + me; pending excluded", () => {
    const me = makeUser("me_lb");
    const friend = makeUser("fr_lb");
    const pending = makeUser("pd_lb");
    const db = getSocialDb();
    const req = sendFriendRequest(db, me.user, { handle: "fr_lb" }, DAY_MS);
    assert.equal(req.ok, true);
    if (!req.ok) return;
    assert.equal(acceptFriendRequest(db, friend.user, req.friendshipId, DAY_MS).ok, true);
    const pendingReq = sendFriendRequest(db, me.user, { handle: "pd_lb" }, DAY_MS);
    assert.equal(pendingReq.ok, true);

    solveAttempt(me.user.id, DAY_MS);
    solveAttempt(friend.user.id, DAY_MS + 100);
    solveAttempt(pending.user.id, DAY_MS + 200);

    const board = getDailyLeaderboard(
      db,
      { id: me.user.id, handle: me.user.handle },
      "friends",
      DAY,
      DAY_MS + 10_000,
    );
    assert.equal(board.ok, true);
    if (!board.ok) return;
    assert.deepEqual(
      board.data.rows.map((r) => r.handle).sort(),
      ["fr_lb", "me_lb"],
    );
    assert.equal(
      board.data.rows.some((r) => r.handle === "pd_lb"),
      false,
    );
  });

  test("blocked players are excluded either way; guests are unlisted", () => {
    const me = makeUser("viewer_lb");
    const blocked = makeUser("block_lb");
    const guest = makeUser(null);
    const db = getSocialDb();
    assert.equal(blockUser(db, me.user, blocked.user.id, DAY_MS).ok, true);
    solveAttempt(me.user.id, DAY_MS);
    solveAttempt(blocked.user.id, DAY_MS + 50);
    const guestSolve = solveAttempt(guest.user.id, DAY_MS + 10);

    const board = getDailyLeaderboard(
      db,
      { id: me.user.id, handle: me.user.handle },
      "global",
      DAY,
      DAY_MS + 10_000,
    );
    assert.equal(board.ok, true);
    if (!board.ok) return;
    assert.deepEqual(
      board.data.rows.map((r) => r.handle),
      ["viewer_lb"],
    );
    assert.equal(
      board.data.rows.some((r) => r.userId === guest.user.id),
      false,
    );
    const raw = JSON.stringify(board.data);
    assert.equal(raw.includes("token_hash"), false);
    assert.equal(raw.includes(guest.user.id), false);

    const guestBoard = getDailyLeaderboard(
      db,
      { id: guest.user.id, handle: null },
      "global",
      DAY,
      DAY_MS + 10_000,
    );
    assert.equal(guestBoard.ok, true);
    if (!guestBoard.ok) return;
    assert.equal(guestBoard.data.viewerHasHandle, false);
    assert.equal(guestBoard.data.me?.listed, false);
    assert.equal(guestBoard.data.me?.solveMs, guestSolve.solved.solveMs);
    assert.equal(
      guestBoard.data.rows.some((r) => r.userId === guest.user.id),
      false,
    );
  });

  test("Top 50 plus pinned me when rank is outside the first page", () => {
    const db = getSocialDb();
    const viewer = makeUser("pin_me");
    const ids: string[] = [];
    for (let i = 0; i < 51; i++) {
      const handle = `p${String(i).padStart(2, "0")}_lb`;
      const u = makeUser(handle);
      ids.push(u.user.id);
      db.prepare(
        `INSERT INTO daily_attempts (user_id, daily_date, challenge_no, started_at) VALUES (?, ?, 42, ?)`,
      ).run(u.user.id, DAY, DAY_MS);
      db.prepare(
        `UPDATE daily_attempts SET status='solved', finished_at=?, solve_ms=?, guesses_count=3, reward_base=15 WHERE user_id=?`,
      ).run(DAY_MS + 10_000 + i, 10_000 + i, u.user.id);
    }
    db.prepare(
      `INSERT INTO daily_attempts (user_id, daily_date, challenge_no, started_at) VALUES (?, ?, 42, ?)`,
    ).run(viewer.user.id, DAY, DAY_MS);
    db.prepare(
      `UPDATE daily_attempts SET status='solved', finished_at=?, solve_ms=?, guesses_count=9, reward_base=15 WHERE user_id=?`,
    ).run(DAY_MS + 90_000, 90_000, viewer.user.id);

    const board = getDailyLeaderboard(
      db,
      { id: viewer.user.id, handle: viewer.user.handle },
      "global",
      DAY,
      DAY_MS + 100_000,
    );
    assert.equal(board.ok, true);
    if (!board.ok) return;
    assert.equal(board.data.rows.length, 50);
    assert.equal(board.data.totalSolvers, 52);
    assert.equal(board.data.me?.rank, 52);
    assert.equal(board.data.me?.listed, true);
    assert.equal(
      board.data.rows.some((r) => r.isMe),
      false,
    );
    void ids;
  });

  test("invalid scope or date returns invalid", () => {
    const me = makeUser("val_lb");
    const badScope = getDailyLeaderboard(
      getSocialDb(),
      { id: me.user.id, handle: me.user.handle },
      "weekly",
      DAY,
      DAY_MS,
    );
    assert.equal(badScope.ok, false);
    if (!badScope.ok) assert.equal(badScope.code, "invalid");
    const badDate = getDailyLeaderboard(
      getSocialDb(),
      { id: me.user.id, handle: me.user.handle },
      "global",
      "23.12.2026",
      DAY_MS,
    );
    assert.equal(badDate.ok, false);
    if (!badDate.ok) assert.equal(badDate.code, "invalid");
  });
});

describe("issue #132 missing secret and HTTP routes", () => {
  test("service returns 503 unavailable when secret is missing", () => {
    delete process.env.DAILY_CODE_SECRET;
    const { user } = makeUser("sec_d");
    const status = getDailyStatus(getSocialDb(), user.id, DAY_MS);
    assert.equal(status.ok, false);
    if (!status.ok) {
      assert.equal(status.status, 503);
      assert.equal(status.code, "unavailable");
    }
    const start = startDaily(getSocialDb(), user.id, DAY_MS);
    assert.equal(start.ok, false);
    if (!start.ok) assert.equal(start.status, 503);
  });

  test("HTTP routes require auth, 503 without secret, and hide code while in progress", async () => {
    const app = express();
    app.use(express.json());
    mountDailyRoutes(app);
    const { server, port } = await listen(app);
    const base = `http://127.0.0.1:${port}`;
    try {
      const unauth = await fetch(`${base}/api/daily/status`);
      assert.equal(unauth.status, 401);
      assert.equal(((await unauth.json()) as { code: string }).code, "unauthorized");

      const { token } = makeUser("http_d");
      delete process.env.DAILY_CODE_SECRET;
      const down = await fetch(`${base}/api/daily/status`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(down.status, 503);
      assert.equal(((await down.json()) as { code: string }).code, "unavailable");

      process.env.DAILY_CODE_SECRET = SECRET;
      const started = await fetch(`${base}/api/daily/start`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: "{}",
      });
      assert.equal(started.status, 200);
      const startBody = (await started.json()) as Record<string, unknown>;
      assert.equal(startBody.status, "in_progress");
      assert.equal("code" in startBody, false);
      const raw = JSON.stringify(startBody);
      assert.equal(raw.includes('"code"'), false);

      const bad = await fetch(`${base}/api/daily/guess`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          dailyDate: startBody.dailyDate,
          kind: "line",
          axis: "row",
          index: 0,
          values: [1, 1, 2],
        }),
      });
      assert.equal(bad.status, 400);
      assert.equal(((await bad.json()) as { code: string }).code, "invalid_guess");
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
  });
});

describe("issue #132 share text", () => {
  test("formatSolveTime uses mm:ss and h:mm:ss", () => {
    assert.equal(formatSolveTime(161_000), "02:41");
    assert.equal(formatSolveTime(3_661_000), "1:01:01");
  });

  test("share grid never leaks guess digits or the secret code", () => {
    const guesses = [
      {
        n: 1,
        kind: "line" as const,
        axis: "row" as const,
        index: 0,
        values: [1, 2, 3] as [number, number, number],
        gold: 1,
        silver: 1,
      },
      {
        n: 2,
        kind: "solve" as const,
        grid: [
          [4, 5, 6],
          [7, 8, 9],
          [1, 2, 3],
        ] as Grid,
        correct: false,
      },
      {
        n: 3,
        kind: "solve" as const,
        grid: [
          [9, 8, 7],
          [6, 5, 4],
          [3, 2, 1],
        ] as Grid,
        correct: true,
      },
    ];
    assert.equal(guessShareSquares(guesses[0]!), "🟨⬜⬛");
    assert.equal(guessShareSquares(guesses[1]!), "❌");
    assert.equal(guessShareSquares(guesses[2]!), "🟨🟨🟨");
    const text = buildShareText({
      challengeNo: 42,
      status: "solved",
      guesses,
      solveMs: 161_000,
      streakCurrent: 4,
      locale: "en",
    });
    const grid = buildShareGrid(guesses);
    assert.equal(/\d/.test(grid), false);
    assert.match(text, /Daily Challenge #42/);
    assert.match(text, /Solved in 02:41 · 3 guesses/);
    assert.match(text, /🔥 Streak: 4/);
    assert.equal(text.includes("123"), false);
    assert.equal(text.includes("456"), false);
    assert.equal(text.includes("[1,2,3]"), false);
    const he = buildShareText({
      challengeNo: 42,
      status: "gave_up",
      guesses: guesses.slice(0, 2),
      locale: "he",
    });
    assert.match(he, /אתגר יומי #42/);
    assert.match(he, /הניסיון הסתיים בלי פתרון · 2 ניחושים/);
    assert.equal(he.includes("🔥"), false);
  });
});
