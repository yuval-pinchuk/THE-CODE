import { randomBytes, randomUUID } from "node:crypto";
import type { SocialDb } from "../db/index.js";

/** 32 symbols: A–Z without I/O, digits 2–9. */
export const GIFT_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const GIFT_CODE_MIN_LEN = 8;
export const GIFT_CODE_MAX_LEN = 12;
export const GIFT_CODE_DEFAULT_LEN = 10;
export const GIFT_COINS_MAX = 5000;
/** Request validation allows 6–12 so short typos still hit rate-limit as not_found. */
export const GIFT_REQUEST_MIN_LEN = 6;

const BIDI_MARKS = /[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;
const DASHES = /[-–—]/g;
const STORED_RE = new RegExp(`^[${GIFT_ALPHABET}]{${GIFT_CODE_MIN_LEN},${GIFT_CODE_MAX_LEN}}$`);
const REQUEST_RE = new RegExp(`^[${GIFT_ALPHABET}]{${GIFT_REQUEST_MIN_LEN},${GIFT_CODE_MAX_LEN}}$`);

export type GiftKind = "single" | "multi";

export type GiftCodeRow = {
  code: string;
  coins: number;
  kind: GiftKind;
  max_redemptions: number;
  redeemed_count: number;
  expires_at: number | null;
  note: string | null;
  created_at: number;
  disabled: number;
};

export type RedeemOk = {
  ok: true;
  status: "ok" | "already_credited_to_you";
  redemption_id: string;
  coins: number;
};

export type RedeemErr = {
  ok: false;
  code: "not_found" | "fully_used" | "expired";
};

export type RedeemResult = RedeemOk | RedeemErr;

/** Trim, uppercase, strip spaces/dashes/bidi marks — client and server identical. */
export function normalizeGiftCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(BIDI_MARKS, "")
    .replace(DASHES, "")
    .replace(/\s+/g, "");
}

export function isValidStoredGiftCode(code: string): boolean {
  return STORED_RE.test(code);
}

export function isValidRequestGiftCode(code: string): boolean {
  return REQUEST_RE.test(code);
}

export function formatGiftCodeGrouped(code: string): string {
  const parts: string[] = [];
  for (let i = 0; i < code.length; i += 4) {
    parts.push(code.slice(i, i + 4));
  }
  return parts.join("-");
}

export function generateGiftCode(length = GIFT_CODE_DEFAULT_LEN): string {
  const len = Math.max(GIFT_CODE_MIN_LEN, Math.min(GIFT_CODE_MAX_LEN, Math.floor(length)));
  const bytes = randomBytes(len);
  let out = "";
  for (let i = 0; i < len; i += 1) {
    out += GIFT_ALPHABET[bytes[i]! % GIFT_ALPHABET.length];
  }
  return out;
}

/**
 * End of calendar day 23:59:59.999 in Asia/Jerusalem for a YYYY-MM-DD date.
 */
export function jerusalemEndOfDayMs(dateYmd: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateYmd)) {
    throw new Error(`invalid expiry date: ${dateYmd}`);
  }
  const [y, m, d] = dateYmd.split("-").map(Number) as [number, number, number];
  // Noon UTC on that calendar day is always still that day in Jerusalem (±2/3h).
  let probe = Date.UTC(y, m - 1, d, 12, 0, 0);
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jerusalem",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  for (let i = 0; i < 48; i += 1) {
    const parts = fmt.formatToParts(new Date(probe));
    const ymd = `${parts.find((p) => p.type === "year")?.value}-${parts.find((p) => p.type === "month")?.value}-${parts.find((p) => p.type === "day")?.value}`;
    if (ymd > dateYmd) return probe - 1;
    probe += 60 * 60 * 1000;
  }
  throw new Error(`could not resolve Jerusalem end-of-day for ${dateYmd}`);
}

export type CreateGiftInput = {
  coins: number;
  maxRedemptions?: number;
  expiresAt?: number | null;
  note?: string | null;
  code?: string;
  now?: number;
};

export type CreateGiftResult =
  | { ok: true; row: GiftCodeRow }
  | { ok: false; error: string };

export function createGiftCode(db: SocialDb, input: CreateGiftInput): CreateGiftResult {
  const coins = Math.floor(input.coins);
  if (!Number.isFinite(coins) || coins < 1 || coins > GIFT_COINS_MAX) {
    return { ok: false, error: `coins must be between 1 and ${GIFT_COINS_MAX}` };
  }
  const maxRaw = input.maxRedemptions == null ? 1 : Math.floor(input.maxRedemptions);
  if (!Number.isFinite(maxRaw) || maxRaw < 1) {
    return { ok: false, error: "max redemptions must be >= 1" };
  }
  const kind: GiftKind = maxRaw === 1 ? "single" : "multi";
  const note =
    input.note == null || input.note === ""
      ? null
      : String(input.note).slice(0, 200);
  const expiresAt =
    input.expiresAt === undefined || input.expiresAt === null
      ? null
      : Math.floor(input.expiresAt);
  const now = input.now ?? Date.now();

  let code: string;
  if (input.code) {
    code = normalizeGiftCode(input.code);
    if (!isValidStoredGiftCode(code)) {
      return {
        ok: false,
        error: `code must match ^[${GIFT_ALPHABET}]{${GIFT_CODE_MIN_LEN},${GIFT_CODE_MAX_LEN}}$`,
      };
    }
  } else {
    code = generateGiftCode();
    for (let i = 0; i < 8; i += 1) {
      const existing = db.prepare("SELECT 1 AS ok FROM gift_codes WHERE code = ?").get(code);
      if (!existing) break;
      code = generateGiftCode();
    }
  }

  try {
    db.prepare(
      `INSERT INTO gift_codes (
         code, coins, kind, max_redemptions, redeemed_count, expires_at, note, created_at, disabled
       ) VALUES (?, ?, ?, ?, 0, ?, ?, ?, 0)`,
    ).run(code, coins, kind, maxRaw, expiresAt, note, now);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/UNIQUE|PRIMARY/i.test(msg)) {
      return { ok: false, error: "code already exists" };
    }
    if (/CHECK/i.test(msg)) {
      return { ok: false, error: `database rejected code: ${msg}` };
    }
    throw err;
  }

  const row = db.prepare("SELECT * FROM gift_codes WHERE code = ?").get(code) as GiftCodeRow;
  return { ok: true, row };
}

export function listGiftCodes(db: SocialDb, limit = 50): GiftCodeRow[] {
  const capped = Math.max(1, Math.min(500, Math.floor(limit)));
  return db
    .prepare(
      `SELECT * FROM gift_codes
       ORDER BY created_at DESC
       LIMIT ?`,
    )
    .all(capped) as GiftCodeRow[];
}

export function disableGiftCode(
  db: SocialDb,
  rawCode: string,
): { ok: true; row: GiftCodeRow } | { ok: false; error: string } {
  const code = normalizeGiftCode(rawCode);
  if (!code) return { ok: false, error: "missing code" };
  const result = db
    .prepare("UPDATE gift_codes SET disabled = 1 WHERE code = ?")
    .run(code);
  if (result.changes === 0) return { ok: false, error: "code not found" };
  const row = db.prepare("SELECT * FROM gift_codes WHERE code = ?").get(code) as GiftCodeRow;
  return { ok: true, row };
}

/**
 * Redeem in one BEGIN IMMEDIATE transaction.
 * Order: lookup → own previous redemption → expired → cap → insert.
 */
export function redeemGiftCode(
  db: SocialDb,
  userId: string,
  rawCode: unknown,
  now = Date.now(),
): RedeemResult {
  if (typeof rawCode !== "string" || rawCode.length > 64) {
    return { ok: false, code: "not_found" };
  }
  const code = normalizeGiftCode(rawCode);
  if (!isValidRequestGiftCode(code)) {
    return { ok: false, code: "not_found" };
  }

  const redeem = db.transaction((): RedeemResult => {
    const gift = db
      .prepare("SELECT * FROM gift_codes WHERE code = ?")
      .get(code) as GiftCodeRow | undefined;
    if (!gift || gift.disabled) {
      return { ok: false, code: "not_found" };
    }

    const previous = db
      .prepare(
        "SELECT id, coins FROM gift_code_redemptions WHERE code = ? AND user_id = ?",
      )
      .get(code, userId) as { id: string; coins: number } | undefined;
    if (previous) {
      return {
        ok: true,
        status: "already_credited_to_you",
        redemption_id: previous.id,
        coins: previous.coins,
      };
    }

    if (gift.expires_at != null && now >= gift.expires_at) {
      return { ok: false, code: "expired" };
    }

    const updated = db
      .prepare(
        `UPDATE gift_codes
         SET redeemed_count = redeemed_count + 1
         WHERE code = ? AND redeemed_count < max_redemptions AND disabled = 0`,
      )
      .run(code);
    if (updated.changes === 0) {
      return { ok: false, code: "fully_used" };
    }

    const redemptionId = randomUUID();
    db.prepare(
      `INSERT INTO gift_code_redemptions (id, code, user_id, coins, redeemed_at)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(redemptionId, code, userId, gift.coins, now);

    return {
      ok: true,
      status: "ok",
      redemption_id: redemptionId,
      coins: gift.coins,
    };
  });

  // BEGIN IMMEDIATE so parallel single-code redeems cannot both pass the cap check.
  return redeem.immediate();
}
