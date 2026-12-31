/**
 * Guest identity must survive reload, economy writes, and parallel bootstraps.
 * Reproduces: handle saved server-side, browser mints a second guest and loses the token.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, describe, test } from "node:test";
import { Window } from "happy-dom";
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
import {
  defaultEconomy,
  type EconomyState,
} from "../client/src/avatar/economy.ts";
import {
  loadEconomy,
  resetAvatarStorageForTests,
  saveEconomy,
} from "../client/src/avatar/storage.ts";
import {
  clearDeviceToken,
  persistBootstrapDeviceToken,
  readDeviceToken,
  writeDeviceToken,
} from "../client/src/social/storage.ts";
import { safeLocalStorage } from "../client/src/safeStorage.ts";

const repoRoot = path.join(import.meta.dirname, "..");
const TOKEN_KEY = "ninelock_device_token";
const USER_KEY = "ninelock_social_user_id";

function tempDbPath(): string {
  return path.join(
    os.tmpdir(),
    `nine-lock-token-${process.pid}-${Date.now()}-${Math.random()}.sqlite`,
  );
}

function installMemoryLocalStorage(seed: Record<string, string> = {}): Map<string, string> {
  const memory = new Map(Object.entries(seed));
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
  Object.defineProperty(globalThis, "document", { configurable: true, value: win.document });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: area });
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: win.navigator });
  return memory;
}

beforeEach(() => {
  resetSocialDbForTests(tempDbPath());
  resetAvatarStorageForTests();
  installMemoryLocalStorage();
});

after(() => {
  closeSocialDb({ unlink: true });
});

describe("persistBootstrapDeviceToken", () => {
  test("writes when empty; refuses to clobber a different token", () => {
    assert.equal(readDeviceToken(), null);
    assert.equal(persistBootstrapDeviceToken("token-a"), true);
    assert.equal(readDeviceToken(), "token-a");

    assert.equal(persistBootstrapDeviceToken("token-b"), false);
    assert.equal(readDeviceToken(), "token-a");

    // Same token is fine (idempotent).
    assert.equal(persistBootstrapDeviceToken("token-a"), true);
    assert.equal(readDeviceToken(), "token-a");
  });

  test("after clearDeviceToken, a new guest token may be written", () => {
    writeDeviceToken("old");
    clearDeviceToken();
    assert.equal(readDeviceToken(), null);
    assert.equal(persistBootstrapDeviceToken("fresh"), true);
    assert.equal(readDeviceToken(), "fresh");
  });
});

describe("economy / other storage must not wipe identity", () => {
  test("saveEconomy + loadEconomy leave ninelock_device_token intact", () => {
    writeDeviceToken("keep-me");
    safeLocalStorage.setItem(USER_KEY, "user-1");
    const economy: EconomyState = {
      ...defaultEconomy(),
      coins: 1234,
      appliedGiftRedemptionIds: ["r1"],
    };
    assert.equal(saveEconomy(economy), true);
    const loaded = loadEconomy();
    assert.equal(loaded.value.coins, 1234);
    assert.equal(readDeviceToken(), "keep-me");
    assert.equal(safeLocalStorage.getItem(USER_KEY), "user-1");
    assert.equal(safeLocalStorage.getItem(TOKEN_KEY), "keep-me");
  });
});

describe("server bootstrap restores handle for the same token", () => {
  test("second boot with stored token returns the claimed handle", () => {
    const db = getSocialDb();
    const first = bootstrapAccount(db, { displayName: "Ada" });
    assert.ok(first.deviceToken);
    const claimed = setHandle(db, findUserByToken(db, first.deviceToken!)!, "ada_lock");
    assert.equal(claimed.ok, true);

    writeDeviceToken(first.deviceToken!);
    const second = bootstrapAccount(db, { deviceToken: readDeviceToken()! });
    assert.equal(second.userId, first.userId);
    assert.equal(second.handle, "ada_lock");
    // Re-bootstrap of a known token must not mint/replace the plaintext token.
    assert.equal(second.deviceToken, undefined);
    assert.equal(readDeviceToken(), first.deviceToken);
  });
});

describe("parallel bootstrap race (client)", () => {
  test("legacy blind writeDeviceToken clobbers identity (the bug)", () => {
    writeDeviceToken("tok-a");
    safeLocalStorage.setItem("ofiny_name", "niner");
    // Old applyAccount always did this when a second mint returned:
    writeDeviceToken("tok-b");
    assert.equal(readDeviceToken(), "tok-b");
    assert.equal(safeLocalStorage.getItem("ofiny_name"), "niner");
  });

  test("fixed persist helper keeps the first token when a second mint returns", () => {
    assert.equal(persistBootstrapDeviceToken("tok-a"), true);
    safeLocalStorage.setItem("ofiny_name", "niner");

    // Late response from a parallel bootstrap (minted before A was stored).
    assert.equal(persistBootstrapDeviceToken("tok-b"), false);
    assert.equal(readDeviceToken(), "tok-a");
    assert.equal(safeLocalStorage.getItem("ofiny_name"), "niner");
  });

  test("second visit: stored token + server bootstrap restores handle", () => {
    const db = getSocialDb();
    const first = bootstrapAccount(db, {});
    assert.ok(first.deviceToken);
    const user = findUserByToken(db, first.deviceToken!)!;
    assert.equal(setHandle(db, user, "niner").ok, true);

    // Browser persists the token from the first visit.
    assert.equal(persistBootstrapDeviceToken(first.deviceToken!), true);
    // Economy / other writes must not wipe it (already covered above); reload:
    const tokenAfterReload = readDeviceToken();
    assert.equal(tokenAfterReload, first.deviceToken);

    const second = bootstrapAccount(db, { deviceToken: tokenAfterReload! });
    assert.equal(second.userId, first.userId);
    assert.equal(second.handle, "niner");
    assert.equal(readDeviceToken(), first.deviceToken);
  });
});

describe("source guards", () => {
  test("SocialContext uses persist + generation guard; storage exports helper", () => {
    const ctx = readFileSync(path.join(repoRoot, "client/src/social/SocialContext.tsx"), "utf8");
    const storage = readFileSync(path.join(repoRoot, "client/src/social/storage.ts"), "utf8");
    assert.match(storage, /export function persistBootstrapDeviceToken/);
    assert.match(ctx, /persistBootstrapDeviceToken/);
    assert.match(ctx, /bootstrapGenRef/);
    assert.match(ctx, /avatarRef/);
    // Must not blindly writeDeviceToken from applyAccount anymore.
    assert.doesNotMatch(
      ctx,
      /if \(snapshot\.deviceToken\) writeDeviceToken\(snapshot\.deviceToken\)/,
    );
  });
});

describe("stale/revoked token replacement (PR #150 regression)", () => {
  test("replaces stale token when expectedPrevious matches the token sent to bootstrap", () => {
    writeDeviceToken("tok-stale");
    // Without expectedPrevious (parallel boot from empty), still refuses to clobber:
    assert.equal(persistBootstrapDeviceToken("tok-race"), false);
    assert.equal(readDeviceToken(), "tok-stale");

    // When bootstrap explicitly sent tok-stale and server rejected it with a fresh token:
    assert.equal(persistBootstrapDeviceToken("tok-fresh", "tok-stale"), true);
    assert.equal(readDeviceToken(), "tok-fresh");
  });

  test("parallel stale-token boots still do not clobber the first replacement", () => {
    writeDeviceToken("tok-stale");
    // Boot A wins and replaces tok-stale -> tok-new-a
    assert.equal(persistBootstrapDeviceToken("tok-new-a", "tok-stale"), true);
    assert.equal(readDeviceToken(), "tok-new-a");
    // Boot B (which also sent tok-stale) returns later with tok-new-b -> must NOT clobber tok-new-a
    assert.equal(persistBootstrapDeviceToken("tok-new-b", "tok-stale"), false);
    assert.equal(readDeviceToken(), "tok-new-a");
  });

  test("server-side token invalidation (e.g. account deleted) un-wedges browser on next boot", () => {
    const db = getSocialDb();
    const first = bootstrapAccount(db, {});
    assert.ok(first.deviceToken);
    writeDeviceToken(first.deviceToken!);

    // Simulate token invalidation (account deleted or recovered on another device).
    db.prepare("DELETE FROM users WHERE id = ?").run(first.userId);

    const sentToken = readDeviceToken();
    const second = bootstrapAccount(db, { deviceToken: sentToken! });
    assert.ok(second.deviceToken);
    assert.notEqual(second.userId, first.userId);
    assert.equal(persistBootstrapDeviceToken(second.deviceToken!, sentToken), true);
    assert.equal(readDeviceToken(), second.deviceToken);

    // Subsequent boot recognizes the replacement token instead of minting another guest.
    const third = bootstrapAccount(db, { deviceToken: readDeviceToken()! });
    assert.equal(third.userId, second.userId);
    assert.equal(third.deviceToken, undefined);
  });

  test("SettingsScreen gift-redeem bootstrap also uses persistBootstrapDeviceToken", () => {
    const settings = readFileSync(
      path.join(repoRoot, "client/src/components/SettingsScreen.tsx"),
      "utf8",
    );
    assert.doesNotMatch(settings, /if\s*\(boot\.deviceToken\)\s*writeDeviceToken\(/);
    assert.match(settings, /persistBootstrapDeviceToken\(boot\.deviceToken/);
  });
});
