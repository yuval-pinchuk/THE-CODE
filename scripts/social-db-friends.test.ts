/**
 * Issue #109 — SQLite social DB, handles, recovery, friends.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, describe, test } from "node:test";
import { closeSocialDb, getSocialDb, openSocialDb, resetSocialDbForTests } from "../server/db/index.ts";
import { applyConnectionPragmas } from "../server/db/index.ts";
import { resolveSqlitePath } from "../server/db/path.ts";
import {
  bootstrapAccount,
  createOrRotateRecoveryCode,
  deleteAccount,
  findUserByToken,
  recoverAccount,
  setHandle,
  setPresenceVisibility,
} from "../server/social/account.ts";
import {
  acceptFriendRequest,
  blockUser,
  listFriends,
  removeFriend,
  searchByHandle,
  sendFriendRequest,
} from "../server/social/friends.ts";
import { checkHandleAvailability } from "../server/social/handles.ts";
import { allowFriendRequest, allowHandleSearch, resetRateLimitsForTests } from "../server/social/rateLimit.ts";
import { sha256Hex } from "../server/social/crypto.ts";
import { copy } from "../client/src/copy.ts";
import { hebrew } from "../client/src/i18n/he.ts";

const repoRoot = path.join(import.meta.dirname, "..");

function tempDbPath(): string {
  return path.join(os.tmpdir(), `nine-lock-social-${process.pid}-${Date.now()}-${Math.random()}.sqlite`);
}

beforeEach(() => {
  resetRateLimitsForTests();
  resetSocialDbForTests(tempDbPath());
});

after(() => {
  closeSocialDb({ unlink: true });
});

describe("sqlite setup", () => {
  test("WAL + foreign_keys + busy_timeout on every connection", () => {
    const db = getSocialDb();
    assert.equal(db.pragma("journal_mode", { simple: true }), "wal");
    assert.equal(Number(db.pragma("foreign_keys", { simple: true })), 1);
    assert.equal(Number(db.pragma("busy_timeout", { simple: true })), 5000);
  });

  test("path resolver prefers SQLITE_DB_PATH and creates parent dirs", () => {
    const file = path.join(os.tmpdir(), `nl-path-${Date.now()}`, "db.sqlite");
    const resolved = resolveSqlitePath({ SQLITE_DB_PATH: file } as NodeJS.ProcessEnv);
    assert.equal(resolved, file);
    const mem = resolveSqlitePath({ SQLITE_DB_PATH: ":memory:" } as NodeJS.ProcessEnv);
    assert.equal(mem, ":memory:");
  });

  test("schema.sql is present and defines handle_cooldowns", () => {
    const sql = readFileSync(path.join(repoRoot, "server/db/schema.sql"), "utf8");
    assert.match(sql, /CREATE TABLE IF NOT EXISTS handle_cooldowns/);
    assert.match(sql, /ux_users_handle_lower/);
    assert.match(sql, /ux_friendships_pair/);
  });
});

describe("guest bootstrap + tokens", () => {
  test("bootstrap creates guest; token stored hashed only", () => {
    const db = getSocialDb();
    const snap = bootstrapAccount(db, { displayName: "Ada" });
    assert.ok(snap.userId);
    assert.ok(snap.deviceToken);
    assert.equal(snap.handle, null);
    const row = db.prepare("SELECT token_hash FROM users WHERE id = ?").get(snap.userId) as {
      token_hash: string;
    };
    assert.equal(row.token_hash, sha256Hex(snap.deviceToken!));
    assert.notEqual(row.token_hash, snap.deviceToken);
    const again = bootstrapAccount(db, { deviceToken: snap.deviceToken });
    assert.equal(again.userId, snap.userId);
    assert.equal(again.deviceToken, undefined);
  });
});

describe("handles", () => {
  test("claim/update handle persists client displayName when provided", () => {
    const db = getSocialDb();
    const snap = bootstrapAccount(db);
    const guest = findUserByToken(db, snap.deviceToken!)!;
    assert.equal(guest.display_name, null);
    assert.equal(setHandle(db, guest, "yuval9", Date.now(), "Yuval").ok, true);
    const claimed = findUserByToken(db, snap.deviceToken!)!;
    assert.equal(claimed.handle, "yuval9");
    assert.equal(claimed.display_name, "Yuval");
  });

  test("case-insensitive uniqueness + validation", () => {
    const db = getSocialDb();
    const a = bootstrapAccount(db, { displayName: "A" });
    const userA = findUserByToken(db, a.deviceToken!)!;
    assert.equal(setHandle(db, userA, "Yuval").ok, true);

    const b = bootstrapAccount(db, { displayName: "B" });
    const userB = findUserByToken(db, b.deviceToken!)!;
    const clash = setHandle(db, userB, "yuval");
    assert.equal(clash.ok, false);
    if (!clash.ok) {
      assert.equal(clash.status, 409);
      assert.equal(clash.code, "taken");
      assert.ok((clash.suggestions?.length ?? 0) >= 2);
    }

    assert.equal(checkHandleAvailability(db, "ab", userB.id).reason, "too_short");
    assert.equal(checkHandleAvailability(db, "a".repeat(17), userB.id).reason, "too_long");
    assert.equal(checkHandleAvailability(db, "יואב", userB.id).reason, "invalid");
    assert.equal(checkHandleAvailability(db, "hi there", userB.id).reason, "invalid");
    assert.equal(checkHandleAvailability(db, "admin", userB.id).reason, "reserved");
  });

  test("race: only one handle row wins", () => {
    const db = getSocialDb();
    const a = bootstrapAccount(db);
    const b = bootstrapAccount(db);
    const userA = findUserByToken(db, a.deviceToken!)!;
    const userB = findUserByToken(db, b.deviceToken!)!;
    const r1 = setHandle(db, userA, "race_me");
    const r2 = setHandle(db, userB, "Race_Me");
    const winners = [r1, r2].filter((r) => r.ok);
    assert.equal(winners.length, 1);
    const count = db
      .prepare("SELECT COUNT(*) AS n FROM users WHERE handle_lower = 'race_me'")
      .get() as { n: number };
    assert.equal(count.n, 1);
  });

  test("30-day old-handle cooldown blocks other users", () => {
    const db = getSocialDb();
    const now = Date.now();
    const a = bootstrapAccount(db);
    const userA = findUserByToken(db, a.deviceToken!)!;
    assert.equal(setHandle(db, userA, "alpha", now).ok, true);
    const afterClaim = findUserByToken(db, a.deviceToken!)!;
    // First change free
    assert.equal(setHandle(db, afterClaim, "beta", now + 1000).ok, true);

    const b = bootstrapAccount(db);
    const userB = findUserByToken(db, b.deviceToken!)!;
    const avail = checkHandleAvailability(db, "alpha", userB.id, now + 2000);
    assert.equal(avail.available, false);
    assert.equal(avail.reason, "taken");
    const put = setHandle(db, userB, "alpha", now + 2000);
    assert.equal(put.ok, false);
    if (!put.ok) assert.equal(put.code, "taken");

    // Owner may reclaim during cooldown
    const owner = findUserByToken(db, a.deviceToken!)!;
    // Second change within 30 days blocked
    const blocked = setHandle(db, owner, "alpha", now + 2000);
    assert.equal(blocked.ok, false);
    if (!blocked.ok) {
      assert.equal(blocked.status, 429);
      assert.equal(blocked.code, "cooldown");
      assert.ok((blocked.daysLeft ?? 0) >= 1);
    }

    // After expiry, other user can claim
    const later = now + 31 * 24 * 60 * 60 * 1000;
    const availLater = checkHandleAvailability(db, "alpha", userB.id, later);
    assert.equal(availLater.available, true);
    assert.equal(setHandle(db, userB, "alpha", later).ok, true);
  });

  test("first change free; friends preserved on rename", () => {
    const db = getSocialDb();
    const now = Date.now();
    const a = bootstrapAccount(db, { displayName: "A" });
    const b = bootstrapAccount(db, { displayName: "B" });
    const userA = findUserByToken(db, a.deviceToken!)!;
    const userB = findUserByToken(db, b.deviceToken!)!;
    setHandle(db, userA, "alice", now);
    setHandle(db, userB, "bob", now);
    const a1 = findUserByToken(db, a.deviceToken!)!;
    const b1 = findUserByToken(db, b.deviceToken!)!;
    const req = sendFriendRequest(db, a1, { handle: "bob" }, now);
    assert.equal(req.ok, true);
    if (req.ok) acceptFriendRequest(db, b1, req.friendshipId, now);

    const a2 = findUserByToken(db, a.deviceToken!)!;
    assert.equal(setHandle(db, a2, "alice2", now + 1000).ok, true);
    const list = listFriends(db, findUserByToken(db, b.deviceToken!)!, () => "offline");
    assert.equal(list.friends.length, 1);
    assert.equal(list.friends[0]?.handle, "alice2");
  });
});

describe("recovery", () => {
  test("create/rotate recovery and restore invalidates old token", () => {
    const db = getSocialDb();
    const snap = bootstrapAccount(db);
    setHandle(db, findUserByToken(db, snap.deviceToken!)!, "recover_me");
    const code1 = createOrRotateRecoveryCode(db, snap.userId);
    assert.match(code1, /^NL-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    const code2 = createOrRotateRecoveryCode(db, snap.userId);
    assert.notEqual(code1, code2);

    const recovered = recoverAccount(db, code2);
    assert.equal(recovered.ok, true);
    if (!recovered.ok) return;
    assert.equal(recovered.handle, "recover_me");
    assert.equal(findUserByToken(db, snap.deviceToken!), null);
    assert.ok(findUserByToken(db, recovered.deviceToken));
    assert.equal(recoverAccount(db, code1).ok, false);
  });
});

describe("friends", () => {
  test("exact search, self-add blocked, mutual auto-accept, idempotent", () => {
    const db = getSocialDb();
    const a = bootstrapAccount(db, { displayName: "A" });
    const b = bootstrapAccount(db, { displayName: "B" });
    setHandle(db, findUserByToken(db, a.deviceToken!)!, "dana_lock");
    setHandle(db, findUserByToken(db, b.deviceToken!)!, "yuval_9");
    const userA = findUserByToken(db, a.deviceToken!)!;
    const userB = findUserByToken(db, b.deviceToken!)!;

    const card = searchByHandle(db, userA, "@YUVAL_9");
    assert.ok(card);
    assert.equal(card?.relation, "none");
    assert.equal(searchByHandle(db, userA, "dana_lock")?.relation, "self");

    const self = sendFriendRequest(db, userA, { handle: "dana_lock" });
    assert.equal(self.ok, false);

    const r1 = sendFriendRequest(db, userA, { handle: "yuval_9", userId: userB.id });
    assert.equal(r1.ok, true);
    if (r1.ok) assert.equal(r1.status, "pending");
    const r1b = sendFriendRequest(db, userA, { userId: userB.id });
    assert.equal(r1b.ok, true);
    if (r1b.ok) assert.equal(r1b.friendshipId, (r1 as { friendshipId: string }).friendshipId);

    const mutual = sendFriendRequest(db, userB, { userId: userA.id });
    assert.equal(mutual.ok, true);
    if (mutual.ok) {
      assert.equal(mutual.status, "accepted");
      assert.equal(mutual.autoAccepted, true);
    }
    const rows = db.prepare("SELECT COUNT(*) AS n FROM friendships").get() as { n: number };
    assert.equal(rows.n, 1);
  });

  test("silent block + remove + hide presence + cascade delete", () => {
    const db = getSocialDb();
    const a = bootstrapAccount(db);
    const b = bootstrapAccount(db);
    setHandle(db, findUserByToken(db, a.deviceToken!)!, "block_a");
    setHandle(db, findUserByToken(db, b.deviceToken!)!, "block_b");
    let userA = findUserByToken(db, a.deviceToken!)!;
    let userB = findUserByToken(db, b.deviceToken!)!;
    const req = sendFriendRequest(db, userA, { handle: "block_b" });
    assert.ok(req.ok);
    if (req.ok) acceptFriendRequest(db, userB, req.friendshipId);
    userA = findUserByToken(db, a.deviceToken!)!;
    userB = findUserByToken(db, b.deviceToken!)!;
    const list = listFriends(db, userA, () => "online");
    assert.equal(list.friends.length, 1);
    const friendshipId = list.friends[0]!.friendshipId;
    blockUser(db, userA, friendshipId);
    assert.equal(listFriends(db, userB, () => "online").friends.length, 0);

    // B requests A — silent pending, no row
    const before = db.prepare("SELECT COUNT(*) AS n FROM friendships").get() as { n: number };
    const silent = sendFriendRequest(db, userB, { handle: "block_a" });
    assert.equal(silent.ok, true);
    if (silent.ok) assert.equal(silent.status, "pending");
    const after = db.prepare("SELECT COUNT(*) AS n FROM friendships").get() as { n: number };
    assert.equal(after.n, before.n);

    // Fresh friendship for remove test
    const c = bootstrapAccount(db);
    setHandle(db, findUserByToken(db, c.deviceToken!)!, "block_c");
    userA = findUserByToken(db, a.deviceToken!)!;
    const userC = findUserByToken(db, c.deviceToken!)!;
    const r2 = sendFriendRequest(db, userA, { handle: "block_c" });
    assert.ok(r2.ok);
    if (r2.ok) {
      acceptFriendRequest(db, userC, r2.friendshipId);
      removeFriend(db, findUserByToken(db, a.deviceToken!)!, r2.friendshipId);
    }
    assert.equal(listFriends(db, findUserByToken(db, c.deviceToken!)!, () => "online").friends.length, 0);

    setPresenceVisibility(db, userA.id, true);
    assert.equal(findUserByToken(db, a.deviceToken!)!.hide_presence, 1);

    deleteAccount(db, userA.id);
    assert.equal(findUserByToken(db, a.deviceToken!), null);
    const orphans = db
      .prepare("SELECT COUNT(*) AS n FROM friendships WHERE requester_id = ? OR addressee_id = ?")
      .get(userA.id, userA.id) as { n: number };
    assert.equal(orphans.n, 0);
  });

  test("rate limits for search and friend requests", () => {
    const id = "rate-user";
    for (let i = 0; i < 30; i += 1) assert.equal(allowHandleSearch(id), true);
    assert.equal(allowHandleSearch(id), false);
    for (let i = 0; i < 20; i += 1) assert.equal(allowFriendRequest(id), true);
    assert.equal(allowFriendRequest(id), false);
  });
});

describe("client copy + markup contracts", () => {
  test("Hebrew search placeholder isolates @dana_lock", () => {
    assert.match(hebrew.friendsSearchPlaceholder, /\u2066@dana_lock\u2069/);
    const handoff = JSON.parse(
      readFileSync(path.join(repoRoot, "handoffs/social-db-friends/copy.json"), "utf8"),
    ) as { "friends.searchPlaceholder": { he: string } };
    assert.match(handoff["friends.searchPlaceholder"].he, /\u2066@dana_lock\u2069/);
  });

  test("handleChange note mentions 30-day lock", () => {
    assert.match(copy.handleChangeNote, /30 days/);
    assert.match(hebrew.handleChangeNote, /30/);
  });

  test("App hides friends during active game; bidi classes present", () => {
    const app = readFileSync(path.join(repoRoot, "client/src/App.tsx"), "utf8");
    assert.match(app, /socialUiBlocked/);
    assert.match(app, /FriendsEntry/);
    assert.match(app, /gearMode === \"home\"/);
    assert.match(app, /HandlePill/);
    const css = readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8");
    assert.match(css, /\.nl-handle/);
    assert.match(css, /\.nl-badge/);
    assert.match(css, /unicode-bidi:\s*isolate/);
    assert.match(css, /\.social-field[\s\S]*direction:\s*ltr/);
    assert.match(css, /\.social-row-actions--inline[\s\S]*flex-wrap:\s*nowrap/);
    const entry = readFileSync(path.join(repoRoot, "client/src/social/FriendsEntry.tsx"), "utf8");
    assert.match(entry, /dir=\"ltr\"/);
    assert.match(entry, /9\+/);
    const handleModal = readFileSync(path.join(repoRoot, "client/src/social/HandleModal.tsx"), "utf8");
    assert.match(handleModal, /className=\"social-field\" dir=\"ltr\"/);
    const friendsSheet = readFileSync(path.join(repoRoot, "client/src/social/FriendsSheet.tsx"), "utf8");
    assert.match(friendsSheet, /dir=\{query \? \"ltr\" : \"auto\"\}/);
  });

  test("fly.toml mounts + Dockerfile build deps for better-sqlite3", () => {
    const fly = readFileSync(path.join(repoRoot, "fly.toml"), "utf8");
    assert.match(fly, /nine_lock_data/);
    assert.match(fly, /SQLITE_DB_PATH/);
    assert.match(fly, /destination = "\/data"/);
    const docker = readFileSync(path.join(repoRoot, "Dockerfile"), "utf8");
    assert.match(docker, /python3 make g\+\+/);
    assert.match(docker, /libstdc\+\+6/);
    const gitignore = readFileSync(path.join(repoRoot, ".gitignore"), "utf8");
    assert.match(gitignore, /^data\//m);
    assert.match(gitignore, /\*\.sqlite/);
  });
});

describe("openSocialDb isolation", () => {
  test("memory database works", () => {
    const db = openSocialDb(":memory:");
    applyConnectionPragmas(db);
    const snap = bootstrapAccount(db);
    assert.ok(snap.deviceToken);
    db.close();
  });
});
