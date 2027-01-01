/**
 * Abuse hardening: HTTP/socket rate limiters, invite cooldown, room-code lockout.
 */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, describe, test } from "node:test";
import express from "express";
import { closeSocialDb, getSocialDb, resetSocialDbForTests } from "../server/db/index.ts";
import {
  bootstrapAccount,
  findUserByToken,
  setHandle,
} from "../server/social/account.ts";
import { acceptFriendRequest, sendFriendRequest } from "../server/social/friends.ts";
import { mountSocialRoutes } from "../server/social/routes.ts";
import {
  allowHandleChange,
  allowInviteCreate,
  allowMatchFind,
  allowRoomCreate,
  allowRoomJoinByCode,
  checkRoomCodeLockout,
  HANDLE_IP_LIMIT,
  HANDLE_USER_LIMIT,
  HANDLE_WINDOW_MS,
  INVITE_IP_LIMIT,
  INVITE_USER_LIMIT,
  INVITE_WINDOW_MS,
  MATCH_FIND_IP_LIMIT,
  MATCH_FIND_LIMIT,
  MATCH_FIND_WINDOW_MS,
  pruneRateLimitBuckets,
  recordRoomCodeFailure,
  resetRateLimitsForTests,
  ROOM_CODE_FAIL_LIMIT,
  ROOM_CODE_LOCKOUT_MS,
  ROOM_CREATE_IP_LIMIT,
  ROOM_CREATE_LIMIT,
  ROOM_CREATE_WINDOW_MS,
  ROOM_JOIN_IP_LIMIT,
  ROOM_JOIN_LIMIT,
  ROOM_JOIN_WINDOW_MS,
  SOCKET_CONN_PER_IP,
  socketConnectionCount,
  tryAcquireSocketConnection,
  releaseSocketConnection,
} from "../server/social/rateLimit.ts";
import {
  clearRoomsForTests,
  closeStaleEmptyRoomsForCreator,
  countOpenRoomsForCreator,
  getRoom,
  joinRoom,
  MAX_OPEN_ROOMS_PER_CREATOR,
} from "../server/rooms.ts";
import { bindSocketUser, resetPresenceForTests, setUserRoom } from "../server/social/presence.ts";
import { setPlayerSocialIdentity } from "../server/rooms.ts";

function tempDbPath(): string {
  return path.join(
    os.tmpdir(),
    `nine-lock-abuse-${process.pid}-${Date.now()}-${Math.random()}.sqlite`,
  );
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

describe("HTTP invite and handle limiters", () => {
  test("invite limiter blocks at user and IP thresholds and recovers after the window", () => {
    const now = 1_000_000;
    for (let i = 0; i < INVITE_USER_LIMIT; i += 1) {
      assert.equal(allowInviteCreate("user-a", "10.0.0.1", now + i).ok, true);
    }
    assert.equal(allowInviteCreate("user-a", "10.0.0.1", now + 100).ok, false);
    // Different user, same IP, still under the IP cap.
    assert.equal(allowInviteCreate("user-b", "10.0.0.1", now + 101).ok, true);
    assert.equal(allowInviteCreate("user-a", "10.0.0.1", now + INVITE_WINDOW_MS + 1).ok, true);

    resetRateLimitsForTests();
    for (let i = 0; i < INVITE_IP_LIMIT; i += 1) {
      assert.equal(allowInviteCreate(`u-${i}`, "10.0.0.2", now + i).ok, true);
    }
    assert.equal(allowInviteCreate("u-extra", "10.0.0.2", now + 200).ok, false);
    assert.equal(allowInviteCreate("u-extra", "10.0.0.3", now + 201).ok, true);
    assert.equal(allowInviteCreate("u-extra", "10.0.0.2", now + INVITE_WINDOW_MS + 1).ok, true);
  });

  test("handle limiter blocks at user and IP thresholds and recovers after the window", () => {
    const now = 2_000_000;
    for (let i = 0; i < HANDLE_USER_LIMIT; i += 1) {
      assert.equal(allowHandleChange("user-a", "10.1.0.1", now + i).ok, true);
    }
    assert.equal(allowHandleChange("user-a", "10.1.0.1", now + 20).ok, false);
    assert.equal(allowHandleChange("user-b", "10.1.0.1", now + 21).ok, true);
    assert.equal(allowHandleChange("user-a", "10.1.0.1", now + HANDLE_WINDOW_MS + 1).ok, true);

    resetRateLimitsForTests();
    for (let i = 0; i < HANDLE_IP_LIMIT; i += 1) {
      assert.equal(allowHandleChange(`h-${i}`, "10.1.0.2", now + i).ok, true);
    }
    assert.equal(allowHandleChange("h-extra", "10.1.0.2", now + 50).ok, false);
    assert.equal(allowHandleChange("h-extra", "10.1.0.3", now + 51).ok, true);
    assert.equal(allowHandleChange("h-extra", "10.1.0.2", now + HANDLE_WINDOW_MS + 1).ok, true);
  });

  test("PUT /api/account/handle returns 429 rate_limited", async () => {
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
    const base = `http://127.0.0.1:${addr.port}`;
    try {
      const boot = await fetch(`${base}/api/account/bootstrap`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: "Handler" }),
      });
      const snap = (await boot.json()) as { deviceToken: string };
      let saw429 = false;
      for (let i = 0; i < HANDLE_USER_LIMIT + 2; i += 1) {
        const res = await fetch(`${base}/api/account/handle`, {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${snap.deviceToken}`,
          },
          body: JSON.stringify({ handle: "hdl_same" }),
        });
        if (res.status === 429) {
          saw429 = true;
          const body = (await res.json()) as { code: string };
          assert.equal(body.code, "rate_limited");
          break;
        }
      }
      assert.equal(saw429, true);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
    }
  });
});

describe("socket limiters", () => {
  test("connection cap is per IP and loopback is exempt", () => {
    const ip = "203.0.113.10";
    for (let i = 0; i < SOCKET_CONN_PER_IP; i += 1) {
      assert.equal(tryAcquireSocketConnection(ip), true);
    }
    assert.equal(tryAcquireSocketConnection(ip), false);
    assert.equal(socketConnectionCount(ip), SOCKET_CONN_PER_IP);
    releaseSocketConnection(ip);
    assert.equal(tryAcquireSocketConnection(ip), true);
    assert.equal(tryAcquireSocketConnection("127.0.0.1"), true);
    for (let i = 0; i < SOCKET_CONN_PER_IP + 5; i += 1) {
      assert.equal(tryAcquireSocketConnection("127.0.0.1"), true);
    }
  });

  test("create / join / match token buckets block then refill", () => {
    const now = 3_000_000;
    const ip = "203.0.113.20";
    for (let i = 0; i < ROOM_CREATE_LIMIT; i += 1) {
      assert.equal(allowRoomCreate("sock-c", ip, now).ok, true);
    }
    assert.equal(allowRoomCreate("sock-c", ip, now).ok, false);
    assert.equal(allowRoomCreate("sock-c2", ip, now).ok, true);
    assert.equal(allowRoomCreate("sock-c", ip, now + ROOM_CREATE_WINDOW_MS).ok, true);

    resetRateLimitsForTests();
    for (let i = 0; i < ROOM_CREATE_IP_LIMIT; i += 1) {
      assert.equal(allowRoomCreate(`sock-cip-${i}`, ip, now).ok, true);
    }
    assert.equal(allowRoomCreate("sock-cip-extra", ip, now).ok, false);
    assert.equal(allowRoomCreate("sock-cip-extra", "203.0.113.22", now).ok, true);
    assert.equal(allowRoomCreate("sock-cip-extra", ip, now + ROOM_CREATE_WINDOW_MS).ok, true);

    resetRateLimitsForTests();
    for (let i = 0; i < ROOM_JOIN_LIMIT; i += 1) {
      assert.equal(allowRoomJoinByCode("sock-j", ip, now).ok, true);
    }
    assert.equal(allowRoomJoinByCode("sock-j", ip, now).ok, false);
    // Per-IP join bucket is 10x the per-socket bucket, so another socket on the same IP still passes.
    assert.equal(allowRoomJoinByCode("sock-other", ip, now).ok, true);
    // Per-socket bucket is independent of IP; a fresh socket on another IP is allowed.
    assert.equal(allowRoomJoinByCode("sock-j2", "203.0.113.21", now).ok, true);
    assert.equal(allowRoomJoinByCode("sock-j", ip, now + ROOM_JOIN_WINDOW_MS).ok, true);

    resetRateLimitsForTests();
    for (let i = 0; i < ROOM_JOIN_IP_LIMIT; i += 1) {
      assert.equal(allowRoomJoinByCode(`sock-jip-${i}`, ip, now).ok, true);
    }
    assert.equal(allowRoomJoinByCode("sock-jip-extra", ip, now).ok, false);
    assert.equal(allowRoomJoinByCode("sock-jip-extra", "203.0.113.23", now).ok, true);
    assert.equal(allowRoomJoinByCode("sock-jip-extra", ip, now + ROOM_JOIN_WINDOW_MS).ok, true);

    resetRateLimitsForTests();
    for (let i = 0; i < MATCH_FIND_LIMIT; i += 1) {
      assert.equal(allowMatchFind("sock-m", ip, now).ok, true);
    }
    assert.equal(allowMatchFind("sock-m", ip, now).ok, false);
    assert.equal(allowMatchFind("sock-m2", ip, now).ok, true);
    assert.equal(allowMatchFind("sock-m", ip, now + MATCH_FIND_WINDOW_MS).ok, true);

    resetRateLimitsForTests();
    for (let i = 0; i < MATCH_FIND_IP_LIMIT; i += 1) {
      assert.equal(allowMatchFind(`sock-mip-${i}`, ip, now).ok, true);
    }
    assert.equal(allowMatchFind("sock-mip-extra", ip, now).ok, false);
    assert.equal(allowMatchFind("sock-mip-extra", ip, now + MATCH_FIND_WINDOW_MS).ok, true);
  });

  test("room-code lockout after 5 misses, keyed by IP+user, lifts after 10 minutes", () => {
    const now = 4_000_000;
    const ip = "203.0.113.30";
    for (let i = 0; i < ROOM_CODE_FAIL_LIMIT - 1; i += 1) {
      assert.equal(recordRoomCodeFailure(ip, "user-z", now + i).ok, true);
      assert.equal(checkRoomCodeLockout(ip, "user-z", now + i).ok, true);
    }
    assert.equal(recordRoomCodeFailure(ip, "user-z", now + 10).ok, false);
    assert.equal(checkRoomCodeLockout(ip, "user-z", now + 11).ok, false);
    // Same IP, different user is a separate key.
    assert.equal(checkRoomCodeLockout(ip, "user-y", now + 11).ok, true);
    assert.equal(
      checkRoomCodeLockout(ip, "user-z", now + 10 + ROOM_CODE_LOCKOUT_MS + 1).ok,
      true,
    );
  });

  test("open-room cap closes stale empty rooms then blocks a third create", () => {
    const ip = "203.0.113.40";
    const a = joinRoom("6101", "Ada", "sock-cap-a", undefined, undefined, "create", undefined, undefined, undefined, "user-cap", ip);
    const b = joinRoom("6102", "Ada", "sock-cap-b", undefined, undefined, "create", undefined, undefined, undefined, "user-cap", ip);
    assert.equal(a.ok, true);
    assert.equal(b.ok, true);
    assert.equal(countOpenRoomsForCreator("user-cap", ip), MAX_OPEN_ROOMS_PER_CREATOR);
    const third = joinRoom("6103", "Ada", "sock-cap-c", undefined, undefined, "create", undefined, undefined, undefined, "user-cap", ip);
    assert.equal(third.ok, false);
    if (!third.ok) assert.equal(third.errorCode, "COULD_NOT_CREATE_ROOM");

    const room = getRoom("6101")!;
    room.players[0]!.connected = false;
    room.players[0]!.socketId = null;
    assert.equal(closeStaleEmptyRoomsForCreator("user-cap", ip), 1);
    const again = joinRoom("6103", "Ada", "sock-cap-d", undefined, undefined, "create", undefined, undefined, undefined, "user-cap", ip);
    assert.equal(again.ok, true);
  });

  test("prune drops expired buckets", () => {
    const now = 5_000_000;
    assert.equal(allowHandleChange("prune-user", "10.9.0.1", now).ok, true);
    pruneRateLimitBuckets(now + HANDLE_WINDOW_MS + 1);
    for (let i = 0; i < HANDLE_USER_LIMIT; i += 1) {
      assert.equal(allowHandleChange("prune-user", "10.9.0.1", now + HANDLE_WINDOW_MS + 2 + i).ok, true);
    }
  });
});

describe("invite decline cooldown", () => {
  test("POST /api/invites returns 429 after decline and does not emit a second invite", async () => {
    const db = getSocialDb();
    const now = Date.now();
    const a = bootstrapAccount(db, { displayName: "Ada" }, now);
    const b = bootstrapAccount(db, { displayName: "Dana" }, now);
    const ada = findUserByToken(db, a.deviceToken!)!;
    const dana = findUserByToken(db, b.deviceToken!)!;
    assert.equal(setHandle(db, ada, "ada_inv", now).ok, true);
    assert.equal(setHandle(db, findUserByToken(db, b.deviceToken!)!, "dana_inv", now).ok, true);
    const ada2 = findUserByToken(db, a.deviceToken!)!;
    const dana2 = findUserByToken(db, b.deviceToken!)!;
    const req = sendFriendRequest(db, ada2, { handle: "dana_inv" }, now);
    assert.equal(req.ok, true);
    if (!req.ok) throw new Error("friend request failed");
    assert.equal(acceptFriendRequest(db, dana2, req.friendshipId, now).ok, true);

    const createdRoom = joinRoom("6201", "Ada", "sock-inv-ada", undefined, undefined, "create");
    assert.equal(createdRoom.ok, true);
    if (!createdRoom.ok) throw new Error("room create failed");
    setPlayerSocialIdentity("6201", createdRoom.playerId, {
      socialUserId: ada2.id,
      handle: "ada_inv",
    });
    bindSocketUser("sock-inv-ada", ada2.id);
    setUserRoom(ada2.id, "6201");

    const emitted: string[] = [];
    const app = express();
    app.use(express.json());
    mountSocialRoutes(app, {
      emitToUser: (_userId, event) => {
        emitted.push(event);
      },
    });
    const server = createServer(app);
    await new Promise<void>((resolve, reject) => {
      server.listen(0, "127.0.0.1", () => resolve());
      server.on("error", reject);
    });
    const addr = server.address();
    assert.ok(addr && typeof addr !== "string");
    const base = `http://127.0.0.1:${addr.port}`;

    try {
      const first = await fetch(`${base}/api/invites`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${a.deviceToken}`,
        },
        body: JSON.stringify({ roomCode: "6201", recipientId: dana2.id }),
      });
      assert.equal(first.status, 201);
      const firstBody = (await first.json()) as { invite: { id: string } };
      assert.ok(emitted.includes("invite:received"));
      const pushesAfterFirst = emitted.filter((e) => e === "invite:received").length;

      const declined = await fetch(`${base}/api/invites/${firstBody.invite.id}/decline`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${b.deviceToken}`,
        },
        body: JSON.stringify({}),
      });
      assert.equal(declined.status, 200);

      const again = await fetch(`${base}/api/invites`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${a.deviceToken}`,
        },
        body: JSON.stringify({ roomCode: "6201", recipientId: dana2.id }),
      });
      assert.equal(again.status, 429);
      const againBody = (await again.json()) as { code: string };
      assert.equal(againBody.code, "rate_limited");
      assert.equal(emitted.filter((e) => e === "invite:received").length, pushesAfterFirst);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
    }
  });
});
