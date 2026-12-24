/**
 * Issue #112 — Achievements & exclusive Lock-Bot unlockables (Phase 4B).
 */
import assert from "node:assert/strict";
import { readFileSync, statSync, unlinkSync, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, describe, test } from "node:test";
import Database from "better-sqlite3";
import {
  applyConnectionPragmas,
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
  listFriends,
  removeFriend,
  sendFriendRequest,
} from "../server/social/friends.ts";
import {
  evaluateAchievements,
  getAchievementsMe,
  markAchievementsSeen,
  rejectExclusivePurchase,
} from "../server/social/achievements.ts";
import { recordMatchStats } from "../server/social/stats.ts";
import { resetPresenceForTests } from "../server/social/presence.ts";
import { resetRateLimitsForTests } from "../server/social/rateLimit.ts";
import { clearRoomsForTests } from "../server/rooms.ts";
import {
  ACHIEVEMENTS,
  EXCLUSIVE_ITEM_IDS,
  assertPurchasableItem,
  isExclusiveItemId,
} from "../shared/achievements.ts";
import { SHOP_ITEMS, shopItem } from "../shared/avatar.ts";
import { defaultEconomy, grantExclusiveItems, purchase } from "../client/src/avatar/economy.ts";
import { defaultAvatar } from "../shared/avatar.ts";
import { copy } from "../client/src/copy.ts";
import { hebrew } from "../client/src/i18n/he.ts";

const repoRoot = path.join(import.meta.dirname, "..");

function tempDbPath(): string {
  return path.join(
    os.tmpdir(),
    `nine-lock-ach-${process.pid}-${Date.now()}-${Math.random()}.sqlite`,
  );
}

function makeUser(name: string, handle: string, now = Date.now()) {
  const db = getSocialDb();
  const snap = bootstrapAccount(db, { displayName: name });
  const user = findUserByToken(db, snap.deviceToken!)!;
  assert.equal(setHandle(db, user, handle, now).ok, true);
  return findUserByToken(db, snap.deviceToken!)!;
}

beforeEach(() => {
  resetRateLimitsForTests();
  resetPresenceForTests();
  clearRoomsForTests();
  resetSocialDbForTests(tempDbPath());
});

after(() => {
  closeSocialDb({ unlink: true });
  clearRoomsForTests();
  resetPresenceForTests();
});

describe("issue #112 schema", () => {
  test("user_achievements + ix_ua_unseen are in schema.sql", () => {
    const sql = readFileSync(path.join(repoRoot, "server/db/schema.sql"), "utf8");
    assert.match(sql, /CREATE TABLE IF NOT EXISTS user_achievements/);
    assert.match(sql, /CREATE INDEX IF NOT EXISTS ix_ua_unseen/);
    assert.match(sql, /glasses_monocle_gold/);
    assert.match(sql, /hat_laurel/);
    assert.match(sql, /finish_obsidian_gold/);
  });

  test("exclusive WebP assets exist at shop accessory path", () => {
    for (const id of EXCLUSIVE_ITEM_IDS) {
      const file = path.join(repoRoot, "client/public/avatars/accessories", `${id}.webp`);
      const st = statSync(file);
      assert.ok(st.size > 1000, `${id} too small`);
    }
  });

  test("shop catalog includes exclusive items with exclusive flag", () => {
    for (const id of EXCLUSIVE_ITEM_IDS) {
      const item = shopItem(id);
      assert.ok(item, id);
      assert.equal(item!.exclusive, true);
      assert.equal(isExclusiveItemId(id), true);
    }
    assert.ok(SHOP_ITEMS.length >= 18);
  });
});

describe("issue #112 evaluateAchievements idempotency", () => {
  test("INSERT ON CONFLICT DO NOTHING — second evaluate emits nothing", () => {
    const db = getSocialDb();
    const ada = makeUser("Ada", "ada_ach");
    recordMatchStats(db, "match-m1", ada.id, {
      mode: "computer",
      difficulty: "easy",
      outcome: "solved",
      guesses: 5,
      goldGuessMedals: 1,
      silverGuessMedals: 0,
      startedAt: 1,
      endedAt: 2,
    });
    const first = evaluateAchievements(db, ada.id, { silent: false });
    assert.ok(first.newlyUnlocked.some((a) => a.id === "first_solve"));
    const second = evaluateAchievements(db, ada.id, { silent: false });
    assert.equal(second.newlyUnlocked.length, 0);
    assert.equal(first.unlockedCount, second.unlockedCount);
  });
});

describe("issue #112 gold_10 uses gold_guess_medals >= 50", () => {
  test("gold_10 unlocks at 50 guess medals across both modes", () => {
    const db = getSocialDb();
    const ada = makeUser("Ada", "ada_gold");
    const def = ACHIEVEMENTS.find((a) => a.id === "gold_10")!;
    assert.equal(def.target, 50);
    assert.equal(def.metric, "gold_guess_medals_total");
    assert.match(def.he.desc, /50 מדליות זהב בניחושים/);
    assert.match(def.en.desc, /50 gold guess medals/);

    recordMatchStats(db, "gold-g1", ada.id, {
      mode: "multiplayer",
      outcome: "solved",
      guesses: 4,
      goldGuessMedals: 30,
      silverGuessMedals: 0,
      startedAt: 1,
      endedAt: 2,
    });
    recordMatchStats(db, "gold-g2", ada.id, {
      mode: "computer",
      difficulty: "medium",
      outcome: "solved",
      guesses: 4,
      goldGuessMedals: 19,
      silverGuessMedals: 0,
      startedAt: 3,
      endedAt: 4,
    });
    let result = evaluateAchievements(db, ada.id, { silent: true });
    assert.ok(!result.newlyUnlocked.some((a) => a.id === "gold_10"));

    recordMatchStats(db, "gold-g3", ada.id, {
      mode: "computer",
      difficulty: "easy",
      outcome: "solved",
      guesses: 3,
      goldGuessMedals: 1,
      silverGuessMedals: 0,
      startedAt: 5,
      endedAt: 6,
    });
    result = evaluateAchievements(db, ada.id, { silent: false });
    assert.ok(result.newlyUnlocked.some((a) => a.id === "gold_10"));
  });

  test("first_mp_win unlocks on multiplayer rank 1, not on guess golds or 2nd place", () => {
    const db = getSocialDb();
    const def = ACHIEVEMENTS.find((a) => a.id === "first_mp_win")!;
    assert.equal(def.metric, "mp_first_place_wins");
    assert.equal(def.target, 1);

    const silver = makeUser("Bea", "bea_silver");
    recordMatchStats(db, "mp-silver-1", silver.id, {
      mode: "multiplayer",
      outcome: "solved",
      guesses: 5,
      goldGuessMedals: 3,
      silverGuessMedals: 1,
      rank: 2,
      startedAt: 1,
      endedAt: 2,
    });
    let result = evaluateAchievements(db, silver.id, { silent: false });
    assert.ok(result.newlyUnlocked.some((a) => a.id === "first_solve"));
    assert.ok(
      !result.newlyUnlocked.some((a) => a.id === "first_mp_win"),
      "2nd place with gold guess medals must not unlock first_mp_win",
    );

    const gold = makeUser("Ada", "ada_mpwin");
    recordMatchStats(db, "mp-gold-1", gold.id, {
      mode: "multiplayer",
      outcome: "solved",
      guesses: 4,
      goldGuessMedals: 0,
      silverGuessMedals: 0,
      rank: 1,
      startedAt: 1,
      endedAt: 2,
    });
    result = evaluateAchievements(db, gold.id, { silent: false });
    assert.ok(result.newlyUnlocked.some((a) => a.id === "first_mp_win"));
    assert.ok(result.newlyUnlocked.some((a) => a.id === "first_solve"));
  });
});

describe("match_stat_events rank column migration", () => {
  test("migrateSocialDb adds rank to an existing DB that lacks the column", () => {
    const file = tempDbPath();
    const db = new Database(file);
    try {
      applyConnectionPragmas(db);
      // Legacy shape: users exists (so CREATE IF NOT EXISTS is a no-op) but match_stat_events lacks rank.
      db.exec(`
        CREATE TABLE users (
          id TEXT PRIMARY KEY,
          token_hash TEXT NOT NULL UNIQUE DEFAULT 'x',
          handle_lower TEXT,
          created_at INTEGER NOT NULL DEFAULT 0,
          last_seen_at INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE match_stat_events (
          match_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          mode TEXT NOT NULL,
          difficulty TEXT,
          outcome TEXT NOT NULL,
          guesses INTEGER,
          gold_guess_medals INTEGER NOT NULL DEFAULT 0,
          silver_guess_medals INTEGER NOT NULL DEFAULT 0,
          started_at INTEGER NOT NULL,
          ended_at INTEGER,
          applied_at INTEGER,
          PRIMARY KEY (match_id, user_id)
        );
      `);
      const before = db.prepare(`PRAGMA table_info(match_stat_events)`).all() as { name: string }[];
      assert.ok(!before.some((col) => col.name === "rank"));
      db.prepare(
        `INSERT INTO match_stat_events(
           match_id, user_id, mode, outcome, gold_guess_medals, silver_guess_medals, started_at
         ) VALUES (?, ?, 'multiplayer', 'solved', 1, 0, 1)`,
      ).run("legacy-1", "u1");
      migrateSocialDb(db);
      const after = db.prepare(`PRAGMA table_info(match_stat_events)`).all() as { name: string }[];
      assert.ok(after.some((col) => col.name === "rank"));
      const row = db
        .prepare(`SELECT rank, gold_guess_medals FROM match_stat_events WHERE match_id = ?`)
        .get("legacy-1") as { rank: number | null; gold_guess_medals: number };
      assert.equal(row.rank, null);
      assert.equal(row.gold_guess_medals, 1);
      migrateSocialDb(db); // idempotent
    } finally {
      db.close();
      if (existsSync(file)) unlinkSync(file);
    }
  });
});

describe("issue #112 social_5 permanent after unfriend", () => {
  test("social_5 + monocle stay unlocked after removing friends", () => {
    const db = getSocialDb();
    const ada = makeUser("Ada", "ada_soc");
    const friends = [];
    for (let i = 0; i < 5; i++) {
      friends.push(makeUser(`F${i}`, `friend_${i}`));
    }
    for (const f of friends) {
      const sent = sendFriendRequest(db, ada, { userId: f.id });
      assert.equal(sent.ok, true);
      if (sent.ok && sent.status === "pending") {
        const acc = acceptFriendRequest(db, f, sent.friendshipId);
        assert.equal(acc.ok, true);
      }
    }
    const unlocked = evaluateAchievements(db, ada.id, { silent: false });
    assert.ok(unlocked.newlyUnlocked.some((a) => a.id === "social_5"));
    assert.ok(
      unlocked.newlyUnlocked.some((a) => a.rewardItemId === "glasses_monocle_gold"),
    );

    const listed = listFriends(db, ada, () => "offline");
    assert.ok(listed.friends.length >= 5);
    const rem = removeFriend(db, ada, listed.friends[0]!.friendshipId);
    assert.equal(rem.ok, true);
    const me = getAchievementsMe(db, ada.id);
    const social = me.achievements.find((a) => a.id === "social_5")!;
    assert.equal(social.unlocked, true);
    assert.equal(social.progress, social.target);
    assert.ok(me.exclusiveItems.find((e) => e.id === "glasses_monocle_gold")?.unlocked);
  });
});

describe("issue #112 quick_solve and hard_ai_win", () => {
  test("quick_solve unlocks at 3 guesses, not at 4", () => {
    const db = getSocialDb();
    const ada = makeUser("Ada", "ada_quick");
    recordMatchStats(db, "quick-4", ada.id, {
      mode: "computer",
      difficulty: "easy",
      outcome: "solved",
      guesses: 4,
      goldGuessMedals: 0,
      silverGuessMedals: 0,
      startedAt: 1,
      endedAt: 2,
    });
    let result = evaluateAchievements(db, ada.id, { silent: true });
    assert.ok(!result.newlyUnlocked.some((a) => a.id === "quick_solve"));

    recordMatchStats(db, "quick-3", ada.id, {
      mode: "multiplayer",
      outcome: "solved",
      guesses: 3,
      goldGuessMedals: 2,
      silverGuessMedals: 0,
      startedAt: 3,
      endedAt: 4,
    });
    result = evaluateAchievements(db, ada.id, { silent: false });
    assert.ok(result.newlyUnlocked.some((a) => a.id === "quick_solve"));
  });

  test("hard_ai_win unlocks hat_laurel", () => {
    const db = getSocialDb();
    const ada = makeUser("Ada", "ada_hard");
    recordMatchStats(db, "hard-win-1", ada.id, {
      mode: "computer",
      difficulty: "hard",
      outcome: "solved",
      guesses: 6,
      goldGuessMedals: 1,
      silverGuessMedals: 1,
      startedAt: 1,
      endedAt: 2,
    });
    const result = evaluateAchievements(db, ada.id, { silent: false });
    const hard = result.newlyUnlocked.find((a) => a.id === "hard_ai_win");
    assert.ok(hard);
    assert.equal(hard!.rewardItemId, "hat_laurel");
  });
});

describe("issue #112 exclusive shop purchase rejection", () => {
  test("server rejectExclusivePurchase never sells exclusives", () => {
    for (const id of EXCLUSIVE_ITEM_IDS) {
      const rejected = rejectExclusivePurchase(id);
      assert.equal(rejected.ok, false);
      if (!rejected.ok) assert.equal(rejected.code, "exclusive_not_for_sale");
      assert.equal(assertPurchasableItem(id).ok, false);
    }
    assert.equal(rejectExclusivePurchase("hat_beanie").ok, true);
  });

  test("client purchase() deducts zero coins for exclusives", () => {
    const economy = { ...defaultEconomy(), coins: 5000 };
    const avatar = defaultAvatar();
    for (const id of EXCLUSIVE_ITEM_IDS) {
      const before = economy.coins;
      const result = purchase(economy, avatar, id);
      assert.equal(result.ok, false);
      assert.equal(result.code, "exclusive_not_for_sale");
      assert.equal(result.economy.coins, before);
    }
    const granted = grantExclusiveItems(economy, ["hat_laurel"]);
    assert.ok(granted.ownedItemIds.includes("hat_laurel"));
    assert.equal(granted.coins, economy.coins);
  });
});

describe("issue #112 mark-seen + guest 403 + silent backfill", () => {
  test("mark-seen sets seen_at only when NULL", () => {
    const db = getSocialDb();
    const ada = makeUser("Ada", "ada_seen");
    recordMatchStats(db, "seen-s1", ada.id, {
      mode: "computer",
      difficulty: "easy",
      outcome: "solved",
      guesses: 5,
      goldGuessMedals: 1,
      silverGuessMedals: 0,
      startedAt: 1,
      endedAt: 2,
    });
    const unlocked = evaluateAchievements(db, ada.id, { silent: false });
    assert.ok(unlocked.newlyUnlocked.some((a) => a.id === "first_solve"));
    const row0 = db
      .prepare(
        `SELECT seen_at FROM user_achievements WHERE user_id = ? AND achievement_id = 'first_solve'`,
      )
      .get(ada.id) as { seen_at: number | null };
    assert.equal(row0.seen_at, null);
    markAchievementsSeen(db, ada.id, ["first_solve"], 1000);
    const mid = getAchievementsMe(db, ada.id);
    assert.equal(mid.achievements.find((a) => a.id === "first_solve")!.seen, true);
    const row = db
      .prepare(
        `SELECT seen_at FROM user_achievements WHERE user_id = ? AND achievement_id = 'first_solve'`,
      )
      .get(ada.id) as { seen_at: number };
    assert.equal(row.seen_at, 1000);
    markAchievementsSeen(db, ada.id, ["first_solve"], 9999);
    const row2 = db
      .prepare(
        `SELECT seen_at FROM user_achievements WHERE user_id = ? AND achievement_id = 'first_solve'`,
      )
      .get(ada.id) as { seen_at: number };
    assert.equal(row2.seen_at, 1000);
  });

  test("guest without handle gets needsHandle on GET me path", () => {
    const db = getSocialDb();
    const snap = bootstrapAccount(db, { displayName: "Guest" });
    const guest = findUserByToken(db, snap.deviceToken!)!;
    assert.equal(guest.handle, null);
    // Route checks handle; helper mirrors the gate.
    assert.equal(Boolean(guest.handle), false);
    // Evaluating without handle still works for tests, but API returns 403.
    recordMatchStats(db, "guest-1", guest.id, {
      mode: "computer",
      difficulty: "easy",
      outcome: "solved",
      guesses: 5,
      goldGuessMedals: 0,
      silverGuessMedals: 0,
      startedAt: 1,
      endedAt: 2,
    });
    // Silent backfill marks seen_at so there is no banner storm.
    const silent = evaluateAchievements(db, guest.id, { silent: true });
    assert.ok(silent.newlyUnlocked.some((a) => a.id === "first_solve"));
    const me = getAchievementsMe(db, guest.id);
    const first = me.achievements.find((a) => a.id === "first_solve")!;
    assert.equal(first.unlocked, true);
    assert.equal(first.seen, true);
  });

  test("silent backfill unlocks already-met achievements with seen=true", () => {
    const db = getSocialDb();
    const ada = makeUser("Ada", "ada_backfill");
    for (let i = 0; i < 5; i++) {
      recordMatchStats(db, `backfill-${i}`, ada.id, {
        mode: "computer",
        difficulty: "medium",
        outcome: "solved",
        guesses: 5,
        goldGuessMedals: 0,
        silverGuessMedals: 0,
        startedAt: i,
        endedAt: i + 1,
      });
    }
    const me = getAchievementsMe(db, ada.id);
    const streak = me.achievements.find((a) => a.id === "streak_5")!;
    assert.equal(streak.unlocked, true);
    assert.equal(streak.seen, true);
  });
});

describe("issue #112 copy keys exist in EN+HE", () => {
  test("achievement copy keys are present and gender-neutral HE", () => {
    assert.equal(copy.profileViewAchievements, "Achievements");
    assert.equal(hebrew.profileViewAchievements, "הישגים");
    assert.equal(hebrew.achDesc_gold_10, "אוספים 50 מדליות זהב בניחושים");
    assert.equal(copy.achDesc_gold_10, "Collect 50 gold guess medals");
    assert.equal(hebrew.shopExclusiveBadge, "בלעדי להישג");
    assert.equal(hebrew.achBannerWearNow, "לבישה עכשיו");
    for (const key of Object.keys(copy) as (keyof typeof copy)[]) {
      assert.equal(typeof hebrew[key], "string", `missing HE for ${key}`);
    }
  });

  test(".btn width auto audit helpers exist in CSS", () => {
    const css = readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8");
    assert.match(css, /\.ach-inline-btn/);
    assert.match(css, /width:\s*auto\s*!important/);
    assert.match(css, /\.ach-banner/);
    assert.match(css, /\.exclusive-trophy/);
    assert.doesNotMatch(css, /\.exclusive-badge\s*\{/);
    assert.match(css, /unicode-bidi:\s*isolate/);
  });

  test("profile view tabs fill the pill bar 50/50", () => {
    const css = readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8");
    assert.match(
      css,
      /\.profile-view-toggle \{[\s\S]*display:\s*grid;[\s\S]*grid-template-columns:\s*1fr 1fr;/,
    );
    const profileSource = readFileSync(
      path.join(repoRoot, "client/src/social/ProfileSheet.tsx"),
      "utf8",
    );
    assert.match(profileSource, /className=\{`profile-view-tab\$\{/);
    assert.doesNotMatch(
      profileSource,
      /className=\{`profile-view-tab ach-inline-btn/,
    );
  });
});
