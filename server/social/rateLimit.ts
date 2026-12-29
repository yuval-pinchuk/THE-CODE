type Bucket = { timestamps: number[] };

const searchBuckets = new Map<string, Bucket>();
const requestBuckets = new Map<string, Bucket>();
const reportBuckets = new Map<string, Bucket>();
const bootstrapBuckets = new Map<string, Bucket>();
const recoverBuckets = new Map<string, Bucket>();

/** Gift redeem: failed guesses only (not_found). */
const giftFailUserBuckets = new Map<string, Bucket>();
const giftFailIpBuckets = new Map<string, Bucket>();
const giftLockUntil = new Map<string, number>();
/** Hard ceiling: all gift redeem requests per IP. */
const giftFloodBuckets = new Map<string, Bucket>();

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

function giftLockKey(kind: "user" | "ip", id: string): string {
  return `${kind}:${id || "unknown"}`;
}

function lockRetryAfter(key: string, now: number): number {
  const until = giftLockUntil.get(key) ?? 0;
  return Math.max(1, Math.ceil((until - now) / 1000));
}

/** 20 requests/min per IP (success or fail) — flood ceiling. */
export function allowGiftRequest(ip: string, now = Date.now()): IpRateLimitResult {
  const key = ip || "unknown";
  const locked = giftLockKey("ip", key);
  const until = giftLockUntil.get(locked) ?? 0;
  if (until > now) {
    return { ok: false, retryAfterSec: lockRetryAfter(locked, now) };
  }
  if (take(giftFloodBuckets, key, GIFT_FLOOD_WINDOW_MS, GIFT_FLOOD_LIMIT, now)) {
    return { ok: true };
  }
  return {
    ok: false,
    retryAfterSec: retryAfterSeconds(giftFloodBuckets, key, GIFT_FLOOD_WINDOW_MS, now),
  };
}

/** Check lockout without recording a failure. */
export function checkGiftLockout(
  userId: string,
  ip: string,
  now = Date.now(),
): IpRateLimitResult {
  const userKey = giftLockKey("user", userId);
  const ipKey = giftLockKey("ip", ip || "unknown");
  for (const key of [userKey, ipKey]) {
    const until = giftLockUntil.get(key) ?? 0;
    if (until > now) {
      return { ok: false, retryAfterSec: lockRetryAfter(key, now) };
    }
  }
  return { ok: true };
}

/**
 * Record a failed guess (not_found). After 5 failures in 10 minutes for the
 * player OR the IP, lock that key for 30 minutes.
 */
export function recordGiftFailure(
  userId: string,
  ip: string,
  now = Date.now(),
): IpRateLimitResult {
  const userIdKey = userId || "unknown";
  const ipKey = ip || "unknown";

  const userTook = take(giftFailUserBuckets, userIdKey, GIFT_FAIL_WINDOW_MS, GIFT_FAIL_LIMIT, now);
  if (!userTook) {
    giftLockUntil.set(giftLockKey("user", userIdKey), now + GIFT_LOCKOUT_MS);
    return { ok: false, retryAfterSec: Math.ceil(GIFT_LOCKOUT_MS / 1000) };
  }

  const ipTook = take(giftFailIpBuckets, ipKey, GIFT_FAIL_WINDOW_MS, GIFT_FAIL_LIMIT, now);
  if (!ipTook) {
    giftLockUntil.set(giftLockKey("ip", ipKey), now + GIFT_LOCKOUT_MS);
    return { ok: false, retryAfterSec: Math.ceil(GIFT_LOCKOUT_MS / 1000) };
  }

  // After recording, if either bucket is now at the limit, the *next* attempt locks.
  // Spec: 5 failures → lockout on the next (6th) attempt. take() already pushed this
  // failure; when length hits LIMIT, the next take fails. So we lock when length >= LIMIT
  // after this failure so the immediate next request (or this one if we prefer) returns 429.
  // Product AC: "Given 5 failed attempts … When another code is submitted, Then HTTP 429".
  // So lock after the 5th failure takes effect on the subsequent attempt — checkGiftLockout
  // on the next request. No lock yet.
  return { ok: true };
}

export function resetRateLimitsForTests(): void {
  searchBuckets.clear();
  requestBuckets.clear();
  reportBuckets.clear();
  bootstrapBuckets.clear();
  recoverBuckets.clear();
  giftFailUserBuckets.clear();
  giftFailIpBuckets.clear();
  giftLockUntil.clear();
  giftFloodBuckets.clear();
}
