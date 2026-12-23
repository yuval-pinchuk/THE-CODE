/**
 * Room-join push for offline / backgrounded players.
 */
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, test } from "node:test";
import type { Room } from "../server/rooms.ts";
import {
  buildFcmRoomJoinMessage,
  buildRoomJoinWebPayload,
  dropRoomSubscriptions,
  fcmConfigured,
  initFcmFromEnv,
  joinPushDedupHasForTests,
  notifyRoomJoinPlayers,
  resetPushStateForTests,
  roomJoinPushCopy,
  sanitizePushDisplayName,
  saveFcmToken,
  saveSubscription,
  setFcmFetchForTests,
  setWebPushSendForTests,
} from "../server/push.ts";
import { clearRoomsForTests, findMatch, joinRoom } from "../server/rooms.ts";

const repoRoot = path.join(import.meta.dirname, "..");

afterEach(() => {
  resetPushStateForTests();
  initFcmFromEnv({ FCM_SERVICE_ACCOUNT_JSON: "" });
  clearRoomsForTests();
});

function validToken(n = 140): string {
  return `fcm_${"A".repeat(n)}_:-_token`;
}

function webSub(endpoint = "https://fcm.googleapis.com/fcm/send/join-test") {
  return {
    endpoint,
    keys: { p256dh: "p256", auth: "auth" },
  };
}

function human(
  id: string,
  connected: boolean,
  name = "Ada",
): Room["players"][number] {
  return { id, isBot: false, connected, name } as Room["players"][number];
}

function lobbyRoom(players: Room["players"]): Room {
  return {
    code: "4321",
    phase: "lobby",
    turnPlayerId: null,
    roundId: null,
    turnSerial: 0,
    players,
  } as Room;
}

function enableFcm(): string {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  initFcmFromEnv({
    FCM_SERVICE_ACCOUNT_JSON: JSON.stringify({
      project_id: "nine-lock-test",
      client_email: "fcm@nine-lock-test.iam.gserviceaccount.com",
      private_key: pem,
    }),
  });
  assert.equal(fcmConfigured(), true);
  return pem;
}

test("sanitizePushDisplayName strips control chars and caps length", () => {
  assert.equal(sanitizePushDisplayName("  Ada\u0000\n  "), "Ada");
  assert.equal(sanitizePushDisplayName("x".repeat(40)).length, 20);
});

test("roomJoinPushCopy is HE + EN and names the joiner safely", () => {
  const en = roomJoinPushCopy("4321", "Bea", "en");
  assert.equal(en.title, "Someone joined Nine Lock");
  assert.equal(en.body, "Room 4321: Bea joined.");

  const he = roomJoinPushCopy("4321", "ביא", "he");
  assert.equal(he.title, "מישהו הצטרף ב-Nine Lock");
  assert.equal(he.body, "חדר 4321: ביא הצטרף.");

  const web = buildRoomJoinWebPayload("4321", "Bea", "en");
  assert.equal(web.title, "Nine Lock");
  assert.equal(web.tag, "join-4321");
  assert.equal(web.url, "/?room=4321");
  assert.match(web.body, /Bea/);
});

test("buildFcmRoomJoinMessage is data-only with room_join type and joiner", () => {
  const payload = buildFcmRoomJoinMessage(validToken(), "4321", "Bea") as {
    message: {
      data: Record<string, string>;
      notification?: unknown;
      android: { priority: string; ttl: string };
    };
  };
  assert.equal(payload.message.data.type, "room_join");
  assert.equal(payload.message.data.room, "4321");
  assert.equal(payload.message.data.joiner, "Bea");
  assert.equal(payload.message.notification, undefined);
  assert.equal(payload.message.android.priority, "HIGH");
  assert.equal(payload.message.android.ttl, "600s");
  assert.doesNotMatch(JSON.stringify(payload), /sessionToken|private_key|VAPID/i);
});

test("disconnected player receives Web Push and FCM when another player joins", async () => {
  enableFcm();
  let fcmPosts = 0;
  let webPosts = 0;
  setFcmFetchForTests(async (input, init) => {
    const url = String(input);
    if (url.includes("oauth2.googleapis.com/token")) {
      return new Response(JSON.stringify({ access_token: "ya29.test", expires_in: 3600 }), {
        status: 200,
      });
    }
    if (url.includes("fcm.googleapis.com")) {
      fcmPosts += 1;
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        message?: { data?: Record<string, string>; notification?: unknown };
      };
      assert.equal(body.message?.data?.type, "room_join");
      assert.equal(body.message?.data?.room, "4321");
      assert.equal(body.message?.data?.joiner, "Bea");
      assert.equal(body.message?.notification, undefined);
      return new Response("{}", { status: 200 });
    }
    throw new Error(`unexpected fetch ${url}`);
  });
  setWebPushSendForTests(async (_sub, payload) => {
    webPosts += 1;
    const data = JSON.parse(payload) as { title: string; body: string; tag: string; url: string };
    assert.equal(data.title, "Nine Lock");
    assert.equal(data.tag, "join-4321");
    assert.equal(data.url, "/?room=4321");
    assert.match(data.body, /Bea/);
  });

  const host = human("host", false, "Ada");
  const joiner = human("joiner", true, "Bea");
  const room = lobbyRoom([host, joiner]);
  assert.deepEqual(saveFcmToken(room, "host", validToken()), { ok: true });
  assert.deepEqual(saveSubscription(room, "host", webSub()), { ok: true });

  notifyRoomJoinPlayers(room, "joiner");
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(fcmPosts, 1);
  assert.equal(webPosts, 1);
  assert.equal(joinPushDedupHasForTests("4321", "host", "joiner"), true);
});

test("connected player with active socket does not receive a room-join push", async () => {
  enableFcm();
  let fcmPosts = 0;
  let webPosts = 0;
  setFcmFetchForTests(async (input) => {
    const url = String(input);
    if (url.includes("oauth2.googleapis.com/token")) {
      return new Response(JSON.stringify({ access_token: "ya29.test", expires_in: 3600 }), {
        status: 200,
      });
    }
    fcmPosts += 1;
    return new Response("{}", { status: 200 });
  });
  setWebPushSendForTests(async () => {
    webPosts += 1;
  });

  const host = human("host", true, "Ada");
  const joiner = human("joiner", true, "Bea");
  const room = lobbyRoom([host, joiner]);
  assert.deepEqual(saveFcmToken(room, "host", validToken()), { ok: true });
  assert.deepEqual(saveSubscription(room, "host", webSub()), { ok: true });

  notifyRoomJoinPlayers(room, "joiner");
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(fcmPosts, 0);
  assert.equal(webPosts, 0);
});

test("joining player themselves does not receive a room-join push", async () => {
  enableFcm();
  let fcmPosts = 0;
  setFcmFetchForTests(async (input) => {
    const url = String(input);
    if (url.includes("oauth2.googleapis.com/token")) {
      return new Response(JSON.stringify({ access_token: "ya29.test", expires_in: 3600 }), {
        status: 200,
      });
    }
    fcmPosts += 1;
    return new Response("{}", { status: 200 });
  });

  const host = human("host", false, "Ada");
  const joiner = human("joiner", false, "Bea");
  const room = lobbyRoom([host, joiner]);
  // Joiner has a registration but is the one who just joined — must not self-notify.
  assert.deepEqual(saveFcmToken(room, "joiner", validToken()), { ok: true });
  notifyRoomJoinPlayers(room, "joiner");
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(fcmPosts, 0);
});

test("rapid duplicate join within dedup window does not resend", async () => {
  enableFcm();
  let fcmPosts = 0;
  setFcmFetchForTests(async (input) => {
    const url = String(input);
    if (url.includes("oauth2.googleapis.com/token")) {
      return new Response(JSON.stringify({ access_token: "ya29.test", expires_in: 3600 }), {
        status: 200,
      });
    }
    fcmPosts += 1;
    return new Response("{}", { status: 200 });
  });

  const host = human("host", false, "Ada");
  const joiner = human("joiner", true, "Bea");
  const room = lobbyRoom([host, joiner]);
  assert.deepEqual(saveFcmToken(room, "host", validToken()), { ok: true });

  notifyRoomJoinPlayers(room, "joiner");
  notifyRoomJoinPlayers(room, "joiner");
  notifyRoomJoinPlayers(room, "joiner");
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(fcmPosts, 1);
});

test("missing FCM_SERVICE_ACCOUNT_JSON is a safe no-op for room-join FCM", async () => {
  initFcmFromEnv({});
  assert.equal(fcmConfigured(), false);
  let fetched = 0;
  setFcmFetchForTests(async () => {
    fetched += 1;
    return new Response("{}", { status: 200 });
  });

  const host = human("host", false, "Ada");
  const joiner = human("joiner", true, "Bea");
  const room = lobbyRoom([host, joiner]);
  assert.deepEqual(saveFcmToken(room, "host", validToken()), { ok: true });
  assert.doesNotThrow(() => notifyRoomJoinPlayers(room, "joiner"));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(fetched, 0);
});

test("notifyRoomJoinPlayers never throws on delivery errors", async () => {
  enableFcm();
  setFcmFetchForTests(async () => {
    throw new Error("network down");
  });
  setWebPushSendForTests(async () => {
    throw Object.assign(new Error("gone"), { statusCode: 500 });
  });

  const host = human("host", false, "Ada");
  const joiner = human("joiner", true, "Bea");
  const room = lobbyRoom([host, joiner]);
  assert.deepEqual(saveFcmToken(room, "host", validToken()), { ok: true });
  assert.deepEqual(saveSubscription(room, "host", webSub()), { ok: true });
  assert.doesNotThrow(() => notifyRoomJoinPlayers(room, "joiner"));
  await new Promise((r) => setTimeout(r, 30));
});

test("dropRoomSubscriptions clears join-push dedup for that room", () => {
  const host = human("host", false, "Ada");
  const joiner = human("joiner", true, "Bea");
  const room = lobbyRoom([host, joiner]);
  assert.deepEqual(saveFcmToken(room, "host", validToken()), { ok: true });
  notifyRoomJoinPlayers(room, "joiner");
  assert.equal(joinPushDedupHasForTests("4321", "host", "joiner"), true);
  dropRoomSubscriptions("4321");
  assert.equal(joinPushDedupHasForTests("4321", "host", "joiner"), false);
});

test("server wires notifyRoomJoinPlayers for code join and matchmaking", () => {
  const indexSrc = readFileSync(path.join(repoRoot, "server/index.ts"), "utf8");
  assert.match(indexSrc, /import \{[\s\S]*notifyRoomJoinPlayers[\s\S]*\} from "\.\/push\.js"/);
  // room:join — fresh seats only (skip session resume).
  assert.match(indexSrc, /!payload\?\.sessionToken && !payload\?\.playerId/);
  assert.match(indexSrc, /notifyRoomJoinPlayers\(result\.room, result\.playerId\)/);
  // Both room:join and match:find call sites (plus approve).
  const calls = indexSrc.match(/notifyRoomJoinPlayers\(result\.room,\s*result\.playerId\)/g) ?? [];
  assert.ok(calls.length >= 2, `expected ≥2 notify call sites, got ${calls.length}`);
  assert.match(indexSrc, /socket\.on\("match:find"/);
  assert.match(indexSrc, /socket\.on\("room:join"/);
});

test("Android TurnMessagingService handles room_join with HE+EN and deep-link", () => {
  const service = readFileSync(
    path.join(
      repoRoot,
      "android/app/src/main/java/com/yuvalpinchuk/ninelock/TurnMessagingService.java",
    ),
    "utf8",
  );
  assert.match(service, /"room_join"/);
  assert.match(service, /Someone joined Nine Lock/);
  assert.match(service, /מישהו הצטרף ב-Nine Lock/);
  assert.match(service, /ninelock:\/\/room\//);
  assert.match(service, /showRoomJoinNotification/);
});

test("SW notificationclick still opens payload url (room deep-link)", () => {
  const sw = readFileSync(path.join(repoRoot, "client/public/sw.js"), "utf8");
  assert.match(sw, /event\.notification\.data\.url/);
  assert.match(sw, /openWindow\(url\)/);
});

test("joinRoom + findMatch fresh seats are the triggers covered by notify wiring", () => {
  // Sanity: both paths exist and add a second player into an existing lobby.
  // Push delivery itself is covered above; this guards the room APIs the
  // socket handlers call before notifyRoomJoinPlayers.
  clearRoomsForTests();
  const created = joinRoom("5555", "Host", "sock-host", undefined, undefined, "create");
  assert.equal(created.ok, true);
  if (!created.ok) return;

  // Mark host disconnected the way a backgrounded client would be.
  created.room.players[0].connected = false;

  const joined = joinRoom("5555", "Guest", "sock-guest", undefined, undefined, "join");
  assert.equal(joined.ok, true);
  if (!joined.ok) return;
  assert.equal(joined.room.players.length, 2);

  clearRoomsForTests();
  const matchHost = findMatch("Host", 2, "any", "sock-m-host");
  assert.equal(matchHost.ok, true);
  if (!matchHost.ok) return;
  matchHost.room.players[0].connected = false;

  const matched = findMatch("Guest", 2, "any", "sock-m-guest");
  assert.equal(matched.ok, true);
  if (!matched.ok) return;
  assert.equal(matched.room.players.length, 2);
  assert.equal(matched.room.code, matchHost.room.code);
});
