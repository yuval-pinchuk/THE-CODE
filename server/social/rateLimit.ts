type Bucket = { timestamps: number[] };

const searchBuckets = new Map<string, Bucket>();
const requestBuckets = new Map<string, Bucket>();
const reportBuckets = new Map<string, Bucket>();

const SEARCH_WINDOW_MS = 60_000;
const SEARCH_LIMIT = 30;
const REQUEST_WINDOW_MS = 60 * 60_000;
const REQUEST_LIMIT = 20;
const REPORT_WINDOW_MS = 24 * 60 * 60_000;
const REPORT_LIMIT = 10;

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

export function allowHandleSearch(userId: string, now = Date.now()): boolean {
  return take(searchBuckets, userId, SEARCH_WINDOW_MS, SEARCH_LIMIT, now);
}

export function allowFriendRequest(userId: string, now = Date.now()): boolean {
  return take(requestBuckets, userId, REQUEST_WINDOW_MS, REQUEST_LIMIT, now);
}

export function allowAbuseReport(userId: string, now = Date.now()): boolean {
  return take(reportBuckets, userId, REPORT_WINDOW_MS, REPORT_LIMIT, now);
}

export function resetRateLimitsForTests(): void {
  searchBuckets.clear();
  requestBuckets.clear();
  reportBuckets.clear();
}
