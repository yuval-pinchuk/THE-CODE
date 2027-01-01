import { isLoopbackIp } from "../clientIp.js";

type Bucket = { timestamps: number[] };
type TokenBucket = { tokens: number; updatedAt: number };

const searchBuckets = new Map<string, Bucket>();
const requestBuckets = new Map<string, Bucket>();
const reportBuckets = new Map<string, Bucket>();
const bootstrapBuckets = new Map<string, Bucket>();
const recoverBuckets = new Map<string, Bucket>();
const inviteUserBuckets = new Map<string, Bucket>();
const inviteIpBuckets = new Map<string, Bucket>();
const handleUserBuckets = new Map<string, Bucket>();
const handleIpBuckets = new Map<string, Bucket>();
const inviteRepeatAt = new Map<string, number>();

/** Gift redeem: failed guesses only (not_found), keyed by account+IP. */
const giftFailPairBuckets = new Map<string, Bucket>();
const giftLockUntil = new Map<string, number>();
/** Hard ceiling: all gift redeem requests per IP. */
const giftFloodBuckets = new Map<string, Bucket>();

const socketConnByIp = new Map<string, number>();
const socketEventSocketBuckets = new Map<string, TokenBucket>();
const socketEventIpBuckets = new Map<string, TokenBucket>();
const roomCreateSocketBuckets = new Map<string, TokenBucket>();
const roomCreateIpBuckets = new Map<string, TokenBucket>();
const roomJoinSocketBuckets = new Map<string, TokenBucket>();
const roomJoinIpBuckets = new Map<string, TokenBucket>();
const matchFindSocketBuckets = new Map<string, TokenBucket>();
const matchFindIpBuckets = new Map<string, TokenBucket>();
const roomCodeFailBuckets = new Map<string, Bucket>();
const roomCodeLockUntil = new Map<string, number>();

const SEARCH_WINDOW_MS = 60_000;
const SEARCH_LIMIT = 30;
const REQUEST_WINDOW_MS = 60 * 60_000;
const REQUEST_LIMIT = 20;
const REPORT_WINDOW_MS = 24 * 60 * 60_000;
const REPORT_LIMIT = 10;

/** Guest bootstrap — generous enough for tests and normal use. */
const BOOTSTRAP_WINDOW_MS = 60_000;
const BOOTSTRAP_LIMIT = 30;
/** Recovery codes — strict to slow brute-force. */
const RECOVER_WINDOW_MS = 15 * 60_000;
const RECOVER_LIMIT = 5;

const GIFT_FAIL_WINDOW_MS = 10 * 60_000;
const GIFT_FAIL_LIMIT = 5;
const GIFT_LOCKOUT_MS = 30 * 60_000;
const GIFT_FLOOD_WINDOW_MS = 60_000;
const GIFT_FLOOD_LIMIT = 20;

export const INVITE_WINDOW_MS = 10 * 60_000;
export const INVITE_USER_LIMIT = 30;
export const INVITE_IP_LIMIT = 100;
export const INVITE_DECLINE_COOLDOWN_MS = 10 * 60_000;
export const INVITE_REPEAT_DEDUPE_MS = 2_000;

export const HANDLE_WINDOW_MS = 10 * 60_000;
export const HANDLE_USER_LIMIT = 5;
export const HANDLE_IP_LIMIT = 20;

export const SOCKET_CONN_PER_IP = 50;
export const ROOM_CREATE_WINDOW_MS = 60_000;
export const ROOM_CREATE_LIMIT = 5;
export const ROOM_CREATE_IP_LIMIT = 50;
export const ROOM_JOIN_WINDOW_MS = 60_000;
export const ROOM_JOIN_LIMIT = 10;
export const ROOM_JOIN_IP_LIMIT = 100;
export const MATCH_FIND_WINDOW_MS = 60_000;
export const MATCH_FIND_LIMIT = 10;
export const MATCH_FIND_IP_LIMIT = 100;
/** General socket events: generous enough for play, ping, and reconnect. */
export const SOCKET_EVENT_WINDOW_MS = 10_000;
export const SOCKET_EVENT_SOCKET_LIMIT = 60;
export const SOCKET_EVENT_IP_LIMIT = 1000;

export const ROOM_CODE_FAIL_WINDOW_MS = 10 * 60_000;
export const ROOM_CODE_FAIL_LIMIT = 5;
export const ROOM_CODE_LOCKOUT_MS = 10 * 60_000;

function prune(bucket: Bucket, windowMs: number, now: number): void {
  bucket.timestamps = bucket.timestamps.filter((t) => now - t < windowMs);
}

function take(
  map: Map<string, Bucket>,
  key: string,
  windowMs: number,
  limit: number,
  now: number,
): boolean {
  let bucket = map.get(key);
  if (!bucket) {
    bucket = { timestamps: [] };
    map.set(key, bucket);
  }
  prune(bucket, windowMs, now);
  if (bucket.timestamps.length >= limit) return false;
  bucket.timestamps.push(now);
  return true;
}

function retryAfterSeconds(
  map: Map<string, Bucket>,
  key: string,
  windowMs: number,
  now: number,
): number {
  const bucket = map.get(key);
  if (!bucket || bucket.timestamps.length === 0) return Math.ceil(windowMs / 1000);
  const oldest = Math.min(...bucket.timestamps);
  return Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
}

function refill(bucket: TokenBucket, capacity: number, windowMs: number, now: number): void {
  const elapsed = Math.max(0, now - bucket.updatedAt);
  bucket.tokens = Math.min(capacity, bucket.tokens + (elapsed * capacity) / windowMs);
  bucket.updatedAt = now;
}

function takeToken(
  map: Map<string, TokenBucket>,
  key: string,
  capacity: number,
  windowMs: number,
  now: number,
): boolean {
  let bucket = map.get(key);
  if (!bucket) {
    bucket = { tokens: capacity, updatedAt: now };
    map.set(key, bucket);
  }
  refill(bucket, capacity, windowMs, now);
  if (bucket.tokens < 1) return false;
  bucket.tokens -= 1;
  return true;
}

function tokenRetryAfter(
  map: Map<string, TokenBucket>,
  key: string,
  capacity: number,
  windowMs: number,
  now: number,
): number {
  const bucket = map.get(key);
  if (!bucket) return 1;
  refill(bucket, capacity, windowMs, now);
  if (bucket.tokens >= 1) return 1;
  const needed = 1 - bucket.tokens;
  return Math.max(1, Math.ceil((needed * windowMs) / capacity / 1000));
}

function pruneTimestampMap(map: Map<string, Bucket>, windowMs: number, now: number): void {
  for (const [key, bucket] of map) {
    prune(bucket, windowMs, now);
    if (bucket.timestamps.length === 0) map.delete(key);
  }
}

function pruneTokenMap(
  map: Map<string, TokenBucket>,
  capacity: number,
  windowMs: number,
  now: number,
): void {
  for (const [key, bucket] of map) {
    refill(bucket, capacity, windowMs, now);
    if (bucket.tokens >= capacity && now - bucket.updatedAt > windowMs) {
      map.delete(key);
    }
  }
}

function pruneLockMap(map: Map<string, number>, now: number): void {
  for (const [key, until] of map) {
    if (until <= now) map.delete(key);
  }
}

/** Drop expired in-memory buckets so a long-lived process cannot leak keys. */
export function pruneRateLimitBuckets(now = Date.now()): void {
  pruneTimestampMap(searchBuckets, SEARCH_WINDOW_MS, now);
  pruneTimestampMap(requestBuckets, REQUEST_WINDOW_MS, now);
  pruneTimestampMap(reportBuckets, REPORT_WINDOW_MS, now);
  pruneTimestampMap(bootstrapBuckets, BOOTSTRAP_WINDOW_MS, now);
  pruneTimestampMap(recoverBuckets, RECOVER_WINDOW_MS, now);
  pruneTimestampMap(inviteUserBuckets, INVITE_WINDOW_MS, now);
  pruneTimestampMap(inviteIpBuckets, INVITE_WINDOW_MS, now);
  pruneTimestampMap(handleUserBuckets, HANDLE_WINDOW_MS, now);
  pruneTimestampMap(handleIpBuckets, HANDLE_WINDOW_MS, now);
  pruneTimestampMap(giftFailPairBuckets, GIFT_FAIL_WINDOW_MS, now);
  pruneTimestampMap(giftFloodBuckets, GIFT_FLOOD_WINDOW_MS, now);
  pruneTimestampMap(roomCodeFailBuckets, ROOM_CODE_FAIL_WINDOW_MS, now);
  pruneLockMap(giftLockUntil, now);
  pruneLockMap(roomCodeLockUntil, now);
  pruneTokenMap(socketEventSocketBuckets, SOCKET_EVENT_SOCKET_LIMIT, SOCKET_EVENT_WINDOW_MS, now);
  pruneTokenMap(socketEventIpBuckets, SOCKET_EVENT_IP_LIMIT, SOCKET_EVENT_WINDOW_MS, now);
  pruneTokenMap(roomCreateSocketBuckets, ROOM_CREATE_LIMIT, ROOM_CREATE_WINDOW_MS, now);
  pruneTokenMap(roomCreateIpBuckets, ROOM_CREATE_IP_LIMIT, ROOM_CREATE_WINDOW_MS, now);
  pruneTokenMap(roomJoinSocketBuckets, ROOM_JOIN_LIMIT, ROOM_JOIN_WINDOW_MS, now);
  pruneTokenMap(roomJoinIpBuckets, ROOM_JOIN_IP_LIMIT, ROOM_JOIN_WINDOW_MS, now);
  pruneTokenMap(matchFindSocketBuckets, MATCH_FIND_LIMIT, MATCH_FIND_WINDOW_MS, now);
  pruneTokenMap(matchFindIpBuckets, MATCH_FIND_IP_LIMIT, MATCH_FIND_WINDOW_MS, now);
  for (const [key, at] of inviteRepeatAt) {
    if (now - at > INVITE_REPEAT_DEDUPE_MS) inviteRepeatAt.delete(key);
  }
  for (const [ip, n] of socketConnByIp) {
    if (n <= 0) socketConnByIp.delete(ip);
  }
}

export function allowHandleSearch(userId: string, now = Date.now()): boolean {
  return take(searchBuckets, userId, SEARCH_WINDOW_MS, SEARCH_LIMIT, now);
}

export function allowFriendRequest(userId: string, now = Date.now()): boolean {
  return take(requestBuckets, userId, REQUEST_WINDOW_MS, REQUEST_LIMIT, now);
}

export function allowAbuseReport(userId: string, now = Date.now()): boolean {
  return take(reportBuckets, userId, REPORT_WINDOW_MS, REPORT_LIMIT, now);
}

export type IpRateLimitResult = { ok: true } | { ok: false; retryAfterSec: number };

export function allowAccountBootstrap(ip: string, now = Date.now()): IpRateLimitResult {
  const key = ip || "unknown";
  if (take(bootstrapBuckets, key, BOOTSTRAP_WINDOW_MS, BOOTSTRAP_LIMIT, now)) {
    return { ok: true };
  }
  return { ok: false, retryAfterSec: retryAfterSeconds(bootstrapBuckets, key, BOOTSTRAP_WINDOW_MS, now) };
}

export function allowAccountRecover(ip: string, now = Date.now()): IpRateLimitResult {
  const key = ip || "unknown";
  if (take(recoverBuckets, key, RECOVER_WINDOW_MS, RECOVER_LIMIT, now)) {
    return { ok: true };
  }
  return { ok: false, retryAfterSec: retryAfterSeconds(recoverBuckets, key, RECOVER_WINDOW_MS, now) };
}

export function allowInviteCreate(
  userId: string,
  ip: string,
  now = Date.now(),
): IpRateLimitResult {
  const userKey = userId || "unknown";
  const ipKey = ip || "unknown";
  if (!take(inviteUserBuckets, userKey, INVITE_WINDOW_MS, INVITE_USER_LIMIT, now)) {
    return {
      ok: false,
      retryAfterSec: retryAfterSeconds(inviteUserBuckets, userKey, INVITE_WINDOW_MS, now),
    };
  }
  if (!take(inviteIpBuckets, ipKey, INVITE_WINDOW_MS, INVITE_IP_LIMIT, now)) {
    return {
      ok: false,
      retryAfterSec: retryAfterSeconds(inviteIpBuckets, ipKey, INVITE_WINDOW_MS, now),
    };
  }
  return { ok: true };
}

export function allowHandleChange(
  userId: string,
  ip: string,
  now = Date.now(),
): IpRateLimitResult {
  const userKey = userId || "unknown";
  const ipKey = ip || "unknown";
  if (!take(handleUserBuckets, userKey, HANDLE_WINDOW_MS, HANDLE_USER_LIMIT, now)) {
    return {
      ok: false,
      retryAfterSec: retryAfterSeconds(handleUserBuckets, userKey, HANDLE_WINDOW_MS, now),
    };
  }
  if (!take(handleIpBuckets, ipKey, HANDLE_WINDOW_MS, HANDLE_IP_LIMIT, now)) {
    return {
      ok: false,
      retryAfterSec: retryAfterSeconds(handleIpBuckets, ipKey, HANDLE_WINDOW_MS, now),
    };
  }
  return { ok: true };
}

function inviteRepeatKey(senderId: string, recipientId: string): string {
  return `${senderId}|${recipientId}`;
}

/** True when the same sender already invited this recipient within the dedupe window. */
export function isInviteRepeat(
  senderId: string,
  recipientId: string,
  now = Date.now(),
): boolean {
  const at = inviteRepeatAt.get(inviteRepeatKey(senderId, recipientId));
  return at != null && now - at < INVITE_REPEAT_DEDUPE_MS;
}

export function noteInviteSent(
  senderId: string,
  recipientId: string,
  now = Date.now(),
): void {
  inviteRepeatAt.set(inviteRepeatKey(senderId, recipientId), now);
}

function giftPairKey(userId: string, ip: string): string {
  return `${userId || "unknown"}|${ip || "unknown"}`;
}

function lockRetryAfter(key: string, now: number): number {
  const until = giftLockUntil.get(key) ?? 0;
  return Math.max(1, Math.ceil((until - now) / 1000));
}

/** 20 requests/min per IP (success or fail) — flood ceiling. */
export function allowGiftRequest(ip: string, now = Date.now()): IpRateLimitResult {
  const key = ip || "unknown";
  if (take(giftFloodBuckets, key, GIFT_FLOOD_WINDOW_MS, GIFT_FLOOD_LIMIT, now)) {
    return { ok: true };
  }
  return {
    ok: false,
    retryAfterSec: retryAfterSeconds(giftFloodBuckets, key, GIFT_FLOOD_WINDOW_MS, now),
  };
}

/** Check lockout without recording a failure. Keyed by account+IP. */
export function checkGiftLockout(
  userId: string,
  ip: string,
  now = Date.now(),
): IpRateLimitResult {
  const key = giftPairKey(userId, ip);
  const until = giftLockUntil.get(key) ?? 0;
  if (until > now) {
    return { ok: false, retryAfterSec: lockRetryAfter(key, now) };
  }
  return { ok: true };
}

/**
 * Record a failed guess (not_found). After 5 failures in 10 minutes for the
 * same account+IP pair, lock that pair for 30 minutes. Other accounts on the
 * same NAT/IP are not locked.
 */
export function recordGiftFailure(
  userId: string,
  ip: string,
  now = Date.now(),
): IpRateLimitResult {
  const key = giftPairKey(userId, ip);
  const took = take(giftFailPairBuckets, key, GIFT_FAIL_WINDOW_MS, GIFT_FAIL_LIMIT, now);
  if (!took) {
    giftLockUntil.set(key, now + GIFT_LOCKOUT_MS);
    return { ok: false, retryAfterSec: Math.ceil(GIFT_LOCKOUT_MS / 1000) };
  }
  return { ok: true };
}

/**
 * Local smoke and CI talk to 127.0.0.1 and open many sockets / joins in one
 * process (qa-release, match-smoke). Production Fly clients are keyed by
 * Fly-Client-IP, so loopback exemption does not apply there.
 */
export function socketLimitsApply(ip: string): boolean {
  return !isLoopbackIp(ip || "");
}

export function tryAcquireSocketConnection(ip: string): boolean {
  const key = ip || "unknown";
  if (!socketLimitsApply(key)) return true;
  const n = socketConnByIp.get(key) ?? 0;
  if (n >= SOCKET_CONN_PER_IP) return false;
  socketConnByIp.set(key, n + 1);
  return true;
}

export function releaseSocketConnection(ip: string): void {
  const key = ip || "unknown";
  if (!socketLimitsApply(key)) return;
  const n = socketConnByIp.get(key) ?? 0;
  if (n <= 1) socketConnByIp.delete(key);
  else socketConnByIp.set(key, n - 1);
}

export function socketConnectionCount(ip: string): number {
  return socketConnByIp.get(ip || "unknown") ?? 0;
}

function allowSocketAndIpTokens(
  socketMap: Map<string, TokenBucket>,
  ipMap: Map<string, TokenBucket>,
  socketId: string,
  ip: string,
  socketLimit: number,
  ipLimit: number,
  windowMs: number,
  now: number,
): IpRateLimitResult {
  if (!socketLimitsApply(ip)) return { ok: true };
  if (!takeToken(socketMap, socketId || "unknown", socketLimit, windowMs, now)) {
    return {
      ok: false,
      retryAfterSec: tokenRetryAfter(socketMap, socketId || "unknown", socketLimit, windowMs, now),
    };
  }
  if (!takeToken(ipMap, ip || "unknown", ipLimit, windowMs, now)) {
    return {
      ok: false,
      retryAfterSec: tokenRetryAfter(ipMap, ip || "unknown", ipLimit, windowMs, now),
    };
  }
  return { ok: true };
}

export function allowSocketEvent(
  socketId: string,
  ip: string,
  now = Date.now(),
): IpRateLimitResult {
  return allowSocketAndIpTokens(
    socketEventSocketBuckets,
    socketEventIpBuckets,
    socketId,
    ip,
    SOCKET_EVENT_SOCKET_LIMIT,
    SOCKET_EVENT_IP_LIMIT,
    SOCKET_EVENT_WINDOW_MS,
    now,
  );
}

export function allowRoomCreate(
  socketId: string,
  ip: string,
  now = Date.now(),
): IpRateLimitResult {
  return allowSocketAndIpTokens(
    roomCreateSocketBuckets,
    roomCreateIpBuckets,
    socketId,
    ip,
    ROOM_CREATE_LIMIT,
    ROOM_CREATE_IP_LIMIT,
    ROOM_CREATE_WINDOW_MS,
    now,
  );
}

export function allowRoomJoinByCode(
  socketId: string,
  ip: string,
  now = Date.now(),
): IpRateLimitResult {
  return allowSocketAndIpTokens(
    roomJoinSocketBuckets,
    roomJoinIpBuckets,
    socketId,
    ip,
    ROOM_JOIN_LIMIT,
    ROOM_JOIN_IP_LIMIT,
    ROOM_JOIN_WINDOW_MS,
    now,
  );
}

export function allowMatchFind(
  socketId: string,
  ip: string,
  now = Date.now(),
): IpRateLimitResult {
  return allowSocketAndIpTokens(
    matchFindSocketBuckets,
    matchFindIpBuckets,
    socketId,
    ip,
    MATCH_FIND_LIMIT,
    MATCH_FIND_IP_LIMIT,
    MATCH_FIND_WINDOW_MS,
    now,
  );
}

function roomCodeLockKey(ip: string, userId: string | undefined): string {
  return `${ip || "unknown"}|${userId || "anon"}`;
}

export function checkRoomCodeLockout(
  ip: string,
  userId: string | undefined,
  now = Date.now(),
): IpRateLimitResult {
  if (!socketLimitsApply(ip)) return { ok: true };
  const key = roomCodeLockKey(ip, userId);
  const until = roomCodeLockUntil.get(key) ?? 0;
  if (until > now) {
    return { ok: false, retryAfterSec: Math.max(1, Math.ceil((until - now) / 1000)) };
  }
  return { ok: true };
}

/** Record a join-by-code miss (room not found). 5 misses / 10 min → 10 min lock. */
export function recordRoomCodeFailure(
  ip: string,
  userId: string | undefined,
  now = Date.now(),
): IpRateLimitResult {
  if (!socketLimitsApply(ip)) return { ok: true };
  const key = roomCodeLockKey(ip, userId);
  take(roomCodeFailBuckets, key, ROOM_CODE_FAIL_WINDOW_MS, ROOM_CODE_FAIL_LIMIT + 1, now);
  const bucket = roomCodeFailBuckets.get(key);
  if (bucket && bucket.timestamps.length >= ROOM_CODE_FAIL_LIMIT) {
    roomCodeLockUntil.set(key, now + ROOM_CODE_LOCKOUT_MS);
    return { ok: false, retryAfterSec: Math.ceil(ROOM_CODE_LOCKOUT_MS / 1000) };
  }
  return { ok: true };
}

export function resetRateLimitsForTests(): void {
  searchBuckets.clear();
  requestBuckets.clear();
  reportBuckets.clear();
  bootstrapBuckets.clear();
  recoverBuckets.clear();
  inviteUserBuckets.clear();
  inviteIpBuckets.clear();
  handleUserBuckets.clear();
  handleIpBuckets.clear();
  inviteRepeatAt.clear();
  giftFailPairBuckets.clear();
  giftLockUntil.clear();
  giftFloodBuckets.clear();
  socketConnByIp.clear();
  socketEventSocketBuckets.clear();
  socketEventIpBuckets.clear();
  roomCreateSocketBuckets.clear();
  roomCreateIpBuckets.clear();
  roomJoinSocketBuckets.clear();
  roomJoinIpBuckets.clear();
  matchFindSocketBuckets.clear();
  matchFindIpBuckets.clear();
  roomCodeFailBuckets.clear();
  roomCodeLockUntil.clear();
}
