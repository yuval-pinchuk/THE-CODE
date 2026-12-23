/**
 * Evening bundle (7 items): private invite bypass, random first player,
 * floating invite banner, ConnectionStatus grace, lobby privacy, in-game DMs,
 * already-friend green check.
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
  sendFriendRequest,
} from "../server/social/friends.ts";
import {
  acceptRoomInvite,
  createRoomInvite,
} from "../server/social/invites.ts";
import { resetPresenceForTests, setUserRoom } from "../server/social/presence.ts";
import { resetRateLimitsForTests } from "../server/social/rateLimit.ts";
import { resetDmRateLimitsForTests } from "../server/social/dms.ts";
import {
  clearRoomsForTests,
  getRoom,
  joinRoom,
  setCode,
  setRoomLocked,
  startGame,
  startVsComputer,
} from "../server/rooms.ts";
import { randomCode } from "../server/game.ts";
import { copy } from "../client/src/copy.ts";
import { hebrew } from "../client/src/i18n/he.ts";

const repoRoot = path.join(import.meta.dirname, "..");

function tempDbPath(): string {
  return path.join(
    os.tmpdir(),
    `nine-lock-evening-${process.pid}-${Date.now()}-${Math.random()}.sqlite`,
  );
}

function pairFriends(now = Date.now()) {
  const db = getSocialDb();
  const a = bootstrapAccount(db, { displayName: "Ada" });
  const b = bootstrapAccount(db, { displayName: "Dana" });
  const userA = findUserByToken(db, a.deviceToken!)!;
  const userB = findUserByToken(db, b.deviceToken!)!;
  assert.equal(setHandle(db, userA, "ada_eve", now).ok, true);
  assert.equal(setHandle(db, userB, "dana_eve", now).ok, true);
  const a1 = findUserByToken(db, a.deviceToken!)!;
  const b1 = findUserByToken(db, b.deviceToken!)!;
  const req = sendFriendRequest(db, a1, { handle: "dana_eve" }, now);
  assert.equal(req.ok, true);
  if (!req.ok) throw new Error("friend request failed");
  assert.equal(acceptFriendRequest(db, b1, req.friendshipId, now).ok, true);
  return {
    db,
    ada: findUserByToken(db, a.deviceToken!)!,
    dana: findUserByToken(db, b.deviceToken!)!,
  };
}

beforeEach(() => {
  resetRateLimitsForTests();
  resetDmRateLimitsForTests();
  resetPresenceForTests();
  clearRoomsForTests();
  resetSocialDbForTests(tempDbPath());
});

after(() => {
  closeSocialDb({ unlink: true });
  clearRoomsForTests();
  resetPresenceForTests();
});

describe("1. private room invite bypass", () => {
  test("invited friend can join a locked room; non-invited user is blocked", () => {
    const { db, ada, dana } = pairFriends();
    const host = joinRoom("9001", "Ada", "sock-ada-9001", undefined, undefined, "create");
    assert.equal(host.ok, true);
    if (!host.ok) return;
    getRoom("9001")!.players[0]!.socialUserId = ada.id;
    setUserRoom(ada.id, "9001");
    assert.equal(setRoomLocked("9001", host.playerId, true).ok, true);

    const stranger = joinRoom(
      "9001",
      "Stranger",
      "sock-stranger-9001",
      undefined,
      undefined,
      "join",
      "device-stranger-9001",
      undefined,
      undefined,
      "user-not-invited",
    );
    assert.equal(stranger.ok, false);
    if (!stranger.ok) assert.equal(stranger.errorCode, "ROOM_LOCKED");

    const noSocial = joinRoom(
      "9001",
      "Anon",
      "sock-anon-9001",
      undefined,
      undefined,
      "join",
      "device-anon-9001",
    );
    assert.equal(noSocial.ok, false);
    if (!noSocial.ok) assert.equal(noSocial.errorCode, "ROOM_LOCKED");

    const created = createRoomInvite(db, ada, {
      roomCode: "9001",
      recipientId: dana.id,
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    const acc = acceptRoomInvite(db, dana, created.invite.id);
    assert.equal(acc.ok, true);

    const invited = joinRoom(
      "9001",
      "Dana",
      "sock-dana-9001",
      undefined,
      undefined,
      "join",
      "device-dana-9001",
      undefined,
      undefined,
      dana.id,
    );
    assert.equal(invited.ok, true, invited.ok ? "" : invited.error);
    if (invited.ok && !invited.pending) {
      assert.equal(invited.state.players.some((p) => p.name === "Dana"), true);
    }
  });

  test("spoofed room code without matching accepted invite stays locked", () => {
    const host = joinRoom("9002", "Host", "sock-host-9002", undefined, undefined, "create");
    assert.equal(host.ok, true);
    if (!host.ok) return;
    assert.equal(setRoomLocked("9002", host.playerId, true).ok, true);
    const spoof = joinRoom(
      "9002",
      "Spoof",
      "sock-spoof-9002",
      undefined,
      undefined,
      "join",
      "device-spoof-9002",
      undefined,
      undefined,
      "fake-social-id",
    );
    assert.equal(spoof.ok, false);
    if (!spoof.ok) assert.equal(spoof.errorCode, "ROOM_LOCKED");
  });
});

describe("6. random first player", () => {
  test("multiplayer starting player distributes across active seats", () => {
    const a = joinRoom("9101", "A", "sock-a-9101", undefined, undefined, "create");
    const b = joinRoom("9101", "B", "sock-b-9101", undefined, undefined, "join");
    const c = joinRoom("9101", "C", "sock-c-9101", undefined, undefined, "join");
    assert.equal(a.ok && b.ok && c.ok, true);
    if (!a.ok || !b.ok || !c.ok) return;
    assert.equal(startGame("9101", a.playerId).ok, true);
    const ids = new Set([a.playerId, b.playerId, c.playerId]);
    const seen = new Set<string>();
    for (let i = 0; i < 80; i++) {
      const room = getRoom("9101")!;
      for (const p of room.players) p.secretGrid = null;
      room.phase = "setup";
      room.turnPlayerId = null;
      const grids = [randomCode(), randomCode(), randomCode()];
      assert.equal(setCode("9101", a.playerId, grids[0]).ok, true);
      assert.equal(setCode("9101", b.playerId, grids[1]).ok, true);
      assert.equal(setCode("9101", c.playerId, grids[2]).ok, true);
      const starter = getRoom("9101")!.turnPlayerId;
      assert.ok(starter && ids.has(starter));
      seen.add(starter);
      if (seen.size === ids.size) break;
    }
    assert.equal(seen.size, ids.size, `expected all starters, got ${[...seen].join(",")}`);
  });

  test("vsComputer keeps the human starting first", () => {
    const started = startVsComputer("Human", "easy", 0, "sock-vs-9102");
    assert.equal(started.ok, true);
    if (!started.ok) return;
    const code = started.room.code;
    const humanId = started.playerId;
    const humanGrid = randomCode();
    assert.equal(setCode(code, humanId, humanGrid).ok, true);
    assert.equal(getRoom(code)!.turnPlayerId, humanId);
  });
});

describe("markup + copy for UI items 2–5 and 7", () => {
  test("floating invite banner: neutral copy, no 20s collapse, fixed overlay", () => {
    const banner = readFileSync(
      path.join(repoRoot, "client/src/social/HomeInviteBanner.tsx"),
      "utf8",
    );
    const css = readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8");
    assert.doesNotMatch(banner, /20_000|20000|setCollapsed|collapsed/);
    assert.match(banner, /nl-invite-banner/);
    assert.match(banner, /createPortal|document\.body/);
    assert.match(banner, /inRoomLobby/);
    assert.match(banner, /inviteBannerTitle/);
    assert.match(banner, /inviteBannerJoin/);
    assert.equal(hebrew.inviteBannerTitle, "הזמנה לשחק מאת {handle}");
    assert.equal(hebrew.inviteBannerJoin, "הצטרפות");
    assert.equal(copy.inviteBannerTitle, "{handle} invited you to play");
    assert.equal(copy.inviteBannerJoin, "Join");
    assert.match(css, /\.nl-invite-banner\s*\{[^}]*position:\s*fixed/s);
    assert.match(css, /\.nl-invite-banner__join\s*\{[^}]*width:\s*auto/s);
    assert.match(css, /\.nl-invite-banner__join\s*\{[^}]*flex:\s*0 0 auto/s);
    assert.match(css, /\.nl-invite-banner__count/);
  });

  test("ConnectionStatus: no back-online banner; visibility + 4500ms grace", () => {
    const source = readFileSync(
      path.join(repoRoot, "client/src/components/ConnectionStatus.tsx"),
      "utf8",
    );
    assert.doesNotMatch(source, /backOnline|"back"/);
    assert.match(source, /4500/);
    assert.match(source, /visibilitychange/);
    assert.match(source, /appStateChange/);
    assert.match(source, /clearTimeout|clearGraceTimer/);
  });

  test("lobby privacy toggle: host radiogroup + invite-only private hint", () => {
    const lobby = readFileSync(path.join(repoRoot, "client/src/screens/Lobby.tsx"), "utf8");
    assert.match(lobby, /nl-privacy-toggle/);
    assert.match(lobby, /role=\"radiogroup\"/);
    assert.match(lobby, /privacyPrivateHint/);
    assert.equal(hebrew.privacyPrivateHint, "כניסה רק בהזמנה מחברים");
    assert.equal(copy.privacyPrivateHint, "Invite-only for friends");
    assert.match(lobby, /setRoomLocked|onToggleLock/);
  });

  test("in-game DMs: tabs, vs-computer included, daily excluded", () => {
    const chat = readFileSync(path.join(repoRoot, "client/src/components/RoomChat.tsx"), "utf8");
    const app = readFileSync(path.join(repoRoot, "client/src/App.tsx"), "utf8");
    const hook = readFileSync(path.join(repoRoot, "client/src/useRoomChat.ts"), "utf8");
    assert.match(chat, /messagesTabRoom/);
    assert.match(chat, /messagesTabFriends/);
    assert.match(chat, /vsComputer/);
    assert.match(chat, /msg-tabs/);
    assert.match(chat, /dir=\{draft \? \"ltr\" : \"auto\"\}/);
    assert.match(app, /!dailyActive/);
    assert.match(app, /fromChatFriends/);
    assert.match(app, /chatFriendsTab/);
    assert.match(hook, /roomTabVisible/);
    assert.equal(hebrew.messagesTabFriends, "הודעות מחברים");
    assert.equal(copy.messagesTabFriends, "Friend messages");
  });

  test("already-friend control is green person-check everywhere AddFriendButton is used", () => {
    const btn = readFileSync(
      path.join(repoRoot, "client/src/social/AddFriendButton.tsx"),
      "utf8",
    );
    const icons = readFileSync(path.join(repoRoot, "client/src/social/icons.tsx"), "utf8");
    const css = readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8");
    const card = readFileSync(
      path.join(repoRoot, "client/src/social/PlayerProfileCard.tsx"),
      "utf8",
    );
    assert.match(icons, /FriendCheckIcon/);
    assert.match(btn, /FriendCheckIcon/);
    assert.match(btn, /add-friend-btn--friend/);
    assert.match(btn, /friendStatusLabel/);
    assert.match(css, /add-friend-btn--friend/);
    assert.match(card, /player-card-friend-btn/);
    assert.equal(hebrew.friendStatusLabel, "חבר");
    assert.equal(copy.friendStatusLabel, "Friend");
  });
});
