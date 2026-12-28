/**
 * Wave 1 — consumables buy/idempotency/caps + schema integrity.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, describe, test } from "node:test";
import {
  closeSocialDb,
  getSocialDb,
  migrateSocialDb,
  resetSocialDbForTests,
} from "../server/db/index.ts";
import {
  bootstrapAccount,
  findUserByToken,
} from "../server/social/account.ts";
import {
  buyConsumable,
  getInventory,
} from "../server/shop/consumables.ts";

const repoRoot = path.join(import.meta.dirname, "..");
const SECRET = "test-wave1-secret";

function tempDbPath(): string {
  return path.join(
    os.tmpdir(),
    `nine-lock-wave1-cons-${process.pid}-${Date.now()}-${Math.random()}.sqlite`,
  );
}

function makeUser() {
  const db = getSocialDb();
  const snap = bootstrapAccount(db, {});
  return { user: findUserByToken(db, snap.deviceToken!)!, token: snap.deviceToken! };
}

beforeEach(() => {
  process.env.DAILY_CODE_SECRET = SECRET;
  resetSocialDbForTests(tempDbPath());
});

after(() => {
  closeSocialDb({ unlink: true });
});

describe("wave1 schema", () => {
  test("wave1 tables exist; migrate twice is ok; integrity_check ok", () => {
    const sql = readFileSync(path.join(repoRoot, "server/db/schema.sql"), "utf8");
    assert.match(sql, /CREATE TABLE IF NOT EXISTS user_consumables/);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS consumable_events/);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS daily_archive_attempts/);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS weekend_attempts/);
    const db = getSocialDb();
    migrateSocialDb(db);
    migrateSocialDb(db);
    const check = db.pragma("integrity_check") as { integrity_check: string }[];
    assert.equal(check[0]?.integrity_check, "ok");
  });
});

describe("wave1 consumables buy", () => {
  test("buy streak_freeze increments inventory; duplicate requestId is idempotent", () => {
    const { user } = makeUser();
    const db = getSocialDb();
    const now = Date.UTC(2026, 11, 28, 12, 0, 0);
    const first = buyConsumable(db, user.id, "streak_freeze", "req-freeze-001", now);
    assert.equal(first.ok, true);
    if (!first.ok) throw new Error("buy failed");
    assert.equal(first.data.inventory.streakFreeze, 1);
    assert.equal(first.data.price, 120);

    const again = buyConsumable(db, user.id, "streak_freeze", "req-freeze-001", now + 1);
    assert.equal(again.ok, true);
    if (!again.ok) throw new Error("retry failed");
    assert.equal(again.data.inventory.streakFreeze, 1);
    assert.equal(again.data.price, 120);
    assert.equal(getInventory(db, user.id, now).streakFreeze, 1);
  });

  test("INVENTORY_FULL at max 2 freezes; UNKNOWN_ITEM", () => {
    const { user } = makeUser();
    const db = getSocialDb();
    const now = Date.UTC(2026, 11, 28, 12, 0, 0);
    assert.equal(buyConsumable(db, user.id, "streak_freeze", "req-aaaa", now).ok, true);
    assert.equal(buyConsumable(db, user.id, "streak_freeze", "req-bbbb", now).ok, true);
    const full = buyConsumable(db, user.id, "streak_freeze", "req-cccc", now);
    assert.equal(full.ok, false);
    if (full.ok) throw new Error("expected full");
    assert.equal(full.code, "INVENTORY_FULL");

    const unknown = buyConsumable(db, user.id, "nope", "req-dddd", now);
    assert.equal(unknown.ok, false);
    if (unknown.ok) throw new Error("expected unknown");
    assert.equal(unknown.code, "UNKNOWN_ITEM");
  });
});
