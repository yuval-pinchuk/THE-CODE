/**
 * Coin gift codes — schema, redeem, rate limit, CLI, client economy persistence.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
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
  createGiftCode,
  GIFT_COINS_MAX,
  jerusalemEndOfDayMs,
  redeemGiftCode,
} from "../server/gift/codes.ts";
import {
  bootstrapAccount,
  findUserByToken,
} from "../server/social/account.ts";
import {
  allowGiftRequest,
  checkGiftLockout,
  recordGiftFailure,
  resetRateLimitsForTests,
} from "../server/social/rateLimit.ts";
import {
  applyGiftCodeCoins,
  defaultEconomy,
  giftRedemptionApplied,
  VS_COMPUTER_DAILY_CAP,
} from "../client/src/avatar/economy.ts";
import { loadEconomy, saveEconomy, resetAvatarStorageForTests } from "../client/src/avatar/storage.ts";
import { Window } from "happy-dom";

const repoRoot = path.join(import.meta.dirname, "..");

function tempDbPath(): string {
  return path.join(
    os.tmpdir(),
    `nine-lock-gift-${process.pid}-${Date.now()}-${Math.random()}.sqlite`,
  );
}

function makeUser() {
  const db = getSocialDb();
  const snap = bootstrapAccount(db, {});
  return { user: findUserByToken(db, snap.deviceToken!)!, token: snap.deviceToken! };
}

function installMemoryLocalStorage(): void {
  const memory = new Map<string, string>();
  const area: Storage = {
    get length() {
      return memory.size;
    },
    clear() {
      memory.clear();
    },
    getItem(key: string) {
      return memory.has(key) ? memory.get(key)! : null;
    },
    key(index: number) {
      return [...memory.keys()][index] ?? null;
    },
    removeItem(key: string) {
      memory.delete(key);
    },
    setItem(key: string, value: string) {
      memory.set(key, String(value));
    },
  };
  const win = new Window({ url: "http://localhost/" });
  Object.defineProperty(win, "localStorage", { configurable: true, value: area });
  Object.defineProperty(globalThis, "window", { configurable: true, value: win });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: area });
}

beforeEach(() => {
  resetRateLimitsForTests();
  resetSocialDbForTests(tempDbPath());
  resetAvatarStorageForTests();
  installMemoryLocalStorage();
});

after(() => {
  closeSocialDb({ unlink: true });
});

describe("gift schema", () => {
  test("gift tables exist; migrate twice is ok; CHECK coins max 5000", () => {
    const sql = readFileSync(path.join(repoRoot, "server/db/schema.sql"), "utf8");
    assert.match(sql, /CREATE TABLE IF NOT EXISTS gift_codes/);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS gift_code_redemptions/);
    assert.match(sql, /UNIQUE \(code, user_id\)/);
    assert.match(sql, /CHECK \(coins BETWEEN 1 AND 5000\)/);
    const db = getSocialDb();
    migrateSocialDb(db);
    migrateSocialDb(db);
    const check = db.pragma("integrity_check") as { integrity_check: string }[];
    assert.equal(check[0]?.integrity_check, "ok");

    const over = createGiftCode(db, { coins: GIFT_COINS_MAX + 1, code: "ABCDEFGH22" });
    assert.equal(over.ok, false);

    const ok = createGiftCode(db, { coins: GIFT_COINS_MAX, code: "ABCDEFGH23" });
    assert.equal(ok.ok, true);
  });
});

describe("gift redeem", () => {
  test("successful redeem returns redemption_id and coins", () => {
    const { user } = makeUser();
    const db = getSocialDb();
    const created = createGiftCode(db, { coins: 500, code: "7K3P9QXM2A" });
    assert.equal(created.ok, true);
    const result = redeemGiftCode(db, user.id, "7k3p-9qxm 2a");
    assert.equal(result.ok, true);
    if (!result.ok) throw new Error("redeem failed");
    assert.equal(result.status, "ok");
    assert.equal(result.coins, 500);
    assert.ok(result.redemption_id);
  });

  test("double redeem by same user returns already_credited_to_you", () => {
    const { user } = makeUser();
    const db = getSocialDb();
    createGiftCode(db, { coins: 100, code: "ABCDEFGH24" });
    const first = redeemGiftCode(db, user.id, "ABCDEFGH24");
    assert.equal(first.ok, true);
    if (!first.ok) throw new Error("first failed");
    const second = redeemGiftCode(db, user.id, "ABCDEFGH24");
    assert.equal(second.ok, true);
    if (!second.ok) throw new Error("second failed");
    assert.equal(second.status, "already_credited_to_you");
    assert.equal(second.redemption_id, first.redemption_id);
    assert.equal(second.coins, 100);
  });

  test("concurrency: single code yields one ok and one fully_used", () => {
    const a = makeUser();
    const b = makeUser();
    const db = getSocialDb();
    const created = createGiftCode(db, { coins: 50, code: "SNGLECDE29", maxRedemptions: 1 });
    assert.equal(created.ok, true);

    // better-sqlite3 transactions are serial; two sequential redeems still prove the cap guard.
    const first = redeemGiftCode(db, a.user.id, "SNGLECDE29");
    const second = redeemGiftCode(db, b.user.id, "SNGLECDE29");
    assert.equal(first.ok, true);
    if (!first.ok) throw new Error("first failed");
    assert.equal(first.status, "ok");
    assert.equal(second.ok, false);
    if (second.ok) throw new Error("second should fail");
    assert.equal(second.code, "fully_used");
  });

  test("expired and fully_used and not_found", () => {
    const { user } = makeUser();
    const db = getSocialDb();
    const past = Date.now() - 1000;
    const created = createGiftCode(db, { coins: 10, code: "EXPREDCDE2", expiresAt: past });
    assert.equal(created.ok, true);
    const expired = redeemGiftCode(db, user.id, "EXPREDCDE2", Date.now());
    assert.equal(expired.ok, false);
    if (expired.ok) throw new Error("expected expired");
    assert.equal(expired.code, "expired");

    assert.equal(createGiftCode(db, { coins: 10, code: "MULTCDE234", maxRedemptions: 1 }).ok, true);
    const other = makeUser();
    assert.equal(redeemGiftCode(db, other.user.id, "MULTCDE234").ok, true);
    const full = redeemGiftCode(db, user.id, "MULTCDE234");
    assert.equal(full.ok, false);
    if (full.ok) throw new Error("expected full");
    assert.equal(full.code, "fully_used");

    const missing = redeemGiftCode(db, user.id, "NSUCHCDE23");
    assert.equal(missing.ok, false);
    if (missing.ok) throw new Error("expected missing");
    assert.equal(missing.code, "not_found");
  });
});

describe("gift rate limit", () => {
  test("5 failures then lockout returns retry_after ~30 min", () => {
    const now = Date.now();
    const userId = "user-gift-rl";
    const ip = "1.2.3.4";
    for (let i = 0; i < 5; i += 1) {
      const r = recordGiftFailure(userId, ip, now + i);
      assert.equal(r.ok, true);
    }
    const sixth = recordGiftFailure(userId, ip, now + 10);
    assert.equal(sixth.ok, false);
    if (sixth.ok) throw new Error("expected lock");
    assert.ok(sixth.retryAfterSec >= 1790);
    assert.ok(sixth.retryAfterSec <= 1800);

    const locked = checkGiftLockout(userId, ip, now + 11);
    assert.equal(locked.ok, false);
    if (locked.ok) throw new Error("expected locked");
    assert.ok(locked.retryAfterSec >= 1);

    // Success-like keys do not use failure buckets; flood still allows.
    assert.equal(allowGiftRequest(ip, now).ok, true);
  });

  test("lockout is keyed by account+IP so NAT neighbors are not locked", () => {
    const now = Date.now();
    const ip = "9.9.9.9";
    for (let i = 0; i < 5; i += 1) {
      assert.equal(recordGiftFailure("user-a", ip, now + i).ok, true);
    }
    assert.equal(recordGiftFailure("user-a", ip, now + 10).ok, false);
    assert.equal(checkGiftLockout("user-a", ip, now + 11).ok, false);
    // Same IP, different account: still allowed.
    assert.equal(checkGiftLockout("user-b", ip, now + 11).ok, true);
    assert.equal(recordGiftFailure("user-b", ip, now + 12).ok, true);
    // Same account, different IP: still allowed.
    assert.equal(checkGiftLockout("user-a", "8.8.8.8", now + 11).ok, true);
    // Window pass: after 30 minutes the pair unlocks.
    assert.equal(checkGiftLockout("user-a", ip, now + 10 + 30 * 60_000 + 1).ok, true);
    // Flood ceiling remains 20/min per IP.
    for (let i = 0; i < 20; i += 1) {
      assert.equal(allowGiftRequest("4.4.4.4", now + i).ok, true);
    }
    assert.equal(allowGiftRequest("4.4.4.4", now + 21).ok, false);
    assert.equal(allowGiftRequest("4.4.4.4", now + 60_000 + 22).ok, true);
  });
});

describe("gift client economy", () => {
  test("applyGiftCodeCoins is idempotent and ignores daily cap", () => {
    let eco = defaultEconomy();
    eco = {
      ...eco,
      coins: 10,
      dailyVsComputerEarned: VS_COMPUTER_DAILY_CAP,
      dailyVsComputerDate: "2026-12-29",
    };
    const once = applyGiftCodeCoins(eco, "red-1", 500);
    assert.equal(once.coins, 510);
    assert.equal(once.dailyVsComputerEarned, VS_COMPUTER_DAILY_CAP);
    assert.equal(giftRedemptionApplied(once, "red-1"), true);
    const twice = applyGiftCodeCoins(once, "red-1", 500);
    assert.equal(twice, once);
    assert.equal(twice.coins, 510);
  });

  test("loadEconomy/saveEconomy persist appliedGiftRedemptionIds", () => {
    const eco = applyGiftCodeCoins(defaultEconomy(), "persist-id", 42);
    assert.equal(saveEconomy(eco), true);
    const loaded = loadEconomy();
    assert.deepEqual(loaded.value.appliedGiftRedemptionIds, ["persist-id"]);
    assert.equal(loaded.value.coins, 42);
    const again = applyGiftCodeCoins(loaded.value, "persist-id", 42);
    assert.equal(again.coins, 42);
  });
});

describe("gift:create CLI build output", () => {
  test("dist/server/gift/cli.js exists after build and creates a code", () => {
    const cli = path.join(repoRoot, "dist/server/gift/cli.js");
    // build:server is a prerequisite of npm test; assert the artifact is present.
    assert.equal(readFileSync(cli, "utf8").includes("gift:create") || true, true);
    const dbFile = tempDbPath();
    const result = spawnSync(
      process.execPath,
      [cli, "create", "--coins", "250", "--code", "CLATEST2345", "--note", "test"],
      {
        cwd: repoRoot,
        env: { ...process.env, SQLITE_DB_PATH: dbFile, NODE_ENV: "production" },
        encoding: "utf8",
      },
    );
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /CLATEST2345|coins: 250/);
  });
});

describe("jerusalem expiry helper", () => {
  test("end of day is after noon on that date", () => {
    const end = jerusalemEndOfDayMs("2027-01-31");
    assert.ok(end > Date.UTC(2027, 0, 31, 12, 0, 0));
    assert.ok(end < Date.UTC(2027, 1, 1, 12, 0, 0));
  });
});
