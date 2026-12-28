import { createHmac } from "node:crypto";
import type { Grid } from "../../shared/types.js";
import { DAILY_EPOCH } from "../../shared/daily.js";
import { isValidCode } from "../game.js";

export { DAILY_EPOCH };

export const DAILY_HMAC_LABEL_PREFIX = "nine-lock-daily-v1:";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

export function isDailyDateString(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/** UTC calendar date YYYY-MM-DD for a unix-ms instant. */
export function utcDateString(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function utcDayStartMs(dailyDate: string): number {
  const [y, m, d] = dailyDate.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

export function addUtcDays(dailyDate: string, days: number): string {
  return utcDateString(utcDayStartMs(dailyDate) + days * DAY_MS);
}

/** Days since DAILY_EPOCH (#1) + 1. 2026-12-23 → 42. */
export function challengeNoForDate(dailyDate: string): number {
  const epoch = utcDayStartMs(DAILY_EPOCH);
  const day = utcDayStartMs(dailyDate);
  return Math.round((day - epoch) / DAY_MS) + 1;
}

/**
 * Next UTC midnight strictly after `now`, or the midnight that ends `dailyDate`.
 * `nextUtcMidnightMs("2026-12-23")` → 2026-12-24T00:00:00.000Z.
 */
export function nextUtcMidnightMs(dailyDateOrNow: string | number): number {
  if (typeof dailyDateOrNow === "string") {
    if (!isDailyDateString(dailyDateOrNow)) {
      throw new Error("invalid daily date");
    }
    return utcDayStartMs(dailyDateOrNow) + DAY_MS;
  }
  const today = utcDateString(dailyDateOrNow);
  return utcDayStartMs(today) + DAY_MS;
}

/** Trimmed DAILY_CODE_SECRET, or null when missing/blank. Never invents a default. */
export function getDailyCodeSecret(): string | null {
  const raw = process.env.DAILY_CODE_SECRET;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

class HmacByteStream {
  private buf = Buffer.alloc(0);
  private offset = 0;
  private block = 0;

  constructor(
    private readonly secret: string,
    private readonly label: string,
  ) {}

  nextByte(): number {
    if (this.offset >= this.buf.length) {
      const message =
        this.block === 0 ? this.label : `${this.label}#${this.block}`;
      this.buf = createHmac("sha256", this.secret).update(message, "utf8").digest();
      this.offset = 0;
      this.block += 1;
    }
    const value = this.buf[this.offset]!;
    this.offset += 1;
    return value;
  }

  /** Uniform integer in [0, maxExclusive). Rejection-samples to avoid modulo bias. */
  nextIndex(maxExclusive: number): number {
    if (maxExclusive <= 1) return 0;
    const limit = 256 - (256 % maxExclusive);
    for (;;) {
      const b = this.nextByte();
      if (b < limit) return b % maxExclusive;
    }
  }
}

/**
 * Deterministic 3×3 code from an HMAC label. Same secret + label → same grid.
 * Feeds Fisher–Yates over [1..9] via HMAC-SHA256 byte stream.
 */
export function generateCodeFromLabel(secret: string, label: string): Grid {
  if (!secret) {
    throw new Error("DAILY_CODE_SECRET is required");
  }
  if (!label) {
    throw new Error("HMAC label is required");
  }
  const stream = new HmacByteStream(secret, label);
  const digits = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  for (let i = digits.length - 1; i > 0; i--) {
    const j = stream.nextIndex(i + 1);
    const tmp = digits[i]!;
    digits[i] = digits[j]!;
    digits[j] = tmp;
  }
  const grid: Grid = [
    [digits[0]!, digits[1]!, digits[2]!],
    [digits[3]!, digits[4]!, digits[5]!],
    [digits[6]!, digits[7]!, digits[8]!],
  ];
  if (!isValidCode(grid)) {
    throw new Error("generated code failed isValidCode");
  }
  return grid;
}

/**
 * Deterministic 3×3 code for a UTC day. Same secret + date → same grid for every player.
 * HMAC-SHA256(secret, "nine-lock-daily-v1:" + dailyDate) feeds Fisher–Yates over [1..9].
 */
export function generateDailyCode(secret: string, dailyDate: string): Grid {
  if (!isDailyDateString(dailyDate)) {
    throw new Error("invalid daily date");
  }
  return generateCodeFromLabel(secret, DAILY_HMAC_LABEL_PREFIX + dailyDate);
}

/** First 32-byte HMAC digest for a label (used by weekend twist rotation). */
export function hmacDigest(secret: string, label: string): Buffer {
  return createHmac("sha256", secret).update(label, "utf8").digest();
}
