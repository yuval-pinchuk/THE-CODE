/**
 * Server FCM + push registry (issue #86).
 */
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { afterEach, test } from "node:test";
import type { Room } from "../server/rooms.ts";
import {
  buildFcmJwt,
  buildFcmTurnMessage,
  dropRoomSubscriptions,
  fcmConfigured,
  getPushEntryForTests,
  initFcmFromEnv,
  isFcmToken,
  notifyTurnPlayers,
  removeSubscription,
  resetPushStateForTests,
  saveFcmToken,
  saveSubscription,
  setFcmFetchForTests,
} from "../server/push.ts";

afterEach(() => {
  resetPushStateForTests();
  initFcmFromEnv({ FCM_SERVICE_ACCOUNT_JSON: "" });
});

function validToken(n = 140): string {
  return `fcm_${"A".repeat(n)}_:-_token`;
}

function fakeRoom(overrides: Partial<Room> & { players: Room["players"] }): Room {
  return {
    code: "1234",
    phase: "playing",
    turnPlayerId: overrides.players[0]?.id ?? "p1",
    roundId: "round-1",
    turnSerial: 1,
    ...overrides,
  } as Room;
}

function human(id: string, connected: boolean) {
  return { id, isBot: false, connected, name: "Ada" } as Room["players"][number];
}

test("isFcmToken validates type, length, and charset", () => {
  assert.equal(isFcmToken(validToken()), true);
  assert.equal(isFcmToken("short"), false);
  assert.equal(isFcmToken("x".repeat(50)), false);
  assert.equal(isFcmToken(`${"A".repeat(140)}!`), false);
  assert.equal(isFcmToken(null), false);
  assert.equal(isFcmToken(123), false);
  assert.equal(isFcmToken("A".repeat(5000)), false);
});

test("saveFcmToken stores, replaces on refresh, and rejects invalid tokens", () => {
  const room = fakeRoom({ players: [human("p1", true)] });
  const bad = saveFcmToken(room, "p1", "nope");
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.equal(bad.errorCode, "INVALID_PUSH");

  const first = validToken(120);
  assert.deepEqual(saveFcmToken(room, "p1", first), { ok: true });
  assert.equal(getPushEntryForTests("p1")?.fcmToken, first);

  const second = validToken(130);
  assert.deepEqual(saveFcmToken(room, "p1", second), { ok: true });
  assert.equal(getPushEntryForTests("p1")?.fcmToken, second);

  const outsider = saveFcmToken(room, "missing", second);
  assert.equal(outsider.ok, false);
});

test("removeSubscription and dropRoomSubscriptions clear FCM tokens", () => {
  const room = fakeRoom({ players: [human("p1", true), human("p2", true)] });
  assert.deepEqual(saveFcmToken(room, "p1", validToken()), { ok: true });
  assert.deepEqual(saveFcmToken(room, "p2", validToken(150)), { ok: true });
  removeSubscription("p1");
  assert.equal(getPushEntryForTests("p1"), undefined);
  assert.ok(getPushEntryForTests("p2"));
  dropRoomSubscriptions("1234");
  assert.equal(getPushEntryForTests("p2"), undefined);
});

test("web subscription and FCM token can coexist on the same player", () => {
  const room = fakeRoom({ players: [human("p1", true)] });
  const sub = {
    endpoint: "https://fcm.googleapis.com/fcm/send/abc",
    keys: { p256dh: "p", auth: "a" },
  };
  assert.deepEqual(saveSubscription(room, "p1", sub), { ok: true });
  assert.deepEqual(saveFcmToken(room, "p1", validToken()), { ok: true });
  const entry = getPushEntryForTests("p1");
  assert.equal(entry?.subscription?.endpoint, sub.endpoint);
  assert.ok(entry?.fcmToken);
});

test("lastNotifiedKey dedupes so one turn sends at most once", async () => {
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

  let fcmPosts = 0;
  setFcmFetchForTests(async (input, init) => {
    const url = String(input);
    if (url.includes("oauth2.googleapis.com/token")) {
      return new Response(JSON.stringify({ access_token: "ya29.test", expires_in: 3600 }), { status: 200 });
    }
    if (url.includes("fcm.googleapis.com")) {
      fcmPosts += 1;
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        message?: { data?: Record<string, string>; notification?: unknown; android?: { priority?: string; ttl?: string } };
      };
      assert.equal(body.message?.data?.type, "turn");
      assert.equal(body.message?.data?.room, "1234");
      assert.equal(body.message?.notification, undefined);
      assert.equal(body.message?.android?.priority, "HIGH");
      assert.equal(body.message?.android?.ttl, "3600s");
      const serialized = JSON.stringify(body);
      assert.doesNotMatch(serialized, /Ada|guess|board|secret/i);
      return new Response("{}", { status: 200 });
    }
    throw new Error(`unexpected fetch ${url}`);
  });

  const room = fakeRoom({ players: [human("p1", false)] });
  assert.deepEqual(saveFcmToken(room, "p1", validToken()), { ok: true });
  notifyTurnPlayers(room);
  notifyTurnPlayers(room);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(fcmPosts, 1);
  assert.equal(getPushEntryForTests("p1")?.lastNotifiedKey, "round-1:p1:1");
});

test("buildFcmTurnMessage is strictly data-only with HIGH priority and 1h TTL", () => {
  const payload = buildFcmTurnMessage(validToken(), "9876") as {
    message: { token: string; data: Record<string, string>; android: { priority: string; ttl: string }; notification?: unknown };
  };
  assert.equal(payload.message.data.type, "turn");
  assert.equal(payload.message.data.room, "9876");
  assert.equal(Object.keys(payload.message.data).sort().join(","), "room,type");
  assert.equal(payload.message.notification, undefined);
  assert.equal(payload.message.android.priority, "HIGH");
  assert.equal(payload.message.android.ttl, "3600s");
});

test("buildFcmJwt produces a three-part RS256 JWT", () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const jwt = buildFcmJwt({
    project_id: "nine-lock-test",
    client_email: "fcm@nine-lock-test.iam.gserviceaccount.com",
    private_key: pem,
  });
  const parts = jwt.split(".");
  assert.equal(parts.length, 3);
  const header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
  assert.equal(header.alg, "RS256");
  const claim = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  assert.equal(claim.iss, "fcm@nine-lock-test.iam.gserviceaccount.com");
  assert.equal(claim.scope, "https://www.googleapis.com/auth/firebase.messaging");
  assert.equal(claim.aud, "https://oauth2.googleapis.com/token");
});

test("FCM UNREGISTERED / 404 cleans up the token", async () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  initFcmFromEnv({
    FCM_SERVICE_ACCOUNT_JSON: JSON.stringify({
      project_id: "nine-lock-test",
      client_email: "fcm@nine-lock-test.iam.gserviceaccount.com",
      private_key: pem,
    }),
  });

  setFcmFetchForTests(async (input) => {
    const url = String(input);
    if (url.includes("oauth2.googleapis.com/token")) {
      return new Response(JSON.stringify({ access_token: "ya29.test", expires_in: 3600 }), { status: 200 });
    }
    return new Response(JSON.stringify({ error: { status: "NOT_FOUND", details: [{ errorCode: "UNREGISTERED" }] } }), {
      status: 404,
    });
  });

  const room = fakeRoom({ players: [human("p1", false)] });
  assert.deepEqual(saveFcmToken(room, "p1", validToken()), { ok: true });
  notifyTurnPlayers(room);
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(getPushEntryForTests("p1"), undefined);
});

test("missing FCM_SERVICE_ACCOUNT_JSON is a safe no-op", async () => {
  initFcmFromEnv({});
  assert.equal(fcmConfigured(), false);
  let fetched = 0;
  setFcmFetchForTests(async () => {
    fetched += 1;
    return new Response("{}", { status: 200 });
  });
  const room = fakeRoom({ players: [human("p1", false)] });
  assert.deepEqual(saveFcmToken(room, "p1", validToken()), { ok: true });
  notifyTurnPlayers(room);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(fetched, 0);
  assert.ok(getPushEntryForTests("p1")?.fcmToken);
});

test("leaving the room drops the player's push entry on the next notify", () => {
  const room = fakeRoom({ players: [human("p1", false)] });
  assert.deepEqual(saveFcmToken(room, "p1", validToken()), { ok: true });
  const emptied = fakeRoom({ players: [], turnPlayerId: null, phase: "lobby" as Room["phase"] });
  emptied.code = "1234";
  notifyTurnPlayers(emptied);
  assert.equal(getPushEntryForTests("p1"), undefined);
});
