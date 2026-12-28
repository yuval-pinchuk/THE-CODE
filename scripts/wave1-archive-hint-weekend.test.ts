/**
 * Wave 1 — Archive Ticket, Vault Hint, Weekend Challenge.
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
  setHandle,
} from "../server/social/account.ts";
import { generateDailyCode, utcDateString } from "../server/daily/code.ts";
import {
  getDailyLeaderboard,
  getDailyStatus,
  startDaily,
  submitDailyGuess,
} from "../server/daily/service.ts";
import { startArchive, submitArchiveGuess } from "../server/daily/archive.ts";
import { buyConsumable, getInventory } from "../server/shop/consumables.ts";
import {
  getWeekendLeaderboard,
  getWeekendStatus,
  startWeekend,
  submitWeekendGuess,
} from "../server/weekend/service.ts";
import {
  generateWeekendCode,
  isoWeekId,
  weekendTwistFor,
  weekendWindow,
} from "../server/weekend/time.ts";
import { applyVaultHint, clearHintsForTests } from "../server/hint.ts";
import {
  clearRoomsForTests,
  findRoomByPlayerId,
  setCode,
  startVsComputer,
} from "../server/rooms.ts";
import type { Grid } from "../shared/types.ts";

const SECRET = "test-wave1-archive-weekend";

function tempDbPath(): string {
  return path.join(
    os.tmpdir(),
    `nine-lock-wave1-aw-${process.pid}-${Date.now()}-${Math.random()}.sqlite`,
  );
}

function makeUser(handle: string | null = null, now = Date.now()) {
  const db = getSocialDb();
  const snap = bootstrapAccount(db, {});
  let user = findUserByToken(db, snap.deviceToken!)!;
  if (handle) {
    assert.equal(setHandle(db, user, handle, now).ok, true);
    user = findUserByToken(db, snap.deviceToken!)!;
  }
  return { user, token: snap.deviceToken! };
}

beforeEach(() => {
  process.env.DAILY_CODE_SECRET = SECRET;
  resetSocialDbForTests(tempDbPath());
  clearRoomsForTests();
  clearHintsForTests();
});

after(() => closeSocialDb({ unlink: true }));

describe("wave1 archive ticket", () => {
  test("valid 30-day window vs ARCHIVE_DATE_INVALID; 1 ticket; free resume; 0 coins; no streak/lb", () => {
    const { user } = makeUser("arch_player");
    const db = getSocialDb();
    const now = Date.UTC(2026, 11, 28, 12, 0, 0);
    const today = utcDateString(now);

    const yday = Date.UTC(2026, 11, 27, 12, 0, 0);
    startDaily(db, user.id, yday);
    const ydate = utcDateString(yday);
    submitDailyGuess(
      db,
      user.id,
      { dailyDate: ydate, kind: "solve", grid: generateDailyCode(SECRET, ydate) },
      yday + 1000,
    );
    const before = getDailyStatus(db, user.id, now);
    assert.equal(before.ok, true);
    if (!before.ok) throw new Error("status");
    const streakBefore = before.data.streak.current;

    buyConsumable(db, user.id, "archive_ticket", "tix-00001", now);
    assert.equal(getInventory(db, user.id, now).archiveTicket, 1);

    const badToday = startArchive(db, user.id, today, now);
    assert.equal(badToday.ok, false);
    if (badToday.ok) throw new Error("expected invalid");
    assert.equal(badToday.code, "ARCHIVE_DATE_INVALID");

    const target = "2026-12-20";
    const started = startArchive(db, user.id, target, now);
    assert.equal(started.ok, true);
    if (!started.ok) throw new Error("start archive");
    assert.equal(getInventory(db, user.id, now).archiveTicket, 0);

    const resumed = startArchive(db, user.id, target, now + 1);
    assert.equal(resumed.ok, true);
    assert.equal(getInventory(db, user.id, now).archiveTicket, 0);

    const code = generateDailyCode(SECRET, target);
    const solved = submitArchiveGuess(
      db,
      user.id,
      { dailyDate: target, kind: "solve", grid: code },
      now + 5000,
    );
    assert.equal(solved.ok, true);
    if (!solved.ok) throw new Error("solve archive");
    assert.equal(solved.data.status, "solved");
    if (solved.data.status === "solved") {
      assert.equal(solved.data.rewardBase, 0);
    }

    const after = getDailyStatus(db, user.id, now);
    assert.equal(after.ok, true);
    if (!after.ok) throw new Error("after");
    assert.equal(after.data.streak.current, streakBefore);

    const lb = getDailyLeaderboard(
      db,
      { id: user.id, handle: user.handle },
      "global",
      target,
      now,
    );
    assert.equal(lb.ok, true);
    if (!lb.ok) throw new Error("lb");
    assert.equal(
      lb.data.rows.some((r) => r.userId === user.id),
      false,
    );
  });
});

describe("wave1 vault hint", () => {
  test("403 in multiplayer; 409 second use; 400 NO_HINTS_LEFT; valid cell", () => {
    const { user, token } = makeUser("hint_user");
    const db = getSocialDb();
    const now = Date.now();

    const vs = startVsComputer("Hinty", "easy", 30, "sock-1", token);
    assert.equal(vs.ok, true);
    if (!vs.ok) throw new Error("vs");

    const room = findRoomByPlayerId(vs.playerId)!;
    const human = room.players.find((p) => p.id === vs.playerId)!;
    human.socialUserId = user.id;

    const humanGrid: Grid = [
      [1, 2, 3],
      [4, 5, 6],
      [7, 8, 9],
    ];
    // Vs Computer starts in setup with bot code already set; locking human code starts play.
    const set = setCode(room.code, vs.playerId, humanGrid);
    assert.equal(set.ok, true);
    assert.equal(room.phase, "playing");
    assert.ok(room.roundId);
    const bot = room.players.find((p) => p.isBot)!;
    assert.ok(bot.secretGrid);

    const none = applyVaultHint(
      db,
      { findRoomByPlayerId },
      {
        playerId: vs.playerId,
        playerToken: vs.sessionToken,
        roundId: room.roundId,
        knownCells: [],
      },
      now,
    );
    assert.equal(none.ok, false);
    if (none.ok) throw new Error("expected no hints");
    assert.equal(none.code, "NO_HINTS_LEFT");

    buyConsumable(db, user.id, "vault_hint", "hint-buy-1", now);

    const first = applyVaultHint(
      db,
      { findRoomByPlayerId },
      {
        playerId: vs.playerId,
        playerToken: vs.sessionToken,
        roundId: room.roundId,
        knownCells: [0, 1],
      },
      now,
    );
    assert.equal(first.ok, true);
    if (!first.ok) throw new Error("hint");
    assert.ok(first.data.row >= 0 && first.data.row <= 2);
    assert.ok(first.data.col >= 0 && first.data.col <= 2);
    assert.ok(first.data.digit >= 1 && first.data.digit <= 9);
    const idx = first.data.row * 3 + first.data.col;
    assert.ok(idx !== 0 && idx !== 1);
    assert.equal(bot.secretGrid![first.data.row]![first.data.col], first.data.digit);

    const second = applyVaultHint(
      db,
      { findRoomByPlayerId },
      {
        playerId: vs.playerId,
        playerToken: vs.sessionToken,
        roundId: room.roundId,
        knownCells: [],
      },
      now + 1,
    );
    assert.equal(second.ok, false);
    if (second.ok) throw new Error("expected used");
    assert.equal(second.code, "HINT_ALREADY_USED");

    room.vsComputer = false;
    clearHintsForTests();
    const mp = applyVaultHint(
      db,
      { findRoomByPlayerId },
      {
        playerId: vs.playerId,
        playerToken: vs.sessionToken,
        roundId: room.roundId,
        knownCells: [],
      },
      now + 2,
    );
    assert.equal(mp.ok, false);
    if (mp.ok) throw new Error("expected 403");
    assert.equal(mp.code, "HINT_NOT_ALLOWED_IN_MODE");
  });
});

describe("wave1 weekend challenge", () => {
  test("Fri–Sat window; deterministic twist; no consecutive repeats", () => {
    const thu = Date.UTC(2026, 11, 24, 23, 59, 0);
    assert.equal(weekendWindow(thu), null);
    const fri = Date.UTC(2026, 11, 25, 0, 0, 0);
    const win = weekendWindow(fri);
    assert.ok(win);
    assert.match(win!.weekendId, /^\d{4}-W\d{2}$/);
    const sun = Date.UTC(2026, 11, 27, 0, 0, 0);
    assert.equal(weekendWindow(sun), null);

    const a = weekendTwistFor(SECRET, win!.weekendId);
    const b = weekendTwistFor(SECRET, win!.weekendId);
    assert.equal(a, b);

    let prev = a;
    for (let i = 1; i <= 12; i++) {
      const nextFri = win!.startsAt + i * 7 * 86_400_000;
      const id = isoWeekId(nextFri);
      const t = weekendTwistFor(SECRET, id);
      assert.notEqual(t, prev, `weekend ${id} repeated ${t}`);
      prev = t;
    }

    const codeA = generateWeekendCode(SECRET, win!.weekendId);
    const codeB = generateWeekendCode(SECRET, win!.weekendId);
    assert.deepEqual(codeA, codeB);
  });

  test("twist rules A/B/C + guest exclusion from leaderboard", () => {
    const { user } = makeUser("week_ace");
    const guest = makeUser(null);
    const db = getSocialDb();

    // Search upcoming Fridays until we exercise each twist at least once where practical.
    const baseFri = Date.UTC(2026, 11, 25, 12, 0, 0);
    let exercisedA = false;
    let exercisedB = false;
    let exercisedC = false;

    for (let w = 0; w < 20 && !(exercisedA && exercisedB && exercisedC); w++) {
      const fri = baseFri + w * 7 * 86_400_000;
      const win = weekendWindow(fri)!;
      const twist = weekendTwistFor(SECRET, win.weekendId);
      const code = generateWeekendCode(SECRET, win.weekendId);
      // Fresh users per weekend to avoid ALREADY_FINISHED
      const player = makeUser(`w${w}_${twist.slice(0, 3)}`);
      const started = startWeekend(db, player.user.id, fri);
      assert.equal(started.ok, true);
      if (!started.ok) continue;

      if (twist === "pre_revealed_4max" && !exercisedA) {
        assert.ok(started.data.revealedRowX);
        for (let i = 0; i < 4; i++) {
          const g = submitWeekendGuess(
            db,
            player.user.id,
            { kind: "line", axis: "row", index: 0, values: [1, 2, 3] },
            fri + (i + 1) * 1000,
          );
          assert.equal(g.ok, true);
        }
        const locked = submitWeekendGuess(
          db,
          player.user.id,
          { kind: "line", axis: "col", index: 0, values: [1, 2, 3] },
          fri + 10_000,
        );
        assert.equal(locked.ok, false);
        if (!locked.ok) assert.equal(locked.code, "LINE_GUESSES_LOCKED");
        const solved = submitWeekendGuess(
          db,
          player.user.id,
          { kind: "solve", grid: code },
          fri + 11_000,
        );
        assert.equal(solved.ok, true);
        if (solved.ok && solved.data.status === "solved") {
          assert.equal(solved.data.rewardBase, 20);
        }
        exercisedA = true;
      } else if (twist === "no_repeat_line" && !exercisedB) {
        const g1 = submitWeekendGuess(
          db,
          player.user.id,
          { kind: "line", axis: "row", index: 0, values: [1, 2, 3] },
          fri + 1000,
        );
        assert.equal(g1.ok, true);
        const dup = submitWeekendGuess(
          db,
          player.user.id,
          { kind: "line", axis: "row", index: 0, values: [4, 5, 6] },
          fri + 2000,
        );
        assert.equal(dup.ok, false);
        if (!dup.ok) assert.equal(dup.code, "LINE_ALREADY_GUESSED");
        // Finish with solve for LB later
        submitWeekendGuess(
          db,
          player.user.id,
          { kind: "solve", grid: code },
          fri + 3000,
        );
        exercisedB = true;
      } else if (twist === "blitz_120" && !exercisedC) {
        const status = getWeekendStatus(db, player.user.id, fri + 121_000);
        assert.equal(status.ok, true);
        if (status.ok) assert.equal(status.data.attempt?.status, "failed");
        exercisedC = true;
      }
    }

    assert.equal(exercisedA && exercisedB && exercisedC, true);

    // Guest exclusion on a Friday where named user solved
    const fri = baseFri;
    const win = weekendWindow(fri)!;
    startWeekend(db, guest.user.id, fri);
    const gStatus = getWeekendStatus(db, guest.user.id, fri);
    if (gStatus.ok && gStatus.data.attempt?.status === "in_progress") {
      submitWeekendGuess(
        db,
        guest.user.id,
        { kind: "solve", grid: generateWeekendCode(SECRET, win.weekendId) },
        fri + 4_000,
      );
    }
    // Also ensure named user has a solved attempt on this weekend if needed
    startWeekend(db, user.id, fri);
    const uStatus = getWeekendStatus(db, user.id, fri);
    if (uStatus.ok && uStatus.data.attempt?.status === "in_progress") {
      submitWeekendGuess(
        db,
        user.id,
        { kind: "solve", grid: generateWeekendCode(SECRET, win.weekendId) },
        fri + 5_000,
      );
    }

    const lb = getWeekendLeaderboard(
      db,
      { id: user.id, handle: user.handle },
      "global",
      win.weekendId,
      fri + 60_000,
    );
    assert.equal(lb.ok, true);
    if (!lb.ok) throw new Error("lb");
    assert.equal(
      lb.data.rows.some((r) => r.userId === guest.user.id),
      false,
    );
  });
});
