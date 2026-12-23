import { createSign, createPrivateKey } from "node:crypto";
import webpush from "web-push";
import { deny } from "../shared/errorCodes.js";
import type { Room } from "./rooms.js";

/** Browser push subscription as produced by PushSubscription.toJSON(). */
export interface PushSubscriptionData {
  endpoint: string;
  expirationTime?: number | null;
  keys: { p256dh: string; auth: string };
}

interface PushEntry {
  roomCode: string;
  /** Web Push subscription, when the player registered from a browser. */
  subscription: PushSubscriptionData | null;
  /** Native Android FCM registration token. */
  fcmToken: string | null;
  /** Turn key we already pinged for, so one turn sends at most one push. */
  lastNotifiedKey: string | null;
}

/** Keyed by player id. In-memory, like room state. */
const entries = new Map<string, PushEntry>();

const TURN_PUSH_TTL_SECONDS = 60 * 60;
/** Room-join alerts are timely; shorter than turn so stale invites do not linger. */
const JOIN_PUSH_TTL_SECONDS = 10 * 60;
/** Dedup window so a rapid reconnect of the same joiner does not flood recipients. */
const JOIN_PUSH_DEDUP_MS = 30_000;
/** FCM registration tokens are opaque; keep a tight charset and length band. */
const FCM_TOKEN_MIN = 100;
const FCM_TOKEN_MAX = 4096;
const FCM_TOKEN_RE = /^[A-Za-z0-9_\-:]+$/;

/** Keys: `${roomCode}:${recipientId}:${joinerId}` → expiry epoch ms. */
const joinPushDedup = new Map<string, number>();

let publicKey = "";
let fcmWarnedMissing = false;

export type FcmServiceAccount = {
  project_id: string;
  client_email: string;
  private_key: string;
};

type FcmAccessCache = {
  token: string;
  /** unix seconds when the cached token should be refreshed */
  expiresAt: number;
};

let fcmAccount: FcmServiceAccount | null = null;
let fcmAccess: FcmAccessCache | null = null;
/** Injected in tests; production uses global fetch. */
let fcmFetch: typeof fetch = globalThis.fetch.bind(globalThis);
/** Injected in tests; production uses web-push. */
type WebPushSend = (
  subscription: PushSubscriptionData,
  payload: string,
  options?: { TTL?: number },
) => Promise<unknown>;
let webPushSend: WebPushSend = (subscription, payload, options) =>
  webpush.sendNotification(subscription, payload, options);

function initVapid(): void {
  const subject = process.env.VAPID_SUBJECT || "mailto:admin@example.com";
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;

  if (pub && priv) {
    publicKey = pub;
    webpush.setVapidDetails(subject, pub, priv);
    return;
  }

  // Dev fallback: fresh keys each start. Browsers re-subscribe automatically on rejoin.
  const keys = webpush.generateVAPIDKeys();
  publicKey = keys.publicKey;
  webpush.setVapidDetails(subject, keys.publicKey, keys.privateKey);
  console.warn(
    "[push] VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY not set; using temporary keys. Set them so push keeps working across restarts.",
  );
}

initVapid();
initFcmFromEnv();

export function getVapidPublicKey(): string {
  return publicKey;
}

/** Parse `FCM_SERVICE_ACCOUNT_JSON`. Missing/empty → safe no-op with one warning. */
export function initFcmFromEnv(env: NodeJS.ProcessEnv = process.env): void {
  fcmAccount = null;
  fcmAccess = null;
  const raw = env.FCM_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) {
    if (!fcmWarnedMissing) {
      fcmWarnedMissing = true;
      console.warn(
        "[push] FCM_SERVICE_ACCOUNT_JSON not set; Android turn push is a no-op until the Fly secret is configured.",
      );
    }
    return;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<FcmServiceAccount>;
    if (
      typeof parsed.project_id !== "string" ||
      !parsed.project_id ||
      typeof parsed.client_email !== "string" ||
      !parsed.client_email ||
      typeof parsed.private_key !== "string" ||
      !parsed.private_key.includes("PRIVATE KEY")
    ) {
      console.warn("[push] FCM_SERVICE_ACCOUNT_JSON is present but incomplete; Android turn push is a no-op.");
      return;
    }
    fcmAccount = {
      project_id: parsed.project_id,
      client_email: parsed.client_email,
      private_key: parsed.private_key.replace(/\\n/g, "\n"),
    };
  } catch {
    console.warn("[push] FCM_SERVICE_ACCOUNT_JSON is not valid JSON; Android turn push is a no-op.");
  }
}

export function fcmConfigured(): boolean {
  return fcmAccount !== null;
}

/** Test seam: swap fetch used for OAuth + FCM HTTP v1. */
export function setFcmFetchForTests(next: typeof fetch): void {
  fcmFetch = next;
}

export function resetPushStateForTests(): void {
  entries.clear();
  joinPushDedup.clear();
  fcmAccess = null;
  fcmFetch = globalThis.fetch.bind(globalThis);
  webPushSend = (subscription, payload, options) =>
    webpush.sendNotification(subscription, payload, options);
}

/** Test seam: swap Web Push sender. */
export function setWebPushSendForTests(next: WebPushSend): void {
  webPushSend = next;
}

const ALLOWED_PUSH_HOSTS = [
  "fcm.googleapis.com",
  "android.googleapis.com",
  "updates.push.services.mozilla.com",
  "updates-autopush.stage.mozaws.net",
  "updates-autopush.dev.mozaws.net",
  "web.push.apple.com",
  "*.notify.windows.com",
  "*.push.microsoft.com",
];

function isAllowedPushEndpoint(endpoint: string): boolean {
  try {
    const url = new URL(endpoint);
    if (url.protocol !== "https:") return false;

    return ALLOWED_PUSH_HOSTS.some((pattern) => {
      if (pattern.startsWith("*.")) {
        return url.hostname.endsWith(pattern.slice(1));
      }
      return url.hostname === pattern;
    });
  } catch {
    return false;
  }
}

function isSubscription(value: unknown): value is PushSubscriptionData {
  if (!value || typeof value !== "object") return false;
  const sub = value as Partial<PushSubscriptionData>;
  if (typeof sub.endpoint !== "string" || !sub.endpoint.startsWith("https://")) return false;
  if (!isAllowedPushEndpoint(sub.endpoint)) return false;
  const keys = sub.keys as Partial<PushSubscriptionData["keys"]> | undefined;
  return typeof keys?.p256dh === "string" && typeof keys?.auth === "string";
}

/** Strict FCM token shape: type, length, and charset only. */
export function isFcmToken(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length >= FCM_TOKEN_MIN &&
    value.length <= FCM_TOKEN_MAX &&
    FCM_TOKEN_RE.test(value)
  );
}

function ensureEntry(playerId: string, roomCode: string): PushEntry {
  const existing = entries.get(playerId);
  if (existing && existing.roomCode === roomCode) return existing;
  const fresh: PushEntry = {
    roomCode,
    subscription: existing?.roomCode === roomCode ? existing.subscription : null,
    fcmToken: existing?.roomCode === roomCode ? existing.fcmToken : null,
    lastNotifiedKey: null,
  };
  entries.set(playerId, fresh);
  return fresh;
}

export function saveSubscription(
  room: Room,
  playerId: string,
  raw: unknown,
): { ok: true } | ReturnType<typeof deny> {
  const player = room.players.find((p) => p.id === playerId);
  if (!player || player.isBot) return deny("Player not in room.", "PLAYER_NOT_IN_ROOM");
  if (!isSubscription(raw)) return deny("Invalid push subscription.", "INVALID_PUSH");

  const entry = ensureEntry(playerId, room.code);
  entry.roomCode = room.code;
  entry.subscription = {
    endpoint: raw.endpoint,
    expirationTime: raw.expirationTime ?? null,
    keys: { p256dh: raw.keys.p256dh, auth: raw.keys.auth },
  };
  entry.lastNotifiedKey = null;
  return { ok: true };
}

export function saveFcmToken(
  room: Room,
  playerId: string,
  raw: unknown,
): { ok: true } | ReturnType<typeof deny> {
  const player = room.players.find((p) => p.id === playerId);
  if (!player || player.isBot) return deny("Player not in room.", "PLAYER_NOT_IN_ROOM");
  if (!isFcmToken(raw)) return deny("Invalid push subscription.", "INVALID_PUSH");

  const entry = ensureEntry(playerId, room.code);
  entry.roomCode = room.code;
  entry.fcmToken = raw;
  entry.lastNotifiedKey = null;
  return { ok: true };
}

export function removeSubscription(playerId: string): void {
  entries.delete(playerId);
}

/** Drop only the FCM token for a player (web subscription kept if present). */
export function removeFcmToken(playerId: string): void {
  const entry = entries.get(playerId);
  if (!entry) return;
  entry.fcmToken = null;
  if (!entry.subscription) entries.delete(playerId);
}

/** Call when a room is deleted so its subscriptions don't linger. */
export function dropRoomSubscriptions(roomCode: string): void {
  for (const [playerId, entry] of entries) {
    if (entry.roomCode === roomCode) entries.delete(playerId);
  }
  clearJoinPushDedupForRoom(roomCode);
}

/** Drop join-push dedup keys for a closed room. */
export function clearJoinPushDedupForRoom(roomCode: string): void {
  const prefix = `${roomCode}:`;
  for (const key of joinPushDedup.keys()) {
    if (key.startsWith(prefix)) joinPushDedup.delete(key);
  }
}

export function getPushEntryForTests(playerId: string): PushEntry | undefined {
  return entries.get(playerId);
}

function base64Url(input: string | Buffer): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf.toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

/** Build a Google OAuth2 JWT assertion (RS256) for the FCM scope. */
export function buildFcmJwt(account: FcmServiceAccount, nowSec = Math.floor(Date.now() / 1000)): string {
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64Url(
    JSON.stringify({
      iss: account.client_email,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
      iat: nowSec,
      exp: nowSec + 3600,
    }),
  );
  const signingInput = `${header}.${claim}`;
  const key = createPrivateKey(account.private_key);
  const signer = createSign("RSA-SHA256");
  signer.update(signingInput);
  signer.end();
  const signature = base64Url(signer.sign(key));
  return `${signingInput}.${signature}`;
}

/** Strictly data-only FCM HTTP v1 body — no notification block, no PII. */
export function buildFcmTurnMessage(token: string, roomCode: string): object {
  return {
    message: {
      token,
      data: {
        type: "turn",
        room: roomCode,
      },
      android: {
        priority: "HIGH",
        ttl: "3600s",
      },
    },
  };
}

/** Strip control chars from a display name before putting it in a push payload. */
export function sanitizePushDisplayName(name: string): string {
  return name.replace(/[\u0000-\u001F\u007F]/g, "").trim().slice(0, 20);
}

/** HE + EN tray copy for room-join alerts (Android renders from locale prefs). */
export function roomJoinPushCopy(
  roomCode: string,
  joinerName: string,
  locale: "he" | "en",
): { title: string; body: string } {
  const name = sanitizePushDisplayName(joinerName) || (locale === "he" ? "שחקן" : "A player");
  if (locale === "he") {
    return {
      title: "מישהו הצטרף ב-Nine Lock",
      body: `חדר ${roomCode}: ${name} הצטרף.`,
    };
  }
  return {
    title: "Someone joined Nine Lock",
    body: `Room ${roomCode}: ${name} joined.`,
  };
}

/** Web Push payload for a room join — tone matches turn alerts, deep-links into the room. */
export function buildRoomJoinWebPayload(
  roomCode: string,
  joinerName: string,
  locale: "he" | "en" = "en",
): { title: string; body: string; tag: string; url: string } {
  const copy = roomJoinPushCopy(roomCode, joinerName, locale);
  return {
    title: "Nine Lock",
    body: copy.body,
    tag: `join-${roomCode}`,
    url: `/?room=${roomCode}`,
  };
}

/** Data-only FCM body for room-join; Android builds HE/EN tray copy + deep-link. */
export function buildFcmRoomJoinMessage(
  token: string,
  roomCode: string,
  joinerName: string,
): object {
  return {
    message: {
      token,
      data: {
        type: "room_join",
        room: roomCode,
        joiner: sanitizePushDisplayName(joinerName),
      },
      android: {
        priority: "HIGH",
        ttl: `${JOIN_PUSH_TTL_SECONDS}s`,
      },
    },
  };
}

async function getFcmAccessToken(): Promise<string | null> {
  if (!fcmAccount) return null;
  const now = Math.floor(Date.now() / 1000);
  if (fcmAccess && fcmAccess.expiresAt > now + 60) return fcmAccess.token;

  const assertion = buildFcmJwt(fcmAccount, now);
  const body = new URLSearchParams({
    grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
    assertion,
  });
  try {
    const res = await fcmFetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
    if (!res.ok) {
      console.warn("[push] FCM OAuth token request failed", res.status);
      return null;
    }
    const json = (await res.json()) as { access_token?: string; expires_in?: number };
    if (typeof json.access_token !== "string" || !json.access_token) return null;
    const ttl = typeof json.expires_in === "number" && json.expires_in > 0 ? json.expires_in : 3600;
    fcmAccess = { token: json.access_token, expiresAt: now + ttl };
    return json.access_token;
  } catch (err) {
    console.warn("[push] FCM OAuth token request error", err);
    return null;
  }
}

function fcmErrorMeansUnregistered(status: number, bodyText: string): boolean {
  if (status === 404) return true;
  const upper = bodyText.toUpperCase();
  return (
    upper.includes("UNREGISTERED") ||
    upper.includes("NOT_FOUND") ||
    upper.includes("INVALID_ARGUMENT")
  );
}

async function sendWeb(
  playerId: string,
  entry: PushEntry,
  payload: object,
  ttlSeconds = TURN_PUSH_TTL_SECONDS,
): Promise<void> {
  if (!entry.subscription) return;
  try {
    await webPushSend(entry.subscription, JSON.stringify(payload), {
      TTL: ttlSeconds,
    });
  } catch (err) {
    const status = (err as { statusCode?: number }).statusCode;
    // 404 / 410: the browser dropped the subscription. Forget it.
    if (status === 404 || status === 410) {
      entry.subscription = null;
      if (!entry.fcmToken) entries.delete(playerId);
    } else {
      console.warn("[push] send failed", status ?? err);
    }
  }
}

/**
 * Send a pre-built FCM HTTP v1 message body. Used by turn pings and social
 * DM / room-invite pushes (#110). Returns false on no-op / failure.
 */
export async function sendFcmDataMessage(
  ownerKey: string,
  token: string,
  payload: object,
  onUnregistered?: () => void,
): Promise<boolean> {
  if (!fcmAccount) return false;
  const access = await getFcmAccessToken();
  if (!access) return false;

  const url = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(fcmAccount.project_id)}/messages:send`;
  try {
    const res = await fcmFetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${access}`,
        "Content-Type": "application/json; charset=UTF-8",
      },
      body: JSON.stringify(payload),
    });
    if (res.ok) return true;
    const text = await res.text().catch(() => "");
    if (fcmErrorMeansUnregistered(res.status, text)) {
      onUnregistered?.();
      return false;
    }
    console.warn("[push] FCM send failed", ownerKey, res.status, text.slice(0, 200));
    return false;
  } catch (err) {
    console.warn("[push] FCM send error", ownerKey, err);
    return false;
  }
}

async function sendFcm(playerId: string, entry: PushEntry, roomCode: string): Promise<void> {
  if (!entry.fcmToken) return;
  const payload = buildFcmTurnMessage(entry.fcmToken, roomCode);
  await sendFcmDataMessage(playerId, entry.fcmToken, payload, () => {
    entry.fcmToken = null;
    if (!entry.subscription) entries.delete(playerId);
  });
}

async function sendFcmRoomJoin(
  playerId: string,
  entry: PushEntry,
  roomCode: string,
  joinerName: string,
): Promise<void> {
  if (!entry.fcmToken) return;
  const payload = buildFcmRoomJoinMessage(entry.fcmToken, roomCode, joinerName);
  await sendFcmDataMessage(playerId, entry.fcmToken, payload, () => {
    entry.fcmToken = null;
    if (!entry.subscription) entries.delete(playerId);
  });
}

function pruneJoinPushDedup(now = Date.now()): void {
  for (const [key, expiresAt] of joinPushDedup) {
    if (expiresAt <= now) joinPushDedup.delete(key);
  }
}

function joinPushDedupKey(roomCode: string, recipientId: string, joinerId: string): string {
  return `${roomCode}:${recipientId}:${joinerId}`;
}

/**
 * Ping every other human already in the room who is disconnected (no active
 * socket) and has a Web Push / FCM registration. Used for code join and
 * matchmaking. Never notifies the joiner or anyone with `connected === true`.
 * Errors are swallowed so join flow is never blocked.
 */
export function notifyRoomJoinPlayers(room: Room, joinerId: string): void {
  try {
    const joiner = room.players.find((p) => p.id === joinerId);
    if (!joiner || joiner.isBot) return;
    const joinerName = sanitizePushDisplayName(joiner.name);
    if (!joinerName) return;

    // Drop stale room-scoped subscriptions for players who already left.
    for (const [playerId, entry] of entries) {
      if (entry.roomCode === room.code && !room.players.some((p) => p.id === playerId)) {
        entries.delete(playerId);
      }
    }

    const now = Date.now();
    pruneJoinPushDedup(now);

    for (const player of room.players) {
      if (player.id === joinerId || player.isBot || player.connected) continue;

      const entry = entries.get(player.id);
      if (!entry || entry.roomCode !== room.code) continue;
      if (!entry.subscription && !entry.fcmToken) {
        entries.delete(player.id);
        continue;
      }

      const key = joinPushDedupKey(room.code, player.id, joinerId);
      const until = joinPushDedup.get(key);
      if (until !== undefined && until > now) continue;
      joinPushDedup.set(key, now + JOIN_PUSH_DEDUP_MS);

      if (entry.subscription) {
        void sendWeb(
          player.id,
          entry,
          buildRoomJoinWebPayload(room.code, joinerName, "en"),
          JOIN_PUSH_TTL_SECONDS,
        );
      }
      if (entry.fcmToken) {
        void sendFcmRoomJoin(player.id, entry, room.code, joinerName);
      }
    }
  } catch (err) {
    console.warn("[push] room join notify failed", err);
  }
}

/** Test seam: inspect join-push dedup map size / presence. */
export function joinPushDedupHasForTests(
  roomCode: string,
  recipientId: string,
  joinerId: string,
): boolean {
  const until = joinPushDedup.get(joinPushDedupKey(roomCode, recipientId, joinerId));
  return until !== undefined && until > Date.now();
}

/**
 * Ping the current turn player if they are a disconnected human (the game is
 * paused waiting on them). Runs after every state broadcast, so it also covers
 * turns that advance on timers or bots.
 */
export function notifyTurnPlayers(room: Room): void {
  for (const [playerId, entry] of entries) {
    if (entry.roomCode === room.code && !room.players.some((p) => p.id === playerId)) {
      entries.delete(playerId);
    }
  }

  if (room.phase !== "playing" || !room.turnPlayerId) return;
  const current = room.players.find((p) => p.id === room.turnPlayerId);
  if (!current || current.isBot || current.connected) return;

  const entry = entries.get(current.id);
  if (!entry || entry.roomCode !== room.code) return;
  if (!entry.subscription && !entry.fcmToken) {
    entries.delete(current.id);
    return;
  }

  const key = `${room.roundId}:${room.turnPlayerId}:${room.turnSerial}`;
  if (entry.lastNotifiedKey === key) return;
  entry.lastNotifiedKey = key;

  if (entry.subscription) {
    void sendWeb(current.id, entry, {
      title: "Nine Lock",
      body: `It's your turn in room ${room.code}`,
      tag: `turn-${room.code}`,
      url: "/",
    });
  }
  if (entry.fcmToken) {
    void sendFcm(current.id, entry, room.code);
  }
}
