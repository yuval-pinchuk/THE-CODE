/**
 * Prodmon Options 1+2: HttpOnly device-token cookie, Bearer/cookie auth,
 * browser_kind classifier, ephemeral handle auto-release, banner detection.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, describe, test } from "node:test";
import express from "express";
import { Window } from "happy-dom";
import {
  closeSocialDb,
  getSocialDb,
  migrateGiftCodeRedemptionsCascade,
  migrateSocialDb,
  openSocialDb,
  resetSocialDbForTests,
} from "../server/db/index.ts";
import {
  bootstrapAccount,
  deleteAccount,
  findUserById,
  findUserByToken,
  setHandle,
} from "../server/social/account.ts";
import { classifyBrowserKind } from "../server/social/browserKind.ts";
import {
  DEVICE_TOKEN_COOKIE,
  DEVICE_TOKEN_MAX_AGE_SEC,
} from "../server/social/deviceAuth.ts";
import {
  EPHEMERAL_HANDLE_IDLE_MS,
  runEphemeralHandleRelease,
} from "../server/social/handleRelease.ts";
import { sendFriendRequest } from "../server/social/friends.ts";
import { mountSocialRoutes } from "../server/social/routes.ts";
import { resetRateLimitsForTests } from "../server/social/rateLimit.ts";
import { redeemGiftCode } from "../server/gift/codes.ts";
import {
  classifyClientBrowserKind,
  detectEphemeralSession,
  dismissEphemeralBanner,
  isEphemeralBannerDismissed,
  resetEphemeralBannerForTests,
} from "../client/src/social/ephemeralSession.ts";
import {
  dismissPrivacyNotice,
  isPrivacyNoticeDismissed,
  PRIVACY_NOTICE_DISMISS_KEY,
  resetPrivacyNoticeForTests,
} from "../client/src/social/PrivacyPolicyNotice.tsx";
import { copy } from "../client/src/copy.ts";
import { hebrew } from "../client/src/i18n/he.ts";
import { safeLocalStorage } from "../client/src/safeStorage.ts";

const repoRoot = path.join(import.meta.dirname, "..");

function tempDbPath(): string {
  return path.join(
    os.tmpdir(),
    `nine-lock-cookie-${process.pid}-${Date.now()}-${Math.random()}.sqlite`,
  );
}

function cookieHeaderFromSetCookie(
  setCookie: string | null,
): string | undefined {
  if (!setCookie) return undefined;
  // Node fetch joins multiple Set-Cookie with ", " which breaks Expires — we only set Max-Age.
  const first = setCookie.split(/,(?=\s*ninelock_dt=)/)[0] ?? setCookie;
  const nameValue = first.split(";")[0]?.trim();
  return nameValue || undefined;
}

async function listenApp() {
  const app = express();
  app.use(express.json());
  mountSocialRoutes(app, {});
  const server = createServer(app);
  await new Promise<void>((resolve, reject) => {
    server.listen(0, "127.0.0.1", () => resolve());
    server.on("error", reject);
  });
  const addr = server.address();
  assert.ok(addr && typeof addr !== "string");
  return {
    base: `http://127.0.0.1:${addr.port}`,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      ),
  };
}

beforeEach(() => {
  resetRateLimitsForTests();
  resetSocialDbForTests(tempDbPath());
});

after(() => {
  closeSocialDb({ unlink: true });
});

describe("Option 1 — device token cookie", () => {
  test("bootstrap Set-Cookie has exact attributes", async () => {
    const { base, close } = await listenApp();
    try {
      const res = await fetch(`${base}/api/account/bootstrap`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "NineLock",
        },
        body: JSON.stringify({}),
      });
      assert.equal(res.status, 200);
      const setCookie = res.headers.get("set-cookie");
      assert.ok(setCookie, "expected Set-Cookie");
      assert.match(setCookie, new RegExp(`^${DEVICE_TOKEN_COOKIE}=`));
      assert.match(setCookie, /HttpOnly/i);
      assert.match(setCookie, /Secure/i);
      assert.match(setCookie, /SameSite=Lax/i);
      assert.match(setCookie, /Path=\//i);
      assert.match(
        setCookie,
        new RegExp(`Max-Age=${DEVICE_TOKEN_MAX_AGE_SEC}`),
      );
      const body = (await res.json()) as { userId: string; deviceToken: string };
      assert.ok(body.deviceToken);
      assert.ok(body.userId);
    } finally {
      await close();
    }
  });

  test("bootstrap restores from cookie with no new guest", async () => {
    const { base, close } = await listenApp();
    try {
      const first = await fetch(`${base}/api/account/bootstrap`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "NineLock",
        },
        body: JSON.stringify({}),
      });
      const snap = (await first.json()) as {
        userId: string;
        deviceToken: string;
      };
      const cookie = cookieHeaderFromSetCookie(first.headers.get("set-cookie"));
      assert.ok(cookie);

      const before = getSocialDb()
        .prepare(`SELECT COUNT(*) AS n FROM users`)
        .get() as { n: number };

      // No localStorage token — cookie only.
      const second = await fetch(`${base}/api/account/bootstrap`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "NineLock",
          Cookie: cookie!,
        },
        body: JSON.stringify({}),
      });
      assert.equal(second.status, 200);
      const restored = (await second.json()) as {
        userId: string;
        deviceToken?: string;
      };
      assert.equal(restored.userId, snap.userId);
      assert.equal(restored.deviceToken, snap.deviceToken);

      const after = getSocialDb()
        .prepare(`SELECT COUNT(*) AS n FROM users`)
        .get() as { n: number };
      assert.equal(after.n, before.n, "must not mint a new guest");
    } finally {
      await close();
    }
  });

  test("Bearer wins over cookie when both valid; stale Bearer falls back to cookie", async () => {
    const { base, close } = await listenApp();
    try {
      const aRes = await fetch(`${base}/api/account/bootstrap`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "NineLock",
        },
        body: JSON.stringify({}),
      });
      const a = (await aRes.json()) as { userId: string; deviceToken: string };

      const bRes = await fetch(`${base}/api/account/bootstrap`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "NineLock",
        },
        body: JSON.stringify({}),
      });
      const b = (await bRes.json()) as { userId: string; deviceToken: string };
      assert.notEqual(a.userId, b.userId);

      // Valid Bearer A + cookie B → A wins.
      const win = await fetch(
        `${base}/api/account/handle/available?handle=tokwin1`,
        {
          headers: {
            Authorization: `Bearer ${a.deviceToken}`,
            Cookie: `${DEVICE_TOKEN_COOKIE}=${encodeURIComponent(b.deviceToken)}`,
            "X-Requested-With": "NineLock",
          },
        },
      );
      assert.equal(win.status, 200);
      // Cookie should be refreshed to Bearer A's token.
      const setCookie = win.headers.get("set-cookie") ?? "";
      assert.match(setCookie, new RegExp(DEVICE_TOKEN_COOKIE));
      const nv = (setCookie.split(";")[0] ?? "").trim();
      const tokenFromCookie = decodeURIComponent(
        nv.slice(`${DEVICE_TOKEN_COOKIE}=`.length),
      );
      assert.equal(tokenFromCookie, a.deviceToken);

      // Stale Bearer + valid cookie B → cookie wins.
      const fallback = await fetch(
        `${base}/api/account/handle/available?handle=tokwin2`,
        {
          headers: {
            Authorization: `Bearer stale-token-not-real-zzzz`,
            Cookie: `${DEVICE_TOKEN_COOKIE}=${encodeURIComponent(b.deviceToken)}`,
            "X-Requested-With": "NineLock",
          },
        },
      );
      assert.equal(fallback.status, 200);
    } finally {
      await close();
    }
  });

  test("logout and delete clear the cookie", async () => {
    const { base, close } = await listenApp();
    try {
      const boot = await fetch(`${base}/api/account/bootstrap`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "NineLock",
        },
        body: JSON.stringify({}),
      });
      const snap = (await boot.json()) as { deviceToken: string };
      const cookie = cookieHeaderFromSetCookie(boot.headers.get("set-cookie"));

      const logout = await fetch(`${base}/api/account/logout`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${snap.deviceToken}`,
          "Content-Type": "application/json",
          "X-Requested-With": "NineLock",
          Cookie: cookie!,
        },
      });
      assert.equal(logout.status, 200);
      const logoutCookie = logout.headers.get("set-cookie") ?? "";
      assert.match(logoutCookie, /Max-Age=0/i);

      const delBoot = await fetch(`${base}/api/account/bootstrap`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "NineLock",
        },
        body: JSON.stringify({}),
      });
      const delSnap = (await delBoot.json()) as { deviceToken: string };
      const del = await fetch(`${base}/api/account`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${delSnap.deviceToken}`,
          "Content-Type": "application/json",
          "X-Requested-With": "NineLock",
        },
      });
      assert.equal(del.status, 200);
      const delCookie = del.headers.get("set-cookie") ?? "";
      assert.match(delCookie, /Max-Age=0/i);
    } finally {
      await close();
    }
  });

  test("cookie-only mutating request without CSRF signal is rejected", async () => {
    const { base, close } = await listenApp();
    try {
      const boot = await fetch(`${base}/api/account/bootstrap`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const cookie = cookieHeaderFromSetCookie(boot.headers.get("set-cookie"));
      assert.ok(cookie);

      const denied = await fetch(`${base}/api/account/recovery-code`, {
        method: "POST",
        headers: { Cookie: cookie! },
      });
      assert.equal(denied.status, 403);

      const allowed = await fetch(`${base}/api/account/recovery-code`, {
        method: "POST",
        headers: {
          Cookie: cookie!,
          "Content-Type": "application/json",
        },
        body: "{}",
      });
      assert.equal(allowed.status, 200);
    } finally {
      await close();
    }
  });
});

describe("Option 2 — browser kind + auto-release + banner", () => {
  test("browser-kind classifier", () => {
    assert.equal(
      classifyBrowserKind(
        "Mozilla/5.0 ... WhatsApp/2.24.0 Android",
      ),
      "whatsapp",
    );
    assert.equal(
      classifyBrowserKind("Mozilla/5.0 Instagram 300.0.0 Android"),
      "other_inapp",
    );
    assert.equal(
      classifyBrowserKind("Mozilla/5.0 FBAN/FBAV Android"),
      "other_inapp",
    );
    assert.equal(
      classifyBrowserKind("Mozilla/5.0 Telegram-Android"),
      "other_inapp",
    );
    assert.equal(
      classifyBrowserKind(
        "Mozilla/5.0 (Linux; Android 10; wv) AppleWebKit/537.36",
      ),
      "other_inapp",
    );
    assert.equal(
      classifyBrowserKind(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X) Chrome/120.0.0.0",
      ),
      "browser",
    );
    // Explicit native header wins over any UA.
    assert.equal(
      classifyBrowserKind("Mozilla/5.0 Chrome/120", "app"),
      "app",
    );
    assert.equal(
      classifyBrowserKind("Mozilla/5.0 WhatsApp/2", "app"),
      "app",
    );
    assert.equal(classifyClientBrowserKind("WhatsApp/2"), "whatsapp");
    assert.equal(classifyClientBrowserKind("Chrome/120"), "browser");
  });

  test("migration is additive and safe to run twice", () => {
    const db = getSocialDb();
    migrateSocialDb(db);
    migrateSocialDb(db);
    const cols = db.prepare(`PRAGMA table_info(users)`).all() as {
      name: string;
    }[];
    const names = cols.map((c) => c.name);
    assert.ok(names.includes("browser_kind"));
    assert.ok(names.includes("ephemeral"));
  });

  test("auto-release: qualifying NEW account + pending friends; blocks accepted/gifts/coins; never pre-cutoff", () => {
    const db = getSocialDb();
    const now = Date.now();
    const idle = now - EPHEMERAL_HANDLE_IDLE_MS - 1000;

    // Qualifying ephemeral account with a PENDING friend request.
    const guest = bootstrapAccount(
      db,
      { ephemeral: true, browserKind: "browser", displayName: "Eph" },
      now - EPHEMERAL_HANDLE_IDLE_MS - 60_000,
    );
    const guestUser = findUserByToken(db, guest.deviceToken!)!;
    assert.equal(setHandle(db, guestUser, "eph_free", now - 50_000).ok, true);
    db.prepare(`UPDATE users SET last_seen_at = ? WHERE id = ?`).run(
      idle,
      guestUser.id,
    );

    const other = bootstrapAccount(db, { displayName: "Pal" }, now);
    const otherUser = findUserByToken(db, other.deviceToken!)!;
    assert.equal(setHandle(db, otherUser, "pal_lock", now).ok, true);
    const req = sendFriendRequest(
      db,
      findUserById(db, otherUser.id)!,
      { handle: "eph_free" },
      now,
    );
    assert.equal(req.ok, true);

    const released = runEphemeralHandleRelease(db, now);
    assert.ok(released.released >= 1);
    const after = findUserById(db, guestUser.id)!;
    assert.equal(after.handle, null);
    assert.equal(after.handle_lower, null);
    const pendingLeft = db
      .prepare(
        `SELECT COUNT(*) AS n FROM friendships WHERE status = 'pending' AND (requester_id = ? OR addressee_id = ?)`,
      )
      .get(guestUser.id, guestUser.id) as { n: number };
    assert.equal(pendingLeft.n, 0);

    // Accepted friendship blocks.
    const kept = bootstrapAccount(
      db,
      { ephemeral: true, browserKind: "whatsapp" },
      now - EPHEMERAL_HANDLE_IDLE_MS - 60_000,
    );
    const keptUser = findUserByToken(db, kept.deviceToken!)!;
    assert.equal(setHandle(db, keptUser, "kept_acc", now - 50_000).ok, true);
    db.prepare(`UPDATE users SET last_seen_at = ? WHERE id = ?`).run(
      idle,
      keptUser.id,
    );
    const friend = bootstrapAccount(db, {}, now);
    const friendUser = findUserByToken(db, friend.deviceToken!)!;
    assert.equal(setHandle(db, friendUser, "friend_ok", now).ok, true);
    const fr = sendFriendRequest(
      db,
      findUserById(db, keptUser.id)!,
      { handle: "friend_ok" },
      now + 1,
    );
    assert.equal(fr.ok, true);
    if (fr.ok) {
      db.prepare(
        `UPDATE friendships SET status = 'accepted', responded_at = ? WHERE id = ?`,
      ).run(now, fr.friendshipId);
    }
    const blockedAccepted = runEphemeralHandleRelease(db, now);
    assert.equal(
      findUserById(db, keptUser.id)!.handle,
      "kept_acc",
    );
    assert.equal(blockedAccepted.released, 0);

    // Gift redemption blocks.
    const gifted = bootstrapAccount(
      db,
      { ephemeral: true, browserKind: "other_inapp" },
      now - EPHEMERAL_HANDLE_IDLE_MS - 60_000,
    );
    const giftedUser = findUserByToken(db, gifted.deviceToken!)!;
    assert.equal(setHandle(db, giftedUser, "gift_blk", now - 50_000).ok, true);
    db.prepare(`UPDATE users SET last_seen_at = ? WHERE id = ?`).run(
      idle,
      giftedUser.id,
    );
    db.prepare(
      `INSERT INTO gift_codes(code, coins, kind, max_redemptions, redeemed_count, created_at, disabled)
       VALUES ('ABCDEFGH', 50, 'multi', 10, 1, ?, 0)`,
    ).run(now);
    db.prepare(
      `INSERT INTO gift_code_redemptions(id, code, user_id, coins, redeemed_at)
       VALUES (?, 'ABCDEFGH', ?, 50, ?)`,
    ).run(`red-${giftedUser.id}`, giftedUser.id, now);
    runEphemeralHandleRelease(db, now);
    assert.equal(findUserById(db, giftedUser.id)!.handle, "gift_blk");

    // Coins spent blocks.
    const spender = bootstrapAccount(
      db,
      { ephemeral: true, browserKind: "browser" },
      now - EPHEMERAL_HANDLE_IDLE_MS - 60_000,
    );
    const spenderUser = findUserByToken(db, spender.deviceToken!)!;
    assert.equal(setHandle(db, spenderUser, "coin_blk", now - 50_000).ok, true);
    db.prepare(`UPDATE users SET last_seen_at = ? WHERE id = ?`).run(
      idle,
      spenderUser.id,
    );
    db.prepare(
      `INSERT INTO user_consumables(user_id, streak_freeze, archive_ticket, vault_hint, coins_spent, updated_at)
       VALUES (?, 0, 0, 0, 25, ?)`,
    ).run(spenderUser.id, now);
    runEphemeralHandleRelease(db, now);
    assert.equal(findUserById(db, spenderUser.id)!.handle, "coin_blk");

    // Pre-cutoff (browser_kind NULL) never released even if ephemeral=1.
    const legacy = bootstrapAccount(db, { ephemeral: true }, now);
    const legacyUser = findUserByToken(db, legacy.deviceToken!)!;
    assert.equal(setHandle(db, legacyUser, "legacy_9", now).ok, true);
    db.prepare(
      `UPDATE users SET browser_kind = NULL, ephemeral = 1, last_seen_at = ? WHERE id = ?`,
    ).run(idle, legacyUser.id);
    runEphemeralHandleRelease(db, now);
    assert.equal(findUserById(db, legacyUser.id)!.handle, "legacy_9");
  });

  test("auto-release: more than 10 games, DMs, or a recovery code block release", () => {
    const db = getSocialDb();
    const now = Date.now();
    const idle = now - EPHEMERAL_HANDLE_IDLE_MS - 1000;

    function qualify(handle: string) {
      const snap = bootstrapAccount(
        db,
        { ephemeral: true, browserKind: "browser", displayName: handle },
        now - EPHEMERAL_HANDLE_IDLE_MS - 60_000,
      );
      const user = findUserByToken(db, snap.deviceToken!)!;
      assert.equal(setHandle(db, user, handle, now - 50_000).ok, true);
      db.prepare(`UPDATE users SET last_seen_at = ? WHERE id = ?`).run(idle, user.id);
      return findUserById(db, user.id)!;
    }

    const gamesUser = qualify("games_blk");
    for (let i = 0; i < 11; i += 1) {
      db.prepare(
        `INSERT INTO match_stat_events (
           match_id, user_id, mode, outcome, started_at, gold_guess_medals, silver_guess_medals
         ) VALUES (?, ?, 'multiplayer', 'solved', ?, 0, 0)`,
      ).run(`m-${gamesUser.id}-${i}`, gamesUser.id, now);
    }
    runEphemeralHandleRelease(db, now);
    assert.equal(findUserById(db, gamesUser.id)!.handle, "games_blk");

    const dmUser = qualify("dm_blkxx");
    const peer = bootstrapAccount(db, { displayName: "Peer" }, now);
    const peerUser = findUserByToken(db, peer.deviceToken!)!;
    db.prepare(
      `INSERT INTO direct_messages (
         id, sender_id, recipient_id, kind, body, created_at, expires_at
       ) VALUES (?, ?, ?, 'text', 'hi', ?, ?)`,
    ).run(`dm-${dmUser.id}`, dmUser.id, peerUser.id, now, now + 86_400_000);
    runEphemeralHandleRelease(db, now);
    assert.equal(findUserById(db, dmUser.id)!.handle, "dm_blkxx");

    const recUser = qualify("rec_blkx");
    db.prepare(
      `INSERT INTO recovery_tokens (user_id, code_hash, created_at) VALUES (?, ?, ?)`,
    ).run(recUser.id, `hash-${recUser.id}`, now);
    runEphemeralHandleRelease(db, now);
    assert.equal(findUserById(db, recUser.id)!.handle, "rec_blkx");
  });

  test("banner detection logic + exact copy keys", async () => {
    assert.equal(
      copy.ephemeralBannerBody,
      "This browser may not keep your data, so your nickname could be lost. Open Nine Lock in your regular browser or in the app.",
    );
    assert.equal(
      hebrew.ephemeralBannerBody,
      "נראה שהדפדפן הזה לא שומר נתונים, ולכן הכינוי עלול ללכת לאיבוד. כדאי לפתוח את Nine Lock בדפדפן הרגיל או באפליקציה.",
    );

    const win = new Window({ url: "https://nine-lock.fly.dev/" });
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: win,
    });
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: {
        userAgent:
          "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 WhatsApp/2.24",
        storage: undefined,
      },
    });
    resetEphemeralBannerForTests();
    assert.equal(await detectEphemeralSession(), true);
    assert.equal(isEphemeralBannerDismissed(), false);
    dismissEphemeralBanner();
    assert.equal(isEphemeralBannerDismissed(), true);

    const privacy = readFileSync(
      path.join(repoRoot, "docs/legal/privacy-policy.md"),
      "utf8",
    );
    assert.match(privacy, /ninelock_dt/);
    assert.match(privacy, /31\.12\.2026/);
    assert.match(privacy, /encrypted at rest/i);
    assert.match(privacy, /מוצפנים במנוחה/);
    assert.match(privacy, /5 days/);
    assert.match(privacy, /5 ימים/);
    assert.doesNotMatch(privacy, /TODO\(prodmon\)/);
    assert.doesNotMatch(privacy, /\*\*No cookies\.\*\*/);
  });

  test("openSocialDb on legacy file still migrates columns twice safely", () => {
    const file = tempDbPath();
    const db1 = openSocialDb(file);
    db1.close();
    const db2 = openSocialDb(file);
    migrateSocialDb(db2);
    const cols = db2.prepare(`PRAGMA table_info(users)`).all() as {
      name: string;
    }[];
    assert.ok(cols.some((c) => c.name === "browser_kind"));
    db2.close();
  });
});

describe("native Capacitor browser_kind=app", () => {
  test("X-NineLock-Client: app stores browser_kind app on bootstrap", async () => {
    const { base, close } = await listenApp();
    try {
      const res = await fetch(`${base}/api/account/bootstrap`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "NineLock",
          "X-NineLock-Client": "app",
          "User-Agent": "Mozilla/5.0 Chrome/120.0.0.0",
        },
        body: JSON.stringify({}),
      });
      assert.equal(res.status, 200);
      const snap = (await res.json()) as { userId: string };
      const row = findUserById(getSocialDb(), snap.userId)!;
      assert.equal(row.browser_kind, "app");
    } finally {
      await close();
    }
  });
});

describe("gift redemption FK + account delete", () => {
  test("deleting an account that redeemed a gift code succeeds; limits hold", () => {
    const db = getSocialDb();
    migrateGiftCodeRedemptionsCascade(db);
    migrateGiftCodeRedemptionsCascade(db); // idempotent

    const now = Date.now();
    db.prepare(
      `INSERT INTO gift_codes(code, coins, kind, max_redemptions, redeemed_count, created_at, disabled)
       VALUES ('ABCD2345', 40, 'multi', 3, 0, ?, 0)`,
    ).run(now);

    const boot = bootstrapAccount(db, { displayName: "Gifter" }, now);
    const user = findUserByToken(db, boot.deviceToken!)!;
    const redeemed = redeemGiftCode(db, user.id, "ABCD2345", now);
    assert.equal(redeemed.ok, true);

    const beforeCount = db
      .prepare(`SELECT redeemed_count AS n FROM gift_codes WHERE code = ?`)
      .get("ABCD2345") as { n: number };
    assert.equal(beforeCount.n, 1);

    assert.doesNotThrow(() => deleteAccount(db, user.id));
    assert.equal(findUserById(db, user.id), null);

    const redemptions = db
      .prepare(`SELECT COUNT(*) AS n FROM gift_code_redemptions WHERE user_id = ?`)
      .get(user.id) as { n: number };
    assert.equal(redemptions.n, 0);

    // redeemed_count not decremented — caps still hold.
    const afterCount = db
      .prepare(`SELECT redeemed_count AS n FROM gift_codes WHERE code = ?`)
      .get("ABCD2345") as { n: number };
    assert.equal(afterCount.n, 1);
  });
});

describe("privacy policy update notice", () => {
  test("dismiss key + exact copy + CSS no-wrap at 360px", () => {
    assert.equal(
      PRIVACY_NOTICE_DISMISS_KEY,
      "ninelock_privacy_notice_v2026_12_31",
    );

    const win = new Window({ url: "https://nine-lock.fly.dev/" });
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: win,
    });
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: win.localStorage,
    });
    resetPrivacyNoticeForTests();
    assert.equal(isPrivacyNoticeDismissed(), false);
    dismissPrivacyNotice();
    assert.equal(isPrivacyNoticeDismissed(), true);
    assert.equal(safeLocalStorage.getItem(PRIVACY_NOTICE_DISMISS_KEY), "1");

    const src = readFileSync(
      path.join(repoRoot, "client/src/social/PrivacyPolicyNotice.tsx"),
      "utf8",
    );
    assert.match(
      src,
      /We updated our privacy policy: one essential cookie keeps your @handle\./,
    );
    assert.match(
      src,
      /עדכנו את מדיניות הפרטיות: עוגייה הכרחית אחת שומרת את הכינוי שלכם\./,
    );
    assert.match(src, /Read it/);
    assert.match(src, /למדיניות/);

    const css = readFileSync(
      path.join(repoRoot, "client/src/styles/global.css"),
      "utf8",
    );
    const copyBlock = css.slice(
      css.indexOf(".nl-privacy-notice__copy"),
      css.indexOf(".nl-privacy-notice__link"),
    );
    assert.match(copyBlock, /flex:\s*1 1 auto/);
    assert.match(copyBlock, /min-width:\s*0/);
    assert.doesNotMatch(copyBlock, /white-space:\s*nowrap/);
    assert.doesNotMatch(copyBlock, /text-overflow:\s*ellipsis/);
    assert.doesNotMatch(copyBlock, /overflow:\s*hidden/);
    assert.match(css, /\.nl-privacy-notice__link[\s\S]*?width:\s*auto/);
    assert.match(css, /\.nl-privacy-notice__link[\s\S]*?flex:\s*0 0 auto/);
    assert.match(css, /\.nl-privacy-notice__close[\s\S]*?width:\s*auto/);
    assert.match(css, /\.nl-privacy-notice__close[\s\S]*?flex:\s*0 0 auto/);
  });
});

describe("smoke selectors unchanged", () => {
  test("android-emulator-smoke gift/settings selectors intact", () => {
    const smoke = readFileSync(
      path.join(repoRoot, "scripts/android-emulator-smoke.mjs"),
      "utf8",
    );
    assert.match(smoke, /\.settings-gear/);
    assert.match(smoke, /\.settings-gift-input/);
    assert.match(smoke, /data-testid="confirm-yes"/);
  });
});
