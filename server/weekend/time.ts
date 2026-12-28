import {
  generateCodeFromLabel,
  hmacDigest,
  utcDateString,
  utcDayStartMs,
} from "../daily/code.js";
import type { Grid } from "../../shared/types.js";
import {
  WEEKEND_TWISTS,
  type WeekendTwist,
} from "../../shared/weekend.js";

export const WEEKEND_TWIST_PREFIX = "nine-lock-weekend-twist-v1:";
export const WEEKEND_CODE_PREFIX = "nine-lock-weekend-code-v1:";

const DAY_MS = 86_400_000;

/** Friday 00:00 UTC → Saturday 23:59:59.999 UTC, or null outside the window. */
export function weekendWindow(ms: number): {
  weekendId: string;
  startsAt: number;
  endsAt: number;
} | null {
  const d = new Date(ms);
  const dow = d.getUTCDay(); // 0=Sun … 5=Fri 6=Sat
  if (dow !== 5 && dow !== 6) return null;
  const dayStart = utcDayStartMs(utcDateString(ms));
  const fridayStart = dow === 5 ? dayStart : dayStart - DAY_MS;
  const endsAt = fridayStart + 2 * DAY_MS - 1;
  return {
    weekendId: isoWeekId(fridayStart),
    startsAt: fridayStart,
    endsAt,
  };
}

/** ISO week id `YYYY-Www` for an instant. */
export function isoWeekId(ms: number): string {
  const d = new Date(ms);
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / DAY_MS + 1) / 7);
  const y = d.getUTCFullYear();
  return `${y}-W${String(weekNo).padStart(2, "0")}`;
}

export function previousWeekendId(weekendId: string): string {
  const m = /^(\d{4})-W(\d{2})$/.exec(weekendId);
  if (!m) throw new Error("invalid weekend id");
  const year = Number(m[1]);
  const week = Number(m[2]);
  // Thursday of that ISO week, then subtract 7 days.
  const jan4 = Date.UTC(year, 0, 4);
  const jan4Dow = new Date(jan4).getUTCDay() || 7;
  const week1Monday = jan4 - (jan4Dow - 1) * DAY_MS;
  const thisThursday = week1Monday + (week - 1) * 7 * DAY_MS + 3 * DAY_MS;
  return isoWeekId(thisThursday - 7 * DAY_MS);
}

const twistCache = new Map<string, WeekendTwist>();

/**
 * Deterministic twist with no consecutive repeats.
 * h = HMAC(secret, 'nine-lock-weekend-twist-v1:' + weekend_id)
 * twist = [A,B,C][h[0]%3]; if equal to previous weekend's final twist,
 * use [A,B,C][(h[0]%3 + 1 + h[1]%2) % 3].
 */
export function weekendTwistFor(secret: string, weekendId: string): WeekendTwist {
  const cacheKey = `${secret}\0${weekendId}`;
  const cached = twistCache.get(cacheKey);
  if (cached) return cached;

  // Walk back a bounded chain, then fold forward applying the no-repeat rule.
  const chain: string[] = [];
  let id = weekendId;
  for (let i = 0; i < 64; i++) {
    chain.push(id);
    id = previousWeekendId(id);
  }
  chain.reverse();

  let prev: WeekendTwist | null = null;
  let result: WeekendTwist = WEEKEND_TWISTS[0]!;
  for (const wid of chain) {
    const digest = hmacDigest(secret, WEEKEND_TWIST_PREFIX + wid);
    let idx = digest[0]! % 3;
    if (prev !== null && WEEKEND_TWISTS[idx] === prev) {
      idx = (digest[0]! % 3 + 1 + (digest[1]! % 2)) % 3;
    }
    result = WEEKEND_TWISTS[idx]!;
    prev = result;
    twistCache.set(`${secret}\0${wid}`, result);
  }
  return twistCache.get(cacheKey)!;
}

export function generateWeekendCode(secret: string, weekendId: string): Grid {
  return generateCodeFromLabel(secret, WEEKEND_CODE_PREFIX + weekendId);
}
