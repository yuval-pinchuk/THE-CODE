/**
 * Issue #131 — Clickable Player Profile Card + privacy + ProfileSheet/DmSheet polish.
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
  getPublicProfile,
  recordMatchStats,
  setStatsPublic,
} from "../server/social/stats.ts";
import { resetPresenceForTests } from "../server/social/presence.ts";
import { resetRateLimitsForTests } from "../server/social/rateLimit.ts";
import { clearRoomsForTests } from "../server/rooms.ts";
import { copy } from "../client/src/copy.ts";
import { hebrew } from "../client/src/i18n/he.ts";

const repoRoot = path.join(import.meta.dirname, "..");

function tempDbPath(): string {
  return path.join(
    os.tmpdir(),
    `nine-lock-player-card-${process.pid}-${Date.now()}-${Math.random()}.sqlite`,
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

describe("issue #131 GET public-profile", () => {
  test("visible stats for stranger; hidden omits stats key for friend AND non-friend", () => {
    const db = getSocialDb();
    const now = Date.now();
    const ada = makeUser("Ada", "ada_card", now);
    const dana = makeUser("Dana", "dana_card", now);
    const eve = makeUser("Eve", "eve_card", now);

    recordMatchStats(db, "card-1", dana.id, {
      mode: "multiplayer",
      outcome: "solved",
      guesses: 2,
      goldGuessMedals: 3,
      silverGuessMedals: 1,
      startedAt: 1,
      endedAt: 2,
    });

    const publicView = getPublicProfile(db, ada, dana.id);
    assert.equal(publicView.ok, true);
    if (publicView.ok) {
      assert.equal(publicView.statsHidden, false);
      assert.equal(publicView.relation, "none");
      assert.ok(publicView.stats);
      assert.equal(publicView.stats.all.games, 1);
      assert.equal(publicView.stats.all.guessMedals.gold, 3);
      assert.equal("stats" in publicView, true);
    }

    setStatsPublic(db, dana.id, false);

    const hiddenStranger = getPublicProfile(db, ada, dana.id);
    assert.equal(hiddenStranger.ok, true);
    if (hiddenStranger.ok) {
      assert.equal(hiddenStranger.statsHidden, true);
      assert.equal("stats" in hiddenStranger, false);
    }

    const req = sendFriendRequest(db, ada, { handle: "dana_card" }, now);
    assert.equal(req.ok, true);
    if (!req.ok) throw new Error("friend request failed");
    assert.equal(acceptFriendRequest(db, dana, req.friendshipId, now).ok, true);

    const hiddenFriend = getPublicProfile(db, ada, dana.id);
    assert.equal(hiddenFriend.ok, true);
    if (hiddenFriend.ok) {
      assert.equal(hiddenFriend.relation, "friend");
      assert.equal(hiddenFriend.statsHidden, true);
      assert.equal("stats" in hiddenFriend, false);
    }

    // Self / blocked / missing → 403
    const selfView = getPublicProfile(db, ada, ada.id);
    assert.equal(selfView.ok, false);
    if (!selfView.ok) {
      assert.equal(selfView.status, 403);
      assert.equal(selfView.code, "profile_unavailable");
      assert.equal(selfView.message, "הפרופיל לא זמין");
    }

    assert.equal(blockUser(db, eve, ada.id).ok, true);
    const blocked = getPublicProfile(db, ada, eve.id);
    assert.equal(blocked.ok, false);

    const missing = getPublicProfile(db, ada, "no-such-user");
    assert.equal(missing.ok, false);
  });

  test("relation states: none, outgoing, incoming, friend + requestId on incoming", () => {
    const db = getSocialDb();
    const now = Date.now();
    const ada = makeUser("Ada", "ada_rel", now);
    const dana = makeUser("Dana", "dana_rel", now);

    const none = getPublicProfile(db, ada, dana.id);
    assert.equal(none.ok, true);
    if (none.ok) {
      assert.equal(none.relation, "none");
      assert.equal(none.requestId, undefined);
    }

    const req = sendFriendRequest(db, ada, { handle: "dana_rel" }, now);
    assert.equal(req.ok, true);
    if (!req.ok) throw new Error("request failed");

    const outgoing = getPublicProfile(db, ada, dana.id);
    assert.equal(outgoing.ok, true);
    if (outgoing.ok) assert.equal(outgoing.relation, "outgoing");

    const incoming = getPublicProfile(db, dana, ada.id);
    assert.equal(incoming.ok, true);
    if (incoming.ok) {
      assert.equal(incoming.relation, "incoming");
      assert.equal(incoming.requestId, req.friendshipId);
    }

    assert.equal(acceptFriendRequest(db, dana, req.friendshipId, now).ok, true);
    const friend = getPublicProfile(db, ada, dana.id);
    assert.equal(friend.ok, true);
    if (friend.ok) {
      assert.equal(friend.relation, "friend");
      assert.equal(friend.requestId, undefined);
    }
  });

  test("boot backfill inserts user_privacy for existing users", () => {
    const db = getSocialDb();
    const ada = makeUser("Ada", "ada_bf");
    // User created after migrate — run the same idempotent boot SQL (D6).
    db.prepare(
      `INSERT OR IGNORE INTO user_privacy (user_id, stats_public, all_current_streak, all_best_streak, updated_at)
       SELECT id, 1, 0, 0, CAST(strftime('%s','now') AS INTEGER) * 1000
       FROM users WHERE deleted_at IS NULL`,
    ).run();
    const row = db
      .prepare(`SELECT stats_public FROM user_privacy WHERE user_id = ?`)
      .get(ada.id) as { stats_public: number } | undefined;
    assert.ok(row);
    assert.equal(row.stats_public, 1);

    db.prepare(
      `INSERT OR IGNORE INTO user_privacy (user_id, stats_public, all_current_streak, all_best_streak, updated_at)
       SELECT id, 1, 0, 0, CAST(strftime('%s','now') AS INTEGER) * 1000
       FROM users WHERE deleted_at IS NULL`,
    ).run();
    const again = db
      .prepare(`SELECT COUNT(*) AS n FROM user_privacy WHERE user_id = ?`)
      .get(ada.id) as { n: number };
    assert.equal(again.n, 1);
  });
});

describe("issue #131 copy + client markup", () => {
  test("locked player-card copy keys match HE/EN", () => {
    assert.equal(copy.playerCardTitle, "Player profile");
    assert.equal(hebrew.playerCardTitle, "פרופיל שחקן");
    assert.equal(copy.playerCardOpenAria, "Open profile of {handle}");
    assert.equal(hebrew.playerCardOpenAria, "פתיחת הפרופיל של {handle}");
    assert.equal(copy.playerCardFriends, "Friends ✓");
    assert.equal(hebrew.playerCardFriends, "חברים ✓");
    assert.equal(copy.playerCardGuestBadge, "Guest");
    assert.equal(hebrew.playerCardGuestBadge, "אורח");
    assert.equal(copy.playerCardGuestNoStats, "Guest · no stats");
    assert.equal(hebrew.playerCardGuestNoStats, "אורח · אין סטטיסטיקות");
    assert.equal(copy.playerCardHiddenTitle, "Stats are hidden");
    assert.equal(hebrew.playerCardHiddenTitle, "הסטטיסטיקות מוסתרות");
    assert.equal(
      copy.profilePrivacyHint,
      "When off, other players still see your look but not your stats",
    );
    assert.equal(
      hebrew.profilePrivacyHint,
      "כאשר כבוי, שחקנים אחרים עדיין יראו את הדמות שלך אך לא את הסטטיסטיקות",
    );
  });

  test("PlayerProfileCard: guest/hidden/no duplicate gold; CTA states; surfaces wired", () => {
    const card = readFileSync(
      path.join(repoRoot, "client/src/social/PlayerProfileCard.tsx"),
      "utf8",
    );
    const css = readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8");
    const routes = readFileSync(path.join(repoRoot, "server/social/routes.ts"), "utf8");
    const lobby = readFileSync(path.join(repoRoot, "client/src/screens/Lobby.tsx"), "utf8");
    const roster = readFileSync(path.join(repoRoot, "client/src/components/RoomRoster.tsx"), "utf8");
    const results = readFileSync(path.join(repoRoot, "client/src/screens/RoundResults.tsx"), "utf8");
    const chat = readFileSync(path.join(repoRoot, "client/src/components/RoomChat.tsx"), "utf8");
    const friends = readFileSync(path.join(repoRoot, "client/src/social/FriendsSheet.tsx"), "utf8");
    const dm = readFileSync(path.join(repoRoot, "client/src/social/DmSheet.tsx"), "utf8");
    const banner = readFileSync(
      path.join(repoRoot, "client/src/social/HomeInviteBanner.tsx"),
      "utf8",
    );
    const invitePicker = readFileSync(
      path.join(repoRoot, "client/src/social/LobbyInvitePicker.tsx"),
      "utf8",
    );
    const app = readFileSync(path.join(repoRoot, "client/src/App.tsx"), "utf8");
    const profile = readFileSync(
      path.join(repoRoot, "client/src/social/ProfileSheet.tsx"),
      "utf8",
    );

    assert.match(routes, /\/api\/users\/:userId\/public-profile/);
    assert.match(routes, /allowHandleSearch/);
    assert.match(card, /playerCardGuestBadge/);
    assert.match(card, /playerCardHiddenTitle/);
    assert.match(card, /playerCardAddFriend/);
    assert.match(card, /playerCardRequestSent/);
    assert.match(card, /playerCardAcceptRequest/);
    assert.match(card, /friendStatusLabel|playerCardFriends/);
    assert.match(card, /player-card-friend-btn|playerCardFriends/);
    assert.match(card, /playerCardMessage/);
    assert.match(card, /useDialogA11y/);
    assert.match(card, /BackPriority\.socialNested/);
    // Gold medals appear once — in the medals bar, not as a KPI tile.
    assert.match(card, /player-card-medals/);
    assert.match(card, /playerCardMedalGold/);
    assert.equal((card.match(/playerCardMedalGold/g) || []).length, 1);
    assert.doesNotMatch(card, /profileGoldGuessMedals/);

    assert.match(css, /\.player-card-scrim[\s\S]*z-index:\s*56/);
    assert.match(css, /\.player-card\s*\{[^}]*width:\s*min\(100%,\s*332px\)/);
    assert.match(css, /\.player-card\s*\{[^}]*background:\s*#fff8ef/);
    assert.match(css, /\.player-card\s*\{[^}]*border-radius:\s*22px/);

    assert.match(lobby, /openPlayerCard/);
    assert.match(roster, /openPlayerCard/);
    assert.match(results, /openPlayerCard/);
    assert.match(chat, /openPlayerCard/);
    assert.match(chat, /players/);
    assert.match(friends, /openPlayerCard/);
    assert.match(banner, /openPlayerCard/);
    assert.match(dm, /onOpenPlayerCard/);
    assert.match(dm, /dm-sheet-head-back/);
    assert.match(dm, /rtl \? "→" : "←"/);
    assert.doesNotMatch(dm, /aria-label=\{t\("dmClose"\)\}/);
    assert.match(app, /PlayerProfileCard/);
    assert.match(app, /registerPlayerCardOpener/);

    // Unchanged: LobbyInvitePicker has no player card; friends list keeps full profile.
    assert.doesNotMatch(invitePicker, /openPlayerCard|PlayerAvatarButton/);
    assert.match(friends, /onOpenFriendProfile/);

    assert.match(profile, /profile-identity-card/);
    assert.match(profile, /profile-edit-look-btn/);
    assert.match(css, /\.profile-edit-look-btn[\s\S]*width:\s*auto/);
    assert.match(css, /\.dm-sheet-head-back[\s\S]*width:\s*44px/);
  });
});
