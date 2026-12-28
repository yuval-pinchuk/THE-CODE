type Bucket = { timestamps: number[] };

const searchBuckets = new Map<string, Bucket>();
const requestBuckets = new Map<string, Bucket>();
const reportBuckets = new Map<string, Bucket>();
const bootstrapBuckets = new Map<string, Bucket>();
const recoverBuckets = new Map<string, Bucket>();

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

export function resetRateLimitsForTests(): void {
  searchBuckets.clear();
  requestBuckets.clear();
  reportBuckets.clear();
  bootstrapBuckets.clear();
  recoverBuckets.clear();
}
