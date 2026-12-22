import type { SocialDb } from "../db/index.js";

export const HANDLE_RE = /^[a-zA-Z0-9_]{3,16}$/;
export const HANDLE_CHANGE_COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000;
export const OLD_HANDLE_LOCK_MS = 30 * 24 * 60 * 60 * 1000;

export type HandleRejectReason =
  | "invalid"
  | "reserved"
  | "taken"
  | "too_short"
  | "too_long";

export function stripHandleAt(raw: string): string {
  const trimmed = raw.trim();
  return trimmed.startsWith("@") ? trimmed.slice(1) : trimmed;
}

export function validateHandleFormat(raw: string): HandleRejectReason | null {
  const handle = stripHandleAt(raw);
  if (handle.length < 3) return "too_short";
  if (handle.length > 16) return "too_long";
  if (!HANDLE_RE.test(handle)) return "invalid";
  return null;
}

export function cleanExpiredHandleCooldowns(db: SocialDb, now = Date.now()): void {
  db.prepare("DELETE FROM handle_cooldowns WHERE locked_until <= ?").run(now);
}

export function isReservedHandle(db: SocialDb, handleLower: string): boolean {
  const row = db
    .prepare("SELECT 1 AS ok FROM reserved_handles WHERE handle_lower = ?")
    .get(handleLower) as { ok: number } | undefined;
  return Boolean(row);
}

/** True when another user currently holds this handle or an active cooldown. */
export function isHandleTakenByOther(
  db: SocialDb,
  handleLower: string,
  callerId: string | null,
  now = Date.now(),
): boolean {
  cleanExpiredHandleCooldowns(db, now);

  const user = db
    .prepare(
      `SELECT id FROM users
       WHERE handle_lower = ? AND deleted_at IS NULL
       LIMIT 1`,
    )
    .get(handleLower) as { id: string } | undefined;
  if (user && user.id !== callerId) return true;

  const cooldown = db
    .prepare(
      `SELECT previous_user_id FROM handle_cooldowns
       WHERE handle_lower = ? AND locked_until > ?`,
    )
    .get(handleLower, now) as { previous_user_id: string } | undefined;
  if (cooldown && cooldown.previous_user_id !== callerId) return true;

  return false;
}

export function suggestHandles(
  db: SocialDb,
  baseRaw: string,
  callerId: string | null,
  count = 3,
  now = Date.now(),
): string[] {
  const base = stripHandleAt(baseRaw).replace(/[^a-zA-Z0-9_]/g, "").slice(0, 12) || "player";
  const out: string[] = [];
  const candidates: string[] = [];

  for (let i = 1; i <= 40 && candidates.length < 24; i += 1) {
    candidates.push(`${base}${i}`);
  }
  candidates.push(`${base}_lock`, `${base}_9`, `the_${base}`.slice(0, 16));
  if (base.length <= 12) candidates.push(`${base}_nl`);

  for (const candidate of candidates) {
    if (out.length >= count) break;
    if (!HANDLE_RE.test(candidate)) continue;
    const lower = candidate.toLowerCase();
    if (isReservedHandle(db, lower)) continue;
    if (isHandleTakenByOther(db, lower, callerId, now)) continue;
    if (out.some((h) => h.toLowerCase() === lower)) continue;
    out.push(candidate);
  }
  return out;
}

export function checkHandleAvailability(
  db: SocialDb,
  raw: string,
  callerId: string | null,
  now = Date.now(),
): {
  available: boolean;
  reason?: HandleRejectReason;
  suggestions: string[];
  handle?: string;
  handleLower?: string;
} {
  const format = validateHandleFormat(raw);
  if (format) {
    return {
      available: false,
      reason: format,
      suggestions: format === "invalid" || format === "too_short" || format === "too_long"
        ? suggestHandles(db, raw, callerId, 3, now)
        : [],
    };
  }

  const handle = stripHandleAt(raw);
  const handleLower = handle.toLowerCase();

  if (isReservedHandle(db, handleLower)) {
    return {
      available: false,
      reason: "reserved",
      suggestions: suggestHandles(db, handle, callerId, 3, now),
    };
  }

  if (isHandleTakenByOther(db, handleLower, callerId, now)) {
    return {
      available: false,
      reason: "taken",
      suggestions: suggestHandles(db, handle, callerId, 3, now),
    };
  }

  return { available: true, suggestions: [], handle, handleLower };
}

export function daysLeftUntil(targetMs: number, now = Date.now()): number {
  const left = Math.max(0, targetMs - now);
  return Math.max(1, Math.ceil(left / (24 * 60 * 60 * 1000)));
}

export function nextChangeAtForUser(row: {
  handle: string | null;
  handle_changes: number;
  handle_changed_at: number | null;
}): number | null {
  // No handle yet, or first change after claim is free (handle_changed_at NULL).
  if (!row.handle || row.handle_changed_at == null) return null;
  return row.handle_changed_at + HANDLE_CHANGE_COOLDOWN_MS;
}
