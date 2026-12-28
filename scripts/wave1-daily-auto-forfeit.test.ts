/**
 * Wave 1 addition — Daily Challenge midnight UTC auto-forfeit (AC1–8).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, describe, test } from "node:test";
import {
  closeSocialDb,
  getSocialDb,
  resetSocialDbForTests,
} from "../server/db/index.ts";
import {
  bootstrapAccount,
  findUserByToken,
} from "../server/social/account.ts";
import { generateDailyCode, utcDateString } from "../server/daily/code.ts";
import {
  forfeitExpiredAttempts,
  getDailyStatus,
  giveUpDaily,
  startDaily,
  submitDailyGuess,
} from "../server/daily/service.ts";
import { listArchiveDates, startArchive } from "../server/daily/archive.ts";
import { buyConsumable, getInventory } from "../server/shop/consumables.ts";

const SECRET = "test-wave1-auto-forfeit";
const repoRoot = path.join(import.meta.dirname, "..");

function tempDbPath(): string {
  return path.join(
    os.tmpdir(),
    `nine-lock-wave1-forfeit-${process.pid}-${Date.now()}-${Math.random()}.sqlite`,
  );
}

function makeUser() {
  const db = getSocialDb();
  const snap = bootstrapAccount(db, {});
  return findUserByToken(db, snap.deviceToken!)!;
}

beforeEach(() => {
  process.env.DAILY_CODE_SECRET = SECRET;
  resetSocialDbForTests(tempDbPath());
});

after(() => closeSocialDb({ unlink: true }));

describe("wave1 daily auto-forfeit", () => {
  test("AC1/2: status and start forfeit yesterday in_progress; previousDay always false", () => {
    const user = makeUser();
    const db = getSocialDb();
    const mon = Date.UTC(2026, 11, 21, 15, 0, 0);
    const tue = Date.UTC(2026, 11, 22, 0, 10, 0);
    const start = startDaily(db, user.id, mon);
    assert.equal(start.ok, true);
    if (!start.ok) throw new Error("start");
    assert.equal(start.data.previousDay, false);
    assert.equal(start.data.status, "in_progress");

    const status = getDailyStatus(db, user.id, tue);
    assert.equal(status.ok, true);
    if (!status.ok) throw new Error("status");
    assert.equal(status.data.dailyDate, "2026-12-22");
    assert.equal(status.data.status, "unplayed");

    const yday = db
      .prepare(
        `SELECT status, reward_base, solve_ms FROM daily_attempts WHERE user_id = ? AND daily_date = ?`,
      )
      .get(user.id, "2026-12-21") as {
      status: string;
      reward_base: number;
      solve_ms: number | null;
    };
    assert.equal(yday.status, "gave_up");
    assert.equal(yday.reward_base, 0);
    assert.equal(yday.solve_ms, null);

    const todayStart = startDaily(db, user.id, tue);
    assert.equal(todayStart.ok, true);
    if (!todayStart.ok) throw new Error("today");
    assert.equal(todayStart.data.dailyDate, "2026-12-22");
    assert.equal(todayStart.data.previousDay, false);
  });

  test("AC3/4: guess/give-up on expired date → 409 daily_expired, no code, no streak reset", () => {
    const user = makeUser();
    const db = getSocialDb();
    const mon = Date.UTC(2026, 11, 21, 12, 0, 0);
    // Build a streak first
    startDaily(db, user.id, mon);
    const code = generateDailyCode(SECRET, "2026-12-21");
    submitDailyGuess(
      db,
      user.id,
      { dailyDate: "2026-12-21", kind: "solve", grid: code },
      mon + 1000,
    );

    const tue = Date.UTC(2026, 11, 22, 12, 0, 0);
    startDaily(db, user.id, tue);
    // Leave Tue in progress into Wed
    const wed = Date.UTC(2026, 11, 23, 0, 5, 0);
    const guess = submitDailyGuess(
      db,
      user.id,
      { dailyDate: "2026-12-22", kind: "line", axis: "row", index: 0, values: [1, 2, 3] },
      wed,
    );
    assert.equal(guess.ok, false);
    if (guess.ok) throw new Error("expected expired");
    assert.equal(guess.code, "daily_expired");
    assert.equal(guess.todayDate, "2026-12-23");
    assert.equal(guess.error, "daily_expired");
    // Error shape must not leak the secret grid (no nested `data.code` Grid).
    assert.equal("data" in guess, false);
    assert.equal(JSON.stringify(guess).includes("[["), false);

    const give = giveUpDaily(db, user.id, "2026-12-22", wed);
    assert.equal(give.ok, false);
    if (give.ok) throw new Error("expected expired give");
    assert.equal(give.code, "daily_expired");
    assert.equal("data" in give, false);
    assert.equal(JSON.stringify(give).includes("[["), false); // no grid leak

    // Streak not force-reset by give-up path (freeze may still apply later)
    const streakRow = db
      .prepare(`SELECT current_streak, last_solved_date FROM daily_streaks WHERE user_id = ?`)
      .get(user.id) as { current_streak: number; last_solved_date: string };
    assert.equal(streakRow.last_solved_date, "2026-12-21");
    assert.equal(streakRow.current_streak, 1);
  });

  test("AC5: Streak Freeze bridges an auto-forfeited yesterday (gap===2)", () => {
    const user = makeUser();
    const db = getSocialDb();
    const mon = Date.UTC(2026, 11, 21, 12, 0, 0);
    startDaily(db, user.id, mon);
    submitDailyGuess(
      db,
      user.id,
      {
        dailyDate: "2026-12-21",
        kind: "solve",
        grid: generateDailyCode(SECRET, "2026-12-21"),
      },
      mon + 2000,
    );
    buyConsumable(db, user.id, "streak_freeze", "freeze-buy-xx", mon + 3000);

    // Start Tue then miss it (auto-forfeit on Wed)
    const tue = Date.UTC(2026, 11, 22, 12, 0, 0);
    startDaily(db, user.id, tue);

    const wed = Date.UTC(2026, 11, 23, 10, 0, 0);
    const status = getDailyStatus(db, user.id, wed);
    assert.equal(status.ok, true);
    if (!status.ok) throw new Error("status");
    // Mon solved, Tue forfeited → gap from last_solved Mon to Wed is 2 → freeze bridges
    assert.equal(status.data.streak.current, 1);
    assert.equal(status.data.streakFreeze, 0);
    assert.equal(status.data.freezeNotice, true);
    assert.equal(getInventory(db, user.id, wed).bridgeDate, "2026-12-22");

    const yday = db
      .prepare(`SELECT status FROM daily_attempts WHERE user_id = ? AND daily_date = ?`)
      .get(user.id, "2026-12-22") as { status: string };
    assert.equal(yday.status, "gave_up");
  });

  test("AC6: Archive list marks official gave_up as incomplete; unlock still works", () => {
    const user = makeUser();
    const db = getSocialDb();
    const mon = Date.UTC(2026, 11, 21, 12, 0, 0);
    startDaily(db, user.id, mon);
    const tue = Date.UTC(2026, 11, 22, 1, 0, 0);
    forfeitExpiredAttempts(db, user.id, utcDateString(tue));
    buyConsumable(db, user.id, "archive_ticket", "arch-tix-01", tue);

    const list = listArchiveDates(db, user.id, tue);
    const monRow = list.find((r) => r.date === "2026-12-21");
    assert.ok(monRow);
    assert.equal(monRow!.state, "incomplete");

    const started = startArchive(db, user.id, "2026-12-21", tue);
    assert.equal(started.ok, true);
    if (!started.ok) throw new Error("archive start");
    assert.equal(started.data.archive, true);
    assert.equal(started.data.status, "in_progress");
  });

  test("AC7/8: Archive play screen source never schedules midnight expiry", () => {
    const play = readFileSync(
      path.join(repoRoot, "client/src/daily/DailyPlayScreen.tsx"),
      "utf8",
    );
    assert.match(play, /archive\s*=\s*false/);
    assert.match(play, /if \(archive\) return/);
    assert.match(play, /daily_expired/);
    assert.match(play, /role="alertdialog"/);
    assert.match(play, /dailyExpiredPlayToday/);
    // Archive path uses archive guess/give-up APIs
    assert.match(play, /guessArchive/);
    assert.match(play, /giveUpArchive/);
  });

  test("future dailyDate guess is 400 invalid_guess", () => {
    const user = makeUser();
    const db = getSocialDb();
    const now = Date.UTC(2026, 11, 21, 12, 0, 0);
    startDaily(db, user.id, now);
    const bad = submitDailyGuess(
      db,
      user.id,
      {
        dailyDate: "2026-12-22",
        kind: "line",
        axis: "row",
        index: 0,
        values: [1, 2, 3],
      },
      now,
    );
    assert.equal(bad.ok, false);
    if (bad.ok) throw new Error("expected invalid");
    assert.equal(bad.code, "invalid_guess");
  });

  test("giveUpDaily with future dailyDate is 400 invalid_guess", () => {
    const user = makeUser();
    const db = getSocialDb();
    const now = Date.UTC(2026, 11, 21, 12, 0, 0);
    const bad = giveUpDaily(db, user.id, "2026-12-22", now);
    assert.equal(bad.ok, false);
    if (bad.ok) throw new Error("expected invalid");
    assert.equal(bad.code, "invalid_guess");
    assert.equal(bad.status, 400);
  });

  test("official solved archive date does not consume archive_ticket", () => {
    const user = makeUser();
    const db = getSocialDb();
    const mon = Date.UTC(2026, 11, 21, 12, 0, 0);
    startDaily(db, user.id, mon);
    submitDailyGuess(
      db,
      user.id,
      {
        dailyDate: "2026-12-21",
        kind: "solve",
        grid: generateDailyCode(SECRET, "2026-12-21"),
      },
      mon + 1000,
    );
    const tue = Date.UTC(2026, 11, 22, 12, 0, 0);
    buyConsumable(db, user.id, "archive_ticket", "arch-free-01", tue);
    assert.equal(getInventory(db, user.id, tue).archiveTicket, 1);

    const started = startArchive(db, user.id, "2026-12-21", tue);
    assert.equal(started.ok, true);
    if (!started.ok) throw new Error("archive");
    assert.equal(started.data.archive, true);
    assert.equal(started.data.status, "in_progress");
    assert.equal(
      getInventory(db, user.id, tue).archiveTicket,
      1,
      "official solved must not decrement archive_ticket",
    );

    const list = listArchiveDates(db, user.id, tue);
    // After unlock, archive row is in_progress (not official_solved label).
    const monRow = list.find((r) => r.date === "2026-12-21");
    assert.ok(monRow);
    assert.equal(monRow!.state, "in_progress");
  });
});
