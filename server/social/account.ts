import type { SocialDb } from "../db/index.js";
import {
  newDeviceToken,
  newRecoveryCode,
  newUserId,
  normalizeRecoveryCode,
  sha256Hex,
} from "./crypto.js";
import {
  checkHandleAvailability,
  daysLeftUntil,
  HANDLE_CHANGE_COOLDOWN_MS,
  nextChangeAtForUser,
  OLD_HANDLE_LOCK_MS,
  stripHandleAt,
} from "./handles.js";

export type BrowserKind = "app" | "whatsapp" | "other_inapp" | "browser";

export type UserRow = {
  id: string;
  token_hash: string;
  display_name: string | null;
  handle: string | null;
  handle_lower: string | null;
  handle_changed_at: number | null;
  handle_changes: number;
  hide_presence: number;
  avatar_json: string | null;
  created_at: number;
  last_seen_at: number;
  deleted_at: number | null;
  /** Set only for accounts created after the ephemeral/cookie feature. */
  browser_kind?: BrowserKind | null;
  ephemeral?: number;
};

export type AccountSnapshot = {
  userId: string;
  deviceToken?: string;
  handle: string | null;
  displayName: string | null;
  handleChanges: number;
  nextChangeAt: number | null;
  hidePresence: boolean;
  friendsCount: number;
  pendingIncoming: number;
  avatar: unknown | null;
};

function parseAvatar(json: string | null): unknown | null {
  if (!json) return null;
  try {
    return JSON.parse(json) as unknown;
  } catch {
    return null;
  }
}

export function findUserByToken(db: SocialDb, deviceToken: string): UserRow | null {
  if (!deviceToken || deviceToken.length < 16 || deviceToken.length > 200) return null;
  const hash = sha256Hex(deviceToken);
  const row = db
    .prepare(
      `SELECT * FROM users WHERE token_hash = ? AND deleted_at IS NULL LIMIT 1`,
    )
    .get(hash) as UserRow | undefined;
  return row ?? null;
}

export function findUserById(db: SocialDb, userId: string): UserRow | null {
  const row = db
    .prepare(`SELECT * FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1`)
    .get(userId) as UserRow | undefined;
  return row ?? null;
}

export function findUserByHandle(db: SocialDb, handle: string): UserRow | null {
  const lower = stripHandleAt(handle).toLowerCase();
  if (!lower) return null;
  const row = db
    .prepare(
      `SELECT * FROM users WHERE handle_lower = ? AND deleted_at IS NULL LIMIT 1`,
    )
    .get(lower) as UserRow | undefined;
  return row ?? null;
}

function friendsCount(db: SocialDb, userId: string): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS n FROM friendships
       WHERE status = 'accepted'
         AND (requester_id = ? OR addressee_id = ?)`,
    )
    .get(userId, userId) as { n: number };
  return row.n;
}

function pendingIncomingCount(db: SocialDb, userId: string): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS n FROM friendships
       WHERE status = 'pending' AND addressee_id = ?`,
    )
    .get(userId) as { n: number };
  return row.n;
}

export function toAccountSnapshot(
  db: SocialDb,
  user: UserRow,
  deviceToken?: string,
): AccountSnapshot {
  return {
    userId: user.id,
    ...(deviceToken ? { deviceToken } : {}),
    handle: user.handle,
    displayName: user.display_name,
    handleChanges: user.handle_changes,
    nextChangeAt: nextChangeAtForUser(user),
    hidePresence: user.hide_presence === 1,
    friendsCount: friendsCount(db, user.id),
    pendingIncoming: pendingIncomingCount(db, user.id),
    avatar: parseAvatar(user.avatar_json),
  };
}

function sanitizeDisplayName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.trim().slice(0, 24);
  return name.length > 0 ? name : null;
}

function sanitizeAvatarJson(raw: unknown): string | null {
  if (raw == null) return null;
  try {
    const json = JSON.stringify(raw);
    if (json.length > 8_000) return null;
    return json;
  } catch {
    return null;
  }
}

export function bootstrapAccount(
  db: SocialDb,
  input: {
    deviceToken?: string;
    displayName?: string;
    avatar?: unknown;
    /** Client heuristic: incognito / in-app WebView. Stored only on INSERT. */
    ephemeral?: boolean;
    /** Server UA classifier. Stored only on INSERT (NULL = pre-feature legacy). */
    browserKind?: BrowserKind | null;
  } = {},
  now = Date.now(),
): AccountSnapshot {
  if (input.deviceToken) {
    const existing = findUserByToken(db, input.deviceToken);
    if (existing) {
      const displayName = sanitizeDisplayName(input.displayName);
      const avatarJson = sanitizeAvatarJson(input.avatar);
      db.prepare(
        `UPDATE users SET
           last_seen_at = ?,
           display_name = COALESCE(?, display_name),
           avatar_json = COALESCE(?, avatar_json)
         WHERE id = ?`,
      ).run(now, displayName, avatarJson, existing.id);
      const refreshed = findUserById(db, existing.id)!;
      return toAccountSnapshot(db, refreshed);
    }
  }

  const userId = newUserId();
  const deviceToken = newDeviceToken();
  const tokenHash = sha256Hex(deviceToken);
  const displayName = sanitizeDisplayName(input.displayName);
  const avatarJson = sanitizeAvatarJson(input.avatar);
  // Client-supplied flag from bootstrap; not inferred from browser_kind.
  const ephemeral = input.ephemeral ? 1 : 0;
  // New accounts always get a browser_kind (feature cutoff = column non-NULL).
  const browserKind: BrowserKind = input.browserKind ?? "browser";

  const cols = db.prepare(`PRAGMA table_info(users)`).all() as { name: string }[];
  const names = new Set(cols.map((c) => c.name));
  if (names.has("browser_kind") && names.has("ephemeral")) {
    db.prepare(
      `INSERT INTO users (
         id, token_hash, display_name, handle, handle_lower,
         handle_changed_at, handle_changes, hide_presence, avatar_json,
         created_at, last_seen_at, deleted_at, browser_kind, ephemeral
       ) VALUES (?, ?, ?, NULL, NULL, NULL, 0, 0, ?, ?, ?, NULL, ?, ?)`,
    ).run(
      userId,
      tokenHash,
      displayName,
      avatarJson,
      now,
      now,
      browserKind,
      ephemeral,
    );
  } else {
    db.prepare(
      `INSERT INTO users (
         id, token_hash, display_name, handle, handle_lower,
         handle_changed_at, handle_changes, hide_presence, avatar_json,
         created_at, last_seen_at, deleted_at
       ) VALUES (?, ?, ?, NULL, NULL, NULL, 0, 0, ?, ?, ?, NULL)`,
    ).run(userId, tokenHash, displayName, avatarJson, now, now);
  }

  const user = findUserById(db, userId)!;
  return toAccountSnapshot(db, user, deviceToken);
}

export type SetHandleResult =
  | { ok: true; handle: string; nextChangeAt: number | null }
  | {
      ok: false;
      status: 400 | 409 | 429;
      code: string;
      suggestions?: string[];
      daysLeft?: number;
    };

export function setHandle(
  db: SocialDb,
  user: UserRow,
  rawHandle: string,
  now = Date.now(),
  displayNameRaw?: string,
): SetHandleResult {
  const availability = checkHandleAvailability(db, rawHandle, user.id, now);
  if (!availability.available || !availability.handle || !availability.handleLower) {
    const code = availability.reason ?? "invalid";
    if (code === "taken") {
      return {
        ok: false,
        status: 409,
        code: "taken",
        suggestions: availability.suggestions,
      };
    }
    return {
      ok: false,
      status: 400,
      code,
      suggestions: availability.suggestions,
    };
  }

  const nextHandle = availability.handle;
  const nextLower = availability.handleLower;
  const displayName = sanitizeDisplayName(displayNameRaw);

  // Same handle (case change only) — allow without consuming cooldown.
  if (user.handle_lower === nextLower) {
    db.prepare(
      `UPDATE users SET
         handle = ?,
         display_name = COALESCE(?, display_name),
         last_seen_at = ?
       WHERE id = ?`,
    ).run(nextHandle, displayName, now, user.id);
    return {
      ok: true,
      handle: nextHandle,
      nextChangeAt: nextChangeAtForUser({ ...user, handle: nextHandle }),
    };
  }

  // First claim: handle_changes = 1, handle_changed_at stays NULL (first change free).
  // Atomic with handle_cooldowns re-check so a locked handle cannot race past availability.
  if (!user.handle) {
    const claimTx = db.transaction(() => {
      const again = checkHandleAvailability(db, nextHandle, user.id, now);
      if (!again.available || !again.handle || !again.handleLower) {
        const code = again.reason ?? "invalid";
        if (code === "taken") {
          return {
            ok: false as const,
            status: 409 as const,
            code: "taken",
            suggestions: again.suggestions,
          };
        }
        return {
          ok: false as const,
          status: 400 as const,
          code,
          suggestions: again.suggestions,
        };
      }
      db.prepare(
        `UPDATE users SET
           handle = ?, handle_lower = ?, handle_changes = 1,
           handle_changed_at = NULL,
           display_name = COALESCE(?, display_name),
           last_seen_at = ?
         WHERE id = ?`,
      ).run(again.handle, again.handleLower, displayName, now, user.id);
      return { ok: true as const, handle: again.handle, nextChangeAt: null };
    });
    try {
      return claimTx();
    } catch (error) {
      if (isUniqueViolation(error)) {
        return {
          ok: false,
          status: 409,
          code: "taken",
          suggestions: checkHandleAvailability(db, nextHandle, user.id, now).suggestions,
        };
      }
      throw error;
    }
  }

  // First change after claim is free when handle_changed_at is NULL.
  if (user.handle_changed_at != null) {
    const unlockAt = user.handle_changed_at + HANDLE_CHANGE_COOLDOWN_MS;
    if (now < unlockAt) {
      return {
        ok: false,
        status: 429,
        code: "cooldown",
        daysLeft: daysLeftUntil(unlockAt, now),
      };
    }
  }

  const oldLower = user.handle_lower!;
  const lockUntil = now + OLD_HANDLE_LOCK_MS;

  const tx = db.transaction(() => {
    // Re-check inside the transaction (race).
    const again = checkHandleAvailability(db, nextHandle, user.id, now);
    if (!again.available) {
      const code = again.reason ?? "invalid";
      if (code === "taken") {
        return {
          ok: false as const,
          status: 409 as const,
          code: "taken",
          suggestions: again.suggestions,
        };
      }
      return {
        ok: false as const,
        status: 400 as const,
        code,
        suggestions: again.suggestions,
      };
    }

    db.prepare(
      `INSERT INTO handle_cooldowns(handle_lower, previous_user_id, locked_until)
       VALUES (?, ?, ?)
       ON CONFLICT(handle_lower) DO UPDATE SET
         previous_user_id = excluded.previous_user_id,
         locked_until = excluded.locked_until`,
    ).run(oldLower, user.id, lockUntil);

    db.prepare(
      `UPDATE users SET
         handle = ?, handle_lower = ?,
         handle_changed_at = ?, handle_changes = handle_changes + 1,
         display_name = COALESCE(?, display_name),
         last_seen_at = ?
       WHERE id = ?`,
    ).run(nextHandle, nextLower, now, displayName, now, user.id);

    return {
      ok: true as const,
      handle: nextHandle,
      nextChangeAt: now + HANDLE_CHANGE_COOLDOWN_MS,
    };
  });

  try {
    return tx();
  } catch (error) {
    if (isUniqueViolation(error)) {
      return {
        ok: false,
        status: 409,
        code: "taken",
        suggestions: checkHandleAvailability(db, nextHandle, user.id, now).suggestions,
      };
    }
    throw error;
  }
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "SQLITE_CONSTRAINT_UNIQUE"
  );
}

export function createOrRotateRecoveryCode(
  db: SocialDb,
  userId: string,
  now = Date.now(),
): string {
  const code = newRecoveryCode();
  const hash = sha256Hex(code);
  const existing = db
    .prepare(`SELECT user_id FROM recovery_tokens WHERE user_id = ?`)
    .get(userId) as { user_id: string } | undefined;

  if (existing) {
    db.prepare(
      `UPDATE recovery_tokens SET code_hash = ?, rotated_at = ? WHERE user_id = ?`,
    ).run(hash, now, userId);
  } else {
    db.prepare(
      `INSERT INTO recovery_tokens(user_id, code_hash, created_at, rotated_at)
       VALUES (?, ?, ?, NULL)`,
    ).run(userId, hash, now);
  }
  return code;
}

export type RecoverResult =
  | { ok: true; userId: string; deviceToken: string; handle: string | null }
  | { ok: false; status: 400; code: "invalid" };

export function recoverAccount(
  db: SocialDb,
  rawCode: string,
  now = Date.now(),
): RecoverResult {
  const code = normalizeRecoveryCode(rawCode);
  if (!code) return { ok: false, status: 400, code: "invalid" };
  const hash = sha256Hex(code);

  const row = db
    .prepare(
      `SELECT rt.user_id AS user_id, u.handle AS handle
       FROM recovery_tokens rt
       JOIN users u ON u.id = rt.user_id
       WHERE rt.code_hash = ? AND u.deleted_at IS NULL`,
    )
    .get(hash) as { user_id: string; handle: string | null } | undefined;

  if (!row) return { ok: false, status: 400, code: "invalid" };

  const deviceToken = newDeviceToken();
  const tokenHash = sha256Hex(deviceToken);
  db.prepare(
    `UPDATE users SET token_hash = ?, last_seen_at = ? WHERE id = ?`,
  ).run(tokenHash, now, row.user_id);

  return {
    ok: true,
    userId: row.user_id,
    deviceToken,
    handle: row.handle,
  };
}

export function setPresenceVisibility(
  db: SocialDb,
  userId: string,
  hide: boolean,
  now = Date.now(),
): void {
  db.prepare(
    `UPDATE users SET hide_presence = ?, last_seen_at = ? WHERE id = ?`,
  ).run(hide ? 1 : 0, now, userId);
}

export function deleteAccount(db: SocialDb, userId: string): void {
  // CASCADE removes friendships, blocks, recovery_tokens, handle_cooldowns.
  db.prepare(`DELETE FROM users WHERE id = ?`).run(userId);
}

export function touchLastSeen(db: SocialDb, userId: string, now = Date.now()): void {
  db.prepare(`UPDATE users SET last_seen_at = ? WHERE id = ?`).run(now, userId);
}
