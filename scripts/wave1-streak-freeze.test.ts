/**
 * Wave 1 — Streak Freeze AC7 & AC8 across UTC midnight with mocked server clock.
 */
import assert from "node:assert/strict";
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
import { generateDailyCode } from "../server/daily/code.ts";
import {
  getDailyStatus,
  startDaily,
  submitDailyGuess,
} from "../server/daily/service.ts";
import {
  buyConsumable,
  getInventory,
} from "../server/shop/consumables.ts";

const SECRET = "test-wave1-freeze-secret";

function tempDbPath(): string {
  return path.join(
    os.tmpdir(),
    `nine-lock-wave1-freeze-${process.pid}-${Date.now()}-${Math.random()}.sqlite`,
  );
}

function makeUser() {
  const db = getSocialDb();
  const snap = bootstrapAccount(db, {});
  return findUserByToken(db, snap.deviceToken!)!;
}

function solveOn(userId: string, dayMs: number) {
  const started = startDaily(getSocialDb(), userId, dayMs);
  assert.equal(started.ok, true);
  if (!started.ok) throw new Error("start");
  const date = started.data.dailyDate;
  const code = generateDailyCode(SECRET, date);
  const solved = submitDailyGuess(
    getSocialDb(),
    userId,
    { dailyDate: date, kind: "solve", grid: code },
    dayMs + 3_000,
  );
  assert.equal(solved.ok, true);
  if (!solved.ok || solved.data.status !== "solved") throw new Error("solve");
  return solved.data;
}

beforeEach(() => {
  process.env.DAILY_CODE_SECRET = SECRET;
  resetSocialDbForTests(tempDbPath());
});

after(() => closeSocialDb({ unlink: true }));

describe("wave1 streak freeze AC7/AC8", () => {
  test("AC7: gap===2 consumes 1 freeze, keeps streak, solve increments + clears bridge", () => {
    const user = makeUser();
    const db = getSocialDb();
    // Monday solve
    const mon = Date.UTC(2026, 11, 21, 15, 0, 0); // Mon 2026-12-21
    solveOn(user.id, mon);
    // Buy one freeze
    const buy = buyConsumable(db, user.id, "streak_freeze", "freeze-buy-1", mon + 10);
    assert.equal(buy.ok, true);

    // Wednesday open (missed Tuesday) — gap === 2
    const wed = Date.UTC(2026, 11, 23, 10, 0, 0);
    const status = getDailyStatus(db, user.id, wed);
    assert.equal(status.ok, true);
    if (!status.ok) throw new Error("status");
    assert.equal(status.data.streak.current, 1); // still showing Monday's streak via bridge
    assert.equal(status.data.streakFreeze, 0);
    assert.equal(status.data.freezeNotice, true);
    const inv = getInventory(db, user.id, wed);
    assert.equal(inv.bridgeDate, "2026-12-22");

    // Solve Wednesday → streak becomes 2, bridge cleared
    const solved = solveOn(user.id, wed);
    assert.equal(solved.streak.current, 2);
    assert.equal(getInventory(db, user.id, wed).bridgeDate, null);
  });

  test("AC8: gap>=3 consumes 0 freezes and resets streak", () => {
    const user = makeUser();
    const db = getSocialDb();
    const mon = Date.UTC(2026, 11, 21, 15, 0, 0);
    solveOn(user.id, mon);
    buyConsumable(db, user.id, "streak_freeze", "freeze-buy-2", mon + 10);

    // Thursday — missed Tue+Wed, gap === 3
    const thu = Date.UTC(2026, 11, 24, 10, 0, 0);
    const status = getDailyStatus(db, user.id, thu);
    assert.equal(status.ok, true);
    if (!status.ok) throw new Error("status");
    assert.equal(status.data.streak.current, 0);
    assert.equal(status.data.streakFreeze, 1); // not consumed
    assert.equal(status.data.freezeNotice, false);
    assert.equal(getInventory(db, user.id, thu).bridgeDate, null);
  });
});
