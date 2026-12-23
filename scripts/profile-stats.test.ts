/**
 * Issue #111 — Profile statistics (guess medals across all tabs).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, describe, test } from "node:test";
import { closeSocialDb, getSocialDb, resetSocialDbForTests } from "../server/db/index.ts";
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
  getFriendStats,
  getStatsBundle,
  recordMatchStats,
  setStatsPublic,
} from "../server/social/stats.ts";
import { resolvePresence, resetPresenceForTests } from "../server/social/presence.ts";
import { resetRateLimitsForTests } from "../server/social/rateLimit.ts";
import { clearRoomsForTests } from "../server/rooms.ts";
import { copy } from "../client/src/copy.ts";
import { hebrew } from "../client/src/i18n/he.ts";

const repoRoot = path.join(import.meta.dirname, "..");

function tempDbPath(): string {
  return path.join(
    os.tmpdir(),
    `nine-lock-stats-${process.pid}-${Date.now()}-${Math.random()}.sqlite`,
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

describe("issue #111 schema", () => {
  test("schema defines match_stat_events, user_stats, user_privacy with guess medals", () => {
    const sql = readFileSync(path.join(repoRoot, "server/db/schema.sql"), "utf8");
    assert.match(sql, /CREATE TABLE IF NOT EXISTS match_stat_events/);
    assert.match(sql, /gold_guess_medals INTEGER NOT NULL DEFAULT 0/);
    assert.match(sql, /silver_guess_medals INTEGER NOT NULL DEFAULT 0/);
    assert.match(sql, /\brank INTEGER\b/);
    assert.match(sql, /CREATE INDEX IF NOT EXISTS ix_mse_user/);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS user_stats/);
    assert.match(sql, /wins_easy INTEGER NOT NULL DEFAULT 0/);
    assert.match(sql, /wins_medium INTEGER NOT NULL DEFAULT 0/);
    assert.match(sql, /wins_hard INTEGER NOT NULL DEFAULT 0/);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS user_privacy/);
    assert.match(sql, /all_current_streak INTEGER NOT NULL DEFAULT 0/);
    assert.match(sql, /stats_public INTEGER NOT NULL DEFAULT 1/);
  });
});

describe("issue #111 recordMatchStats idempotency + aggregation", () => {
  test("double call / reconnect never double-counts", () => {
    const db = getSocialDb();
    const ada = makeUser("Ada", "ada_stats");
    const payload = {
      mode: "multiplayer" as const,
      outcome: "solved" as const,
      guesses: 4,
      goldGuessMedals: 3,
      silverGuessMedals: 5,
      startedAt: Date.now() - 1000,
      endedAt: Date.now(),
    };
    const first = recordMatchStats(db, "match-a", ada.id, payload);
    const second = recordMatchStats(db, "match-a", ada.id, payload);
    assert.equal(first.applied, true);
    assert.equal(second.applied, false);
    const bundle = getStatsBundle(db, ada.id);
    assert.equal(bundle.multiplayer.games, 1);
    assert.equal(bundle.multiplayer.solved, 1);
    assert.equal(bundle.multiplayer.guessMedals.gold, 3);
    assert.equal(bundle.multiplayer.guessMedals.silver, 5);
    assert.equal(bundle.multiplayer.currentStreak, 1);
    assert.equal(bundle.multiplayer.bestStreak, 1);
  });

  test("gold/silver guess medals aggregate across multiplayer + computer and sum in all", () => {
    const db = getSocialDb();
    const ada = makeUser("Ada", "ada_medals");
    recordMatchStats(db, "mp-1", ada.id, {
      mode: "multiplayer",
      outcome: "solved",
      guesses: 2,
      goldGuessMedals: 4,
      silverGuessMedals: 1,
      startedAt: 1,
      endedAt: 2,
    });
    recordMatchStats(db, "cp-1", ada.id, {
      mode: "computer",
      difficulty: "medium",
      outcome: "solved",
      guesses: 3,
      goldGuessMedals: 2,
      silverGuessMedals: 7,
      startedAt: 3,
      endedAt: 4,
    });
    const bundle = getStatsBundle(db, ada.id);
    assert.equal(bundle.multiplayer.guessMedals.gold, 4);
    assert.equal(bundle.multiplayer.guessMedals.silver, 1);
    assert.equal(bundle.computer.guessMedals.gold, 2);
    assert.equal(bundle.computer.guessMedals.silver, 7);
    assert.equal(bundle.all.guessMedals.gold, 6);
    assert.equal(bundle.all.guessMedals.silver, 8);
    assert.equal(bundle.all.games, 2);
    assert.equal(bundle.all.solved, 2);
    assert.equal(bundle.computer.computerWins.medium, 1);
    assert.equal(bundle.computer.computerWins.easy, 0);
  });

  test("solve rate, avgGuesses null when 0 solves, streaks reset on abandon/unsolved", () => {
    const db = getSocialDb();
    const ada = makeUser("Ada", "ada_streak");
    recordMatchStats(db, "streak-1", ada.id, {
      mode: "multiplayer",
      outcome: "solved",
      guesses: 5,
      goldGuessMedals: 1,
      silverGuessMedals: 0,
      startedAt: 1,
      endedAt: 2,
    });
    recordMatchStats(db, "streak-2", ada.id, {
      mode: "computer",
      difficulty: "easy",
      outcome: "solved",
      guesses: 3,
      goldGuessMedals: 0,
      silverGuessMedals: 2,
      startedAt: 3,
      endedAt: 4,
    });
    let bundle = getStatsBundle(db, ada.id);
    assert.equal(bundle.all.games, 2);
    assert.equal(bundle.all.solved, 2);
    assert.equal(bundle.all.solveRate, 100);
    assert.equal(bundle.all.avgGuesses, 4);
    assert.equal(bundle.all.currentStreak, 2);
    assert.equal(bundle.all.bestStreak, 2);
    assert.equal(bundle.computer.computerWins.easy, 1);

    recordMatchStats(db, "streak-3", ada.id, {
      mode: "multiplayer",
      outcome: "abandoned",
      guesses: 1,
      goldGuessMedals: 0,
      silverGuessMedals: 1,
      startedAt: 5,
      endedAt: 6,
    });
    bundle = getStatsBundle(db, ada.id);
    assert.equal(bundle.all.games, 3);
    assert.equal(bundle.all.solved, 2);
    assert.equal(bundle.all.solveRate, 67);
    assert.equal(bundle.all.currentStreak, 0);
    assert.equal(bundle.all.bestStreak, 2);
    assert.equal(bundle.multiplayer.currentStreak, 0);
    assert.equal(bundle.multiplayer.bestStreak, 1);

    const fresh = makeUser("Bo", "bo_zero");
    const empty = getStatsBundle(db, fresh.id);
    assert.equal(empty.all.games, 0);
    assert.equal(empty.all.solveRate, 0);
    assert.equal(empty.all.avgGuesses, null);
  });

  test("handle change preserves stats keyed by user_id", () => {
    const db = getSocialDb();
    const ada = makeUser("Ada", "ada_old");
    recordMatchStats(db, "handle-1", ada.id, {
      mode: "multiplayer",
      outcome: "solved",
      guesses: 2,
      goldGuessMedals: 9,
      silverGuessMedals: 3,
      startedAt: 1,
      endedAt: 2,
    });
    const now = Date.now() + 31 * 24 * 60 * 60 * 1000;
    assert.equal(setHandle(db, ada, "ada_new", now).ok, true);
    const still = getStatsBundle(db, ada.id);
    assert.equal(still.multiplayer.games, 1);
    assert.equal(still.multiplayer.guessMedals.gold, 9);
    assert.equal(still.multiplayer.guessMedals.silver, 3);
  });
});

describe("issue #111 friend privacy + access", () => {
  test("default public; hidden returns no numbers; non-friend/blocked → 403", () => {
    const db = getSocialDb();
    const now = Date.now();
    const ada = makeUser("Ada", "ada_priv", now);
    const dana = makeUser("Dana", "dana_priv", now);
    const eve = makeUser("Eve", "eve_priv", now);

    recordMatchStats(db, "friend-1", dana.id, {
      mode: "multiplayer",
      outcome: "solved",
      guesses: 2,
      goldGuessMedals: 1,
      silverGuessMedals: 1,
      startedAt: 1,
      endedAt: 2,
    });

    // Not friends yet
    const blockedAccess = getFriendStats(db, ada, dana.id, resolvePresence);
    assert.equal(blockedAccess.ok, false);
    if (!blockedAccess.ok) {
      assert.equal(blockedAccess.status, 403);
      assert.equal(blockedAccess.message, "הפרופיל לא זמין");
    }

    const req = sendFriendRequest(db, ada, { handle: "dana_priv" }, now);
    assert.equal(req.ok, true);
    if (!req.ok) throw new Error("friend request failed");
    assert.equal(acceptFriendRequest(db, dana, req.friendshipId, now).ok, true);

    const publicView = getFriendStats(db, ada, dana.id, resolvePresence);
    assert.equal(publicView.ok, true);
    if (publicView.ok && !publicView.hidden) {
      assert.equal(publicView.stats.all.games, 1);
      assert.equal(publicView.stats.all.guessMedals.gold, 1);
    }

    setStatsPublic(db, dana.id, false);
    const hiddenView = getFriendStats(db, ada, dana.id, resolvePresence);
    assert.equal(hiddenView.ok, true);
    if (hiddenView.ok) {
      assert.equal(hiddenView.hidden, true);
      assert.equal("stats" in hiddenView, false);
      assert.ok(hiddenView.profile.handle);
    }

    // Block either direction
    assert.equal(blockUser(db, dana, ada.id).ok, true);
    const afterBlock = getFriendStats(db, ada, dana.id, resolvePresence);
    assert.equal(afterBlock.ok, false);

    const stranger = getFriendStats(db, ada, eve.id, resolvePresence);
    assert.equal(stranger.ok, false);
  });
});

describe("issue #111 copy + client markup", () => {
  test("HE/EN strings include guess medals (not podium-only medals)", () => {
    assert.equal(copy.profileGuessMedalsTitle, "Guess medals");
    assert.equal(hebrew.profileGuessMedalsTitle, "מדליות בניחושים");
    assert.equal(copy.profileGoldGuessMedals, "Gold guess medals");
    assert.equal(hebrew.profileGoldGuessMedals, "מדליות זהב בניחושים");
    assert.equal(copy.profileSilverGuessMedals, "Silver guess medals");
    assert.equal(hebrew.profileSilverGuessMedals, "מדליות כסף בניחושים");
    assert.equal(copy.profilePrivacyToggle, "Show stats to other players");
    assert.equal(hebrew.profilePrivacyToggle, "הצגת סטטיסטיקות לשחקנים אחרים");
  });

  test("ProfileSheet + Friends entry + polish #118 + #81 wiring present", () => {
    const profile = readFileSync(
      path.join(repoRoot, "client/src/social/ProfileSheet.tsx"),
      "utf8",
    );
    const friends = readFileSync(
      path.join(repoRoot, "client/src/social/FriendsSheet.tsx"),
      "utf8",
    );
    const app = readFileSync(path.join(repoRoot, "client/src/App.tsx"), "utf8");
    const css = readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8");
    const handleModal = readFileSync(
      path.join(repoRoot, "client/src/social/HandleModal.tsx"),
      "utf8",
    );

    assert.match(profile, /nl-name-handle/);
    assert.match(profile, /profileGoldGuessMedals/);
    assert.match(profile, /profileSilverGuessMedals/);
    assert.match(profile, /role="tablist"/);
    assert.match(profile, /flame\.svg/);
    assert.match(profile, /lock\.svg/);
    assert.match(profile, /trophy\.svg/);
    assert.match(profile, /stats\.svg/);
    assert.match(profile, /profile-identity-card/);
    assert.match(profile, /profile-edit-look-btn/);
    assert.match(friends, /onOpenMyProfile/);
    assert.match(friends, /dir=\{query \? "ltr" : "auto"\}/);
    assert.match(app, /setProfileTarget/);
    assert.match(app, /reportComputerMatchStats/);
    assert.match(app, /showResults \|\| settlementPopup/);
    assert.match(css, /\.nl-name-handle[\s\S]*gap:\s*6px/);
    assert.match(css, /\.social-handle-input[\s\S]*text-align:\s*left/);
    assert.match(css, /\.profile-hero-actions \.btn[\s\S]*width:\s*auto/);
    assert.match(css, /\.profile-hero-actions \.btn[\s\S]*flex:\s*0 0 auto/);
    assert.match(css, /\.profile-edit-look-btn[\s\S]*width:\s*auto/);
    assert.match(css, /handle-pill-profile/);
    assert.ok(handleModal.includes("social-handle-input"));
  });
});
