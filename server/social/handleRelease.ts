/**
 * Auto-release handles claimed in ephemeral/in-app sessions (Prodmon Option 2).
 *
 * Yuval overrides vs Prodmon:
 * - PENDING friend requests do NOT block release; they are deleted on release.
 * - ACCEPTED friendships, gift redemptions, and coins_spent > 0 still block.
 * - Only accounts created AFTER this feature (browser_kind IS NOT NULL) are eligible,
 *   so the 9 pre-existing orphan handles are never released.
 */
import type { SocialDb } from "../db/index.js";

/** 72 hours of inactivity before a qualifying ephemeral handle may be released. */
export const EPHEMERAL_HANDLE_IDLE_MS = 72 * 60 * 60 * 1000;

/** Release only when total games across MP + daily + weekend is at most this. */
export const EPHEMERAL_HANDLE_MAX_GAMES = 10;

export type HandleReleaseResult = {
  released: number;
  pendingDeleted: number;
};

function gameCount(db: SocialDb, userId: string): number {
  const mp = db
    .prepare(`SELECT COUNT(*) AS n FROM match_stat_events WHERE user_id = ?`)
    .get(userId) as { n: number };
  const daily = db
    .prepare(`SELECT COUNT(*) AS n FROM daily_attempts WHERE user_id = ?`)
    .get(userId) as { n: number };
  const weekend = db
    .prepare(`SELECT COUNT(*) AS n FROM weekend_attempts WHERE user_id = ?`)
    .get(userId) as { n: number };
  return (mp?.n ?? 0) + (daily?.n ?? 0) + (weekend?.n ?? 0);
}

function hasAcceptedFriendship(db: SocialDb, userId: string): boolean {
  const row = db
    .prepare(
      `SELECT 1 AS ok FROM friendships
       WHERE status = 'accepted'
         AND (requester_id = ? OR addressee_id = ?)
       LIMIT 1`,
    )
    .get(userId, userId) as { ok: number } | undefined;
  return Boolean(row);
}

function hasDm(db: SocialDb, userId: string): boolean {
  const row = db
    .prepare(
      `SELECT 1 AS ok FROM direct_messages
       WHERE sender_id = ? OR recipient_id = ?
       LIMIT 1`,
    )
    .get(userId, userId) as { ok: number } | undefined;
  return Boolean(row);
}

function hasGiftRedemption(db: SocialDb, userId: string): boolean {
  const row = db
    .prepare(
      `SELECT 1 AS ok FROM gift_code_redemptions WHERE user_id = ? LIMIT 1`,
    )
    .get(userId) as { ok: number } | undefined;
  return Boolean(row);
}

function hasRecovery(db: SocialDb, userId: string): boolean {
  const row = db
    .prepare(`SELECT 1 AS ok FROM recovery_tokens WHERE user_id = ? LIMIT 1`)
    .get(userId) as { ok: number } | undefined;
  return Boolean(row);
}

function coinsSpent(db: SocialDb, userId: string): number {
  const row = db
    .prepare(
      `SELECT coins_spent AS n FROM user_consumables WHERE user_id = ?`,
    )
    .get(userId) as { n: number } | undefined;
  return row?.n ?? 0;
}

export type ReleaseCandidate = {
  id: string;
  handle: string | null;
  handle_lower: string | null;
  ephemeral: number;
  browser_kind: string | null;
  last_seen_at: number;
  created_at: number;
};

/**
 * True when this row may have its handle nulled under current policy.
 * Exported for unit tests.
 */
export function isHandleReleaseEligible(
  db: SocialDb,
  user: ReleaseCandidate,
  now = Date.now(),
): boolean {
  if (!user.handle && !user.handle_lower) return false;
  // Post-deploy accounts only: browser_kind is set only on new inserts.
  if (user.browser_kind == null) return false;
  // `ephemeral` is client-supplied at bootstrap; this job trusts the stored bit.
  if (user.ephemeral !== 1) return false;
  if (now - user.last_seen_at < EPHEMERAL_HANDLE_IDLE_MS) return false;
  if (hasAcceptedFriendship(db, user.id)) return false;
  if (hasDm(db, user.id)) return false;
  if (hasGiftRedemption(db, user.id)) return false;
  if (hasRecovery(db, user.id)) return false;
  if (coinsSpent(db, user.id) > 0) return false;
  if (gameCount(db, user.id) > EPHEMERAL_HANDLE_MAX_GAMES) return false;
  return true;
}

/**
 * Null handle/handle_lower for qualifying ephemeral accounts. Deletes pending
 * friend requests involving those users. Idempotent.
 */
export function runEphemeralHandleRelease(
  db: SocialDb,
  now = Date.now(),
): HandleReleaseResult {
  const cols = db.prepare(`PRAGMA table_info(users)`).all() as { name: string }[];
  const names = new Set(cols.map((c) => c.name));
  if (!names.has("ephemeral") || !names.has("browser_kind")) {
    return { released: 0, pendingDeleted: 0 };
  }

  const idleBefore = now - EPHEMERAL_HANDLE_IDLE_MS;
  const candidates = db
    .prepare(
      `SELECT id, handle, handle_lower, ephemeral, browser_kind, last_seen_at, created_at
       FROM users
       WHERE deleted_at IS NULL
         AND handle IS NOT NULL
         AND ephemeral = 1
         AND browser_kind IS NOT NULL
         AND last_seen_at <= ?`,
    )
    .all(idleBefore) as ReleaseCandidate[];

  let released = 0;
  let pendingDeleted = 0;

  const releaseTx = db.transaction((user: ReleaseCandidate) => {
    if (!isHandleReleaseEligible(db, user, now)) return;

    const del = db
      .prepare(
        `DELETE FROM friendships
         WHERE status = 'pending'
           AND (requester_id = ? OR addressee_id = ?)`,
      )
      .run(user.id, user.id);
    pendingDeleted += del.changes;

    // Only null handles — do not delete the user row; skip handle_cooldowns.
    const upd = db
      .prepare(
        `UPDATE users
         SET handle = NULL, handle_lower = NULL
         WHERE id = ?
           AND handle IS NOT NULL`,
      )
      .run(user.id);
    if (upd.changes > 0) released += 1;
  });

  for (const user of candidates) {
    releaseTx(user);
  }

  return { released, pendingDeleted };
}
