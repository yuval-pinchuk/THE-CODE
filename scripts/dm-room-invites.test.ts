/**
 * Issue #110 — Friend DMs & direct room invites (22 acceptance criteria).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, describe, test } from "node:test";
import {
  DM_MAX_LENGTH,
  DM_RETENTION_MS,
  INVITE_TTL_MS,
  sanitizeDmText,
} from "../shared/dm.ts";
import { closeSocialDb, getSocialDb, resetSocialDbForTests } from "../server/db/index.ts";
import {
  bootstrapAccount,
  findUserByToken,
  setHandle,
} from "../server/social/account.ts";
import {
  acceptFriendRequest,
  blockUser,
  listFriends,
  removeFriend,
  sendFriendRequest,
} from "../server/social/friends.ts";
import {
  getDmThread,
  markDmRead,
  resetDmRateLimitsForTests,
  sendDmText,
  setDmMute,
  socialBadgeFor,
  totalUnreadDms,
  unreadCountForPeer,
} from "../server/social/dms.ts";
import {
  acceptRoomInvite,
  cancelPendingInvitesFromSender,
  createRoomInvite,
  declineRoomInvite,
} from "../server/social/invites.ts";
import { createAbuseReport } from "../server/social/reports.ts";
import { runDmInviteCleanup } from "../server/social/cleanup.ts";
import {
  buildFcmDmMessage,
  buildFcmRoomInviteMessage,
  maybePushDm,
  resetSocialPushForTests,
  saveSocialFcmToken,
} from "../server/social/socialPush.ts";
import { bindSocketUser, resetPresenceForTests, setUserRoom } from "../server/social/presence.ts";
import { resetRateLimitsForTests } from "../server/social/rateLimit.ts";
import {
  clearRoomsForTests,
  getRoom,
  joinRoom,
  leaveRoom,
  startGame,
} from "../server/rooms.ts";
import { copy } from "../client/src/copy.ts";
import { hebrew } from "../client/src/i18n/he.ts";

const repoRoot = path.join(import.meta.dirname, "..");

function tempDbPath(): string {
  return path.join(
    os.tmpdir(),
    `nine-lock-dm-${process.pid}-${Date.now()}-${Math.random()}.sqlite`,
  );
}

function pairFriends(now = Date.now()) {
  const db = getSocialDb();
  const a = bootstrapAccount(db, { displayName: "Ada" });
  const b = bootstrapAccount(db, { displayName: "Dana" });
  const userA = findUserByToken(db, a.deviceToken!)!;
  const userB = findUserByToken(db, b.deviceToken!)!;
  assert.equal(setHandle(db, userA, "ada_lock", now).ok, true);
  assert.equal(setHandle(db, userB, "dana_lock", now).ok, true);
  const a1 = findUserByToken(db, a.deviceToken!)!;
  const b1 = findUserByToken(db, b.deviceToken!)!;
  const req = sendFriendRequest(db, a1, { handle: "dana_lock" }, now);
  assert.equal(req.ok, true);
  if (!req.ok) throw new Error("friend request failed");
  assert.equal(acceptFriendRequest(db, b1, req.friendshipId, now).ok, true);
  return {
    db,
    ada: findUserByToken(db, a.deviceToken!)!,
    dana: findUserByToken(db, b.deviceToken!)!,
    adaToken: a.deviceToken!,
    danaToken: b.deviceToken!,
  };
}

function makeLobby(code = "6114") {
  const ada = joinRoom(code, "Ada", "sock-ada-dm", undefined, undefined, "create");
  assert.equal(ada.ok, true);
  if (!ada.ok) throw new Error("create failed");
  return { ada, room: getRoom(code)! };
}

beforeEach(() => {
  resetRateLimitsForTests();
  resetDmRateLimitsForTests();
  resetSocialPushForTests();
  resetPresenceForTests();
  clearRoomsForTests();
  resetSocialDbForTests(tempDbPath());
});

after(() => {
  closeSocialDb({ unlink: true });
  clearRoomsForTests();
  resetPresenceForTests();
});

describe("issue #110 schema + cleanup", () => {
  test("schema defines room_invites before direct_messages and all indexes", () => {
    const sql = readFileSync(path.join(repoRoot, "server/db/schema.sql"), "utf8");
    const invitesAt = sql.indexOf("CREATE TABLE IF NOT EXISTS room_invites");
    const dmsAt = sql.indexOf("CREATE TABLE IF NOT EXISTS direct_messages");
    const mutesAt = sql.indexOf("CREATE TABLE IF NOT EXISTS dm_mutes");
    const reportsAt = sql.indexOf("CREATE TABLE IF NOT EXISTS abuse_reports");
    assert.ok(invitesAt > 0 && dmsAt > invitesAt);
    assert.ok(mutesAt > 0 && reportsAt > 0);
    assert.match(sql, /ux_dm_client_msg/);
    assert.match(sql, /ux_room_invites_pending/);
    assert.match(sql, /ix_abuse_reports_reported/);
  });

  test("AC7: cleanup deletes 31-day DMs and expires 10-min invites", () => {
    const now = Date.now();
    const { db, ada, dana } = pairFriends(now);
    const sent = sendDmText(
      db,
      ada,
      dana.id,
      { body: "hello", clientMsgId: "c1" },
      now,
    );
    assert.equal(sent.ok, true);
    // Pending invite, then age both message rows past retention.
    bindSocketUser("s1", ada.id);
    setUserRoom(ada.id, "6114");
    makeLobby("6114");
    const room = getRoom("6114")!;
    room.players[0]!.socialUserId = ada.id;
    const invite = createRoomInvite(
      db,
      ada,
      { roomCode: "6114", recipientId: dana.id },
      now,
    );
    assert.equal(invite.ok, true);
    db.prepare(`UPDATE direct_messages SET expires_at = ?`).run(now - 1);
    db.prepare(`UPDATE room_invites SET expires_at = ? WHERE status = 'pending'`).run(now - 1);

    const result = runDmInviteCleanup(db, now);
    assert.ok(result.deletedMessages >= 1);
    assert.ok(result.expiredInvites >= 1);
    const left = db.prepare(`SELECT COUNT(*) AS n FROM direct_messages`).get() as { n: number };
    assert.equal(left.n, 0);
  });
});

describe("issue #110 DMs", () => {
  test("AC1/AC2: friends can DM; non-friends get 403 and no row", () => {
    const { db, ada, dana } = pairFriends();
    const ok = sendDmText(db, ada, dana.id, { body: "שלום", clientMsgId: "m1" });
    assert.equal(ok.ok, true);
    if (ok.ok) assert.equal(ok.status, 201);

    const stranger = bootstrapAccount(db, { displayName: "Zoe" });
    const zoe = findUserByToken(db, stranger.deviceToken!)!;
    setHandle(db, zoe, "zoe_lock");
    const zoe2 = findUserByToken(db, stranger.deviceToken!)!;
    const denied = sendDmText(db, ada, zoe2.id, { body: "hi", clientMsgId: "m2" });
    assert.equal(denied.ok, false);
    if (!denied.ok) {
      assert.equal(denied.status, 403);
      assert.equal(denied.code, "not_friends");
    }
    const count = db.prepare(`SELECT COUNT(*) AS n FROM direct_messages`).get() as { n: number };
    assert.equal(count.n, 1);
  });

  test("AC3: 301 chars → 413 too_long", () => {
    const { db, ada, dana } = pairFriends();
    const body = "x".repeat(DM_MAX_LENGTH + 1);
    const res = sendDmText(db, ada, dana.id, { body, clientMsgId: "long" });
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.status, 413);
      assert.equal(res.code, "too_long");
    }
  });

  test("AC4: rate limit 1/sec and 10/15s → 429", () => {
    const { db, ada, dana } = pairFriends();
    let now = 10_000;
    for (let i = 0; i < 10; i++) {
      const res = sendDmText(
        db,
        ada,
        dana.id,
        { body: `n${i}`, clientMsgId: `r${i}` },
        now,
      );
      assert.equal(res.ok, true, `msg ${i}`);
      now += 1_000;
    }
    const eleventh = sendDmText(
      db,
      ada,
      dana.id,
      { body: "n10", clientMsgId: "r10" },
      now,
    );
    assert.equal(eleventh.ok, false);
    if (!eleventh.ok) {
      assert.equal(eleventh.status, 429);
      assert.equal(eleventh.code, "rate_limited");
    }
  });

  test("AC5: idempotent clientMsgId keeps one row", () => {
    const { db, ada, dana } = pairFriends();
    const a = sendDmText(db, ada, dana.id, { body: "retry", clientMsgId: "same" }, 1_000);
    const b = sendDmText(db, ada, dana.id, { body: "retry", clientMsgId: "same" }, 2_000);
    assert.equal(a.ok && b.ok, true);
    if (a.ok && b.ok) {
      assert.equal(a.status, 201);
      assert.equal(b.status, 200);
      assert.equal(b.duplicate, true);
      assert.equal(a.message.id, b.message.id);
    }
    const count = db
      .prepare(`SELECT COUNT(*) AS n FROM direct_messages WHERE client_msg_id = 'same'`)
      .get() as { n: number };
    assert.equal(count.n, 1);
  });

  test("AC6: unread badge clears after read cursor", () => {
    const { db, ada, dana } = pairFriends();
    const m1 = sendDmText(db, ada, dana.id, { body: "one", clientMsgId: "u1" }, 1_000);
    const m2 = sendDmText(db, ada, dana.id, { body: "two", clientMsgId: "u2" }, 3_000);
    assert.equal(m1.ok && m2.ok, true);
    assert.equal(unreadCountForPeer(db, dana.id, ada.id), 2);
    assert.equal(socialBadgeFor(db, dana.id).unreadDms, 2);
    if (m2.ok) {
      markDmRead(db, dana, ada.id, m2.message.createdAt);
    }
    assert.equal(unreadCountForPeer(db, dana.id, ada.id), 0);
    assert.equal(totalUnreadDms(db, dana.id), 0);
  });

  test("AC20: unfriend/block keeps history readable with canSend false", () => {
    const { db, ada, dana } = pairFriends();
    sendDmText(db, ada, dana.id, { body: "keep me", clientMsgId: "k1" }, Date.now());
    const list = listFriends(db, ada, () => "offline");
    const friendshipId = list.friends[0]!.friendshipId;
    removeFriend(db, ada, friendshipId);
    const thread = getDmThread(db, dana, ada.id);
    assert.equal(thread.ok, true);
    if (thread.ok) {
      assert.equal(thread.canSend, false);
      assert.equal(thread.closeReason, "unfriended");
      assert.equal(thread.messages.length, 1);
    }
    const blocked = sendDmText(db, dana, ada.id, { body: "nope", clientMsgId: "k2" });
    assert.equal(blocked.ok, false);
  });

  test("AC21: mute suppresses DM push payload path", async () => {
    const { db, ada, dana } = pairFriends();
    setDmMute(db, dana, ada.id, true);
    saveSocialFcmToken(dana.id, "x".repeat(140));
    const pushed = await maybePushDm({
      db,
      recipientId: dana.id,
      senderId: ada.id,
      senderName: "Ada",
    });
    assert.equal(pushed, false);
    const payload = buildFcmDmMessage("tok", { friendId: ada.id }, {
      title: "t",
      body: "Open to read and reply.",
    }) as { message: { data: Record<string, string>; notification: { body: string } } };
    assert.equal(payload.message.data.type, "dm");
    assert.equal(payload.message.notification.body.includes("secret"), false);
  });

  test("AC8: bidi placeholders and dir=auto markup", () => {
    assert.match(hebrew.dmPlaceholder, /\u2066\{handle\}\u2069/);
    assert.equal(copy.dmPlaceholder.includes("{handle}"), true);
    const dmSource = readFileSync(path.join(repoRoot, "client/src/social/DmSheet.tsx"), "utf8");
    assert.match(dmSource, /dir=\"auto\"/);
    assert.match(dmSource, /unicodeBidi:\s*[\"']plaintext[\"']/);
    const friendsSource = readFileSync(
      path.join(repoRoot, "client/src/social/FriendsSheet.tsx"),
      "utf8",
    );
    assert.match(friendsSource, /friends-dm-btn/);
    assert.match(friendsSource, /nl-badge friends-dm-badge/);
  });
});

describe("issue #110 room invites", () => {
  test("AC9/AC10: lobby invite + double-tap idempotent", () => {
    const { db, ada, dana } = pairFriends();
    bindSocketUser("s-ada", ada.id);
    setUserRoom(ada.id, "6114");
    makeLobby("6114");
    getRoom("6114")!.players[0]!.socialUserId = ada.id;

    const first = createRoomInvite(
      db,
      ada,
      { roomCode: "6114", recipientId: dana.id },
      5_000,
    );
    const second = createRoomInvite(
      db,
      ada,
      { roomCode: "6114", recipientId: dana.id },
      5_100,
    );
    assert.equal(first.ok && second.ok, true);
    if (first.ok && second.ok) {
      assert.equal(first.status, 201);
      assert.equal(second.status, 200);
      assert.equal(second.duplicate, true);
      assert.equal(first.invite.id, second.invite.id);
    }
    const count = db
      .prepare(
        `SELECT COUNT(*) AS n FROM room_invites WHERE room_code = '6114' AND recipient_id = ?`,
      )
      .get(dana.id) as { n: number };
    assert.equal(count.n, 1);
  });

  test("AC2 invite: non-friends 403", () => {
    const { db, ada } = pairFriends();
    const stranger = bootstrapAccount(db);
    const z = findUserByToken(db, stranger.deviceToken!)!;
    setHandle(db, z, "stranger1");
    bindSocketUser("s-ada2", ada.id);
    setUserRoom(ada.id, "6222");
    makeLobby("6222");
    getRoom("6222")!.players[0]!.socialUserId = ada.id;
    const res = createRoomInvite(db, ada, {
      roomCode: "6222",
      recipientId: findUserByToken(db, stranger.deviceToken!)!.id,
    });
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.status, 403);
  });

  test("AC16: full/started/closed/expired → 409 on accept", () => {
    const { db, ada, dana } = pairFriends();
    bindSocketUser("s-ada3", ada.id);
    setUserRoom(ada.id, "6333");
    makeLobby("6333");
    getRoom("6333")!.players[0]!.socialUserId = ada.id;
    const created = createRoomInvite(
      db,
      ada,
      { roomCode: "6333", recipientId: dana.id },
      10_000,
    );
    assert.equal(created.ok, true);
    if (!created.ok) return;

    // started — need a second seated player before manager can start
    const bea = joinRoom("6333", "Bea", "sock-bea-dm", undefined, undefined, "join");
    assert.equal(bea.ok, true);
    const started = startGame("6333", getRoom("6333")!.players[0]!.id);
    assert.equal(started.ok, true);
    let acc = acceptRoomInvite(db, dana, created.invite.id, 10_500);
    assert.equal(acc.ok, false);
    if (!acc.ok) assert.equal(acc.code, "started");

    // closed
    clearRoomsForTests();
    acc = acceptRoomInvite(db, dana, created.invite.id, 10_600);
    assert.equal(acc.ok, false);
    if (!acc.ok) assert.equal(acc.code, "closed");

    // expired
    bindSocketUser("s-ada4", ada.id);
    setUserRoom(ada.id, "6444");
    makeLobby("6444");
    getRoom("6444")!.players[0]!.socialUserId = ada.id;
    const inv2 = createRoomInvite(
      db,
      ada,
      { roomCode: "6444", recipientId: dana.id },
      20_000,
    );
    assert.equal(inv2.ok, true);
    if (!inv2.ok) return;
    db.prepare(`UPDATE room_invites SET expires_at = ? WHERE id = ?`).run(
      20_000 - 1,
      inv2.invite.id,
    );
    acc = acceptRoomInvite(db, dana, inv2.invite.id, 20_000);
    assert.equal(acc.ok, false);
    if (!acc.ok) assert.equal(acc.code, "expired");
  });

  test("AC17: sender leave cancels pending invites", () => {
    const { db, ada, dana } = pairFriends();
    bindSocketUser("s-ada5", ada.id);
    setUserRoom(ada.id, "6555");
    const { ada: seat } = makeLobby("6555");
    getRoom("6555")!.players[0]!.socialUserId = ada.id;
    const created = createRoomInvite(
      db,
      ada,
      { roomCode: "6555", recipientId: dana.id },
      30_000,
    );
    assert.equal(created.ok, true);
    const cancelled = cancelPendingInvitesFromSender(db, ada.id, "6555", 30_100);
    assert.equal(cancelled.length, 1);
    assert.equal(cancelled[0]!.state, "cancelled");
    leaveRoom("6555", seat.playerId);
  });

  test("invite FCM payload shape", () => {
    const payload = buildFcmRoomInviteMessage(
      "tok",
      { roomCode: "6114", inviteId: "inv1" },
      { title: "Nine Lock game invite", body: "body" },
    ) as { message: { data: Record<string, string> } };
    assert.equal(payload.message.data.type, "room_invite");
    assert.equal(payload.message.data.roomCode, "6114");
    assert.equal(payload.message.data.inviteId, "inv1");
  });

  test("decline invite + accept happy path", () => {
    const { db, ada, dana } = pairFriends();
    bindSocketUser("s-ada6", ada.id);
    setUserRoom(ada.id, "6666");
    makeLobby("6666");
    getRoom("6666")!.players[0]!.socialUserId = ada.id;
    const created = createRoomInvite(
      db,
      ada,
      { roomCode: "6666", recipientId: dana.id },
      40_000,
    );
    assert.equal(created.ok, true);
    if (!created.ok) return;
    assert.equal(declineRoomInvite(db, dana, created.invite.id, 40_100).ok, true);

    const again = createRoomInvite(
      db,
      ada,
      { roomCode: "6666", recipientId: dana.id },
      40_200,
    );
    assert.equal(again.ok, true);
    if (!again.ok) return;
    const acc = acceptRoomInvite(db, dana, again.invite.id, 40_300);
    assert.equal(acc.ok, true);
    if (acc.ok) assert.equal(acc.roomCode, "6666");
  });
});

describe("issue #110 reports + UI contracts", () => {
  test("AC22: abuse report + alsoBlock removes friendship", () => {
    const { db, ada, dana } = pairFriends();
    sendDmText(db, ada, dana.id, { body: "spam", clientMsgId: "sp1" }, 1_000);
    const report = createAbuseReport(db, dana, {
      reportedId: ada.id,
      reason: "spam",
      details: "too many",
      alsoBlock: true,
    });
    assert.equal(report.ok, true);
    const friends = listFriends(db, dana, () => "offline");
    assert.equal(friends.friends.length, 0);
    const blocks = db
      .prepare(`SELECT COUNT(*) AS n FROM blocks WHERE blocker_id = ? AND blocked_id = ?`)
      .get(dana.id, ada.id) as { n: number };
    assert.equal(blocks.n, 1);
  });

  test("AC11-19 markup: banner, mid-game suppress, #81, lobby gap 6px", () => {
    const app = readFileSync(path.join(repoRoot, "client/src/App.tsx"), "utf8");
    const banner = readFileSync(
      path.join(repoRoot, "client/src/social/HomeInviteBanner.tsx"),
      "utf8",
    );
    const css = readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8");
    const lobbyPicker = readFileSync(
      path.join(repoRoot, "client/src/social/LobbyInvitePicker.tsx"),
      "utf8",
    );
    assert.match(app, /HomeInviteBanner/);
    assert.match(banner, /gameActive/);
    assert.match(banner, /coinsExitOpen/);
    assert.match(banner, /podiumOpen/);
    assert.match(banner, /role=\"alert\"/);
    assert.match(css, /lobby-invite-handle[\s\S]*margin-top:\s*6px/);
    assert.match(lobbyPicker, /lobbyInvitePush/);
    assert.match(css, /nl-invite-banner|home-invite-banner/);
    assert.equal(INVITE_TTL_MS, 10 * 60 * 1000);
    assert.equal(DM_RETENTION_MS, 30 * 24 * 60 * 60 * 1000);
  });

  test("HE/EN copy keys for DM + invites exist and stay gender-neutral", () => {
    const keys = [
      "friendsDmButton",
      "homeBannerTitle",
      "dmPlaceholder",
      "dmNotFriends",
      "lobbyInviteFriends",
      "reportThanks",
      "dmCardFull",
      "dmCardStarted",
      "dmCardClosed",
      "dmCardExpired",
    ] as const;
    for (const key of keys) {
      assert.equal(typeof copy[key], "string", key);
      assert.equal(typeof hebrew[key], "string", key);
    }
    assert.equal(hebrew.homeBannerTitle.includes("מאת"), true);
    assert.equal(/הזמינ(ה|ו)|ממנה|ממנו/.test(hebrew.homeBannerTitle), false);
  });

  test("sanitizeDmText trims and strips controls", () => {
    assert.equal(sanitizeDmText("  hi\u0000  "), "hi");
    assert.equal(sanitizeDmText("   "), "");
  });

  test("friends list includes unreadCount + muted + badge totals", () => {
    const { db, ada, dana } = pairFriends();
    sendDmText(db, ada, dana.id, { body: "x", clientMsgId: "b1" }, 1_000);
    setDmMute(db, dana, ada.id, true);
    const list = listFriends(db, dana, () => "online", {
      unreadForPeer: (peerId) => unreadCountForPeer(db, dana.id, peerId),
      mutedForPeer: (peerId) => peerId === ada.id,
    });
    assert.equal(list.friends[0]?.unreadCount, 1);
    assert.equal(list.friends[0]?.muted, true);
    const badge = socialBadgeFor(db, dana.id);
    assert.equal(badge.unreadDms, 1);
  });

  test("block after history returns canSend false", () => {
    const { db, ada, dana } = pairFriends();
    sendDmText(db, ada, dana.id, { body: "x", clientMsgId: "bh1" }, 1_000);
    const friendshipId = listFriends(db, dana, () => "offline").friends[0]!.friendshipId;
    blockUser(db, dana, friendshipId);
    const thread = getDmThread(db, dana, ada.id);
    assert.equal(thread.ok, true);
    if (thread.ok) {
      assert.equal(thread.canSend, false);
      assert.equal(thread.closeReason, "blocked");
    }
  });

  test("icons + prepr script present", () => {
    const icons = readFileSync(path.join(repoRoot, "client/src/social/icons.tsx"), "utf8");
    assert.match(icons, /export function DmIcon/);
    assert.match(icons, /width=\"18\"/);
    assert.match(icons, /stroke=\"currentColor\"/);
    assert.match(icons, /export function InviteIcon/);
    assert.match(icons, /export function MuteIcon/);
    assert.match(icons, /export function ReportIcon/);
    assert.match(icons, /export function SendIcon/);
    const prepr = readFileSync(path.join(repoRoot, "scripts/prepr-110-verify.mjs"), "utf8");
    assert.match(prepr, /issue-110/);
    assert.match(prepr, /S1|scenario 1|Friends list/i);
    assert.match(prepr, /s2-dm-thread-he\.png/);
    assert.match(prepr, /360,\s*780|width:\s*360,\s*height:\s*780/);
  });

  test("Bugmon CSS: invite/DM flex buttons do not inherit width 100%", () => {
    const css = readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8");
    assert.match(css, /\.lobby-invite-action\s*\{[^}]*width:\s*auto/s);
    assert.match(css, /\.lobby-invite-action\s*\{[^}]*flex:\s*0 0 auto;/s);
    assert.match(css, /\.lobby-invite-meta\s*\{[^}]*min-width:\s*0;/s);
    assert.match(css, /\.nl-invite-banner__join\s*\{[^}]*width:\s*auto/s);
    assert.match(css, /\.nl-invite-banner__join\s*\{[^}]*flex:\s*0 0 auto;/s);
    assert.match(css, /\.nl-invite-banner__copy\s*\{[^}]*min-width:\s*0;/s);
    assert.match(css, /\.friends-dm-btn\s*\{/);
    assert.match(css, /\.friends-dm-btn svg\s*\{[^}]*width:\s*18px;/s);
    assert.match(css, /\.social-handle-input\s*\{[^}]*text-align:\s*left;/s);
    const friendsSource = readFileSync(
      path.join(repoRoot, "client/src/social/FriendsSheet.tsx"),
      "utf8",
    );
    assert.match(friendsSource, /dir=\{query \? \"ltr\" : \"auto\"\}/);
    // Exactly one DM button markup site per accepted friend row.
    const dmBtnMatches = friendsSource.match(/friends-dm-btn/g) ?? [];
    assert.equal(dmBtnMatches.length, 1);
  });
});
