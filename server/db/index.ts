import Database from "better-sqlite3";
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveSqlitePath } from "./path.js";
import { RESERVED_HANDLES } from "./reservedHandles.js";

export type SocialDb = Database.Database;

let dbSingleton: SocialDb | null = null;
let dbPathUsed: string | null = null;

function schemaSql(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.join(here, "schema.sql"),
    path.join(here, "..", "db", "schema.sql"),
    path.resolve(process.cwd(), "server", "db", "schema.sql"),
    path.resolve(process.cwd(), "dist", "server", "db", "schema.sql"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return readFileSync(candidate, "utf8");
  }
  throw new Error("schema.sql not found");
}

export function applyConnectionPragmas(db: SocialDb): void {
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
}

/** Idempotent ADD COLUMN for DBs created before the column existed. */
function ensureColumn(
  db: SocialDb,
  table: string,
  column: string,
  ddl: string,
): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (cols.some((col) => col.name === column)) return;
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
}

/**
 * gift_code_redemptions.user_id historically had ON DELETE NO ACTION, so
 * DELETE FROM users failed after a gift redeem. Rebuild with ON DELETE CASCADE.
 * Idempotent. Does not touch gift_codes.redeemed_count (limits still hold).
 */
export function migrateGiftCodeRedemptionsCascade(db: SocialDb): void {
  const tables = db
    .prepare(
      `SELECT name FROM sqlite_master WHERE type='table' AND name='gift_code_redemptions'`,
    )
    .all() as { name: string }[];
  if (tables.length === 0) return;

  const createSql = (
    db
      .prepare(
        `SELECT sql FROM sqlite_master WHERE type='table' AND name='gift_code_redemptions'`,
      )
      .get() as { sql: string } | undefined
  )?.sql ?? "";
  if (/ON DELETE CASCADE/i.test(createSql) && /user_id/i.test(createSql)) {
    return;
  }

  db.pragma("foreign_keys = OFF");
  try {
    const rebuild = db.transaction(() => {
      db.exec(`
        CREATE TABLE gift_code_redemptions_cascade (
          id          TEXT PRIMARY KEY,
          code        TEXT NOT NULL REFERENCES gift_codes(code),
          user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          coins       INTEGER NOT NULL,
          redeemed_at INTEGER NOT NULL,
          UNIQUE (code, user_id)
        );
        INSERT INTO gift_code_redemptions_cascade (id, code, user_id, coins, redeemed_at)
        SELECT id, code, user_id, coins, redeemed_at FROM gift_code_redemptions;
        DROP TABLE gift_code_redemptions;
        ALTER TABLE gift_code_redemptions_cascade RENAME TO gift_code_redemptions;
        CREATE INDEX IF NOT EXISTS ix_gift_code_redemptions_user
          ON gift_code_redemptions(user_id, redeemed_at);
      `);
    });
    rebuild();
    const violations = db.prepare("PRAGMA foreign_key_check").all();
    if (violations.length > 0) {
      throw new Error(
        `migrateGiftCodeRedemptionsCascade: foreign_key_check failed (${violations.length} row(s))`,
      );
    }
  } finally {
    db.pragma("foreign_keys = ON");
  }
}

/**
 * Wave 2: rebuild direct_messages so kind CHECK includes 'sticker' and
 * sticker_id exists. Idempotent — skips when already migrated. Preserves rows
 * and recreates indexes (ux_dm_client_msg, ix_dm_thread, …).
 */
export function migrateDirectMessagesStickers(db: SocialDb): void {
  const tables = db
    .prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name='direct_messages'`)
    .all() as { name: string }[];
  if (tables.length === 0) return;

  const cols = db.prepare(`PRAGMA table_info(direct_messages)`).all() as { name: string }[];
  const hasStickerCol = cols.some((c) => c.name === "sticker_id");

  // Detect whether the CHECK constraint already allows 'sticker'.
  const createSql = (
    db
      .prepare(
        `SELECT sql FROM sqlite_master WHERE type='table' AND name='direct_messages'`,
      )
      .get() as { sql: string } | undefined
  )?.sql ?? "";
  const allowsSticker = /kind\s+IN\s*\([^)]*'sticker'[^)]*\)/i.test(createSql);

  if (hasStickerCol && allowsSticker) return;

  // SQLite 12-step rebuild: foreign_keys OFF must be outside the transaction so
  // DROP TABLE does not fire ON DELETE SET NULL on abuse_reports.message_id.
  db.pragma("foreign_keys = OFF");
  try {
    const rebuild = db.transaction(() => {
      db.exec(`
        CREATE TABLE direct_messages_wave2 (
          id TEXT PRIMARY KEY,
          sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          kind TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'invite', 'system', 'sticker')),
          body TEXT CHECK (body IS NULL OR length(body) BETWEEN 1 AND 300),
          invite_id TEXT REFERENCES room_invites(id) ON DELETE SET NULL,
          client_msg_id TEXT,
          sticker_id TEXT,
          created_at INTEGER NOT NULL,
          expires_at INTEGER NOT NULL,
          pair_a TEXT GENERATED ALWAYS AS (min(sender_id, recipient_id)) VIRTUAL,
          pair_b TEXT GENERATED ALWAYS AS (max(sender_id, recipient_id)) VIRTUAL,
          CHECK (sender_id <> recipient_id),
          CHECK (kind <> 'text' OR body IS NOT NULL),
          CHECK (kind <> 'sticker' OR (body IS NOT NULL AND sticker_id IS NOT NULL))
        );
        INSERT INTO direct_messages_wave2 (
          id, sender_id, recipient_id, kind, body, invite_id, client_msg_id, sticker_id, created_at, expires_at
        )
        SELECT
          id, sender_id, recipient_id, kind, body, invite_id, client_msg_id,
          ${hasStickerCol ? "sticker_id" : "NULL"},
          created_at, expires_at
        FROM direct_messages;
        DROP TABLE direct_messages;
        ALTER TABLE direct_messages_wave2 RENAME TO direct_messages;
        CREATE UNIQUE INDEX IF NOT EXISTS ux_dm_client_msg
          ON direct_messages(sender_id, client_msg_id)
          WHERE client_msg_id IS NOT NULL;
        CREATE INDEX IF NOT EXISTS ix_dm_thread
          ON direct_messages(pair_a, pair_b, created_at);
        CREATE INDEX IF NOT EXISTS ix_dm_recipient
          ON direct_messages(recipient_id, created_at);
        CREATE INDEX IF NOT EXISTS ix_dm_expiry
          ON direct_messages(expires_at);
      `);
    });
    rebuild();
    const violations = db.prepare("PRAGMA foreign_key_check").all();
    if (violations.length > 0) {
      throw new Error(
        `migrateDirectMessagesStickers: foreign_key_check failed (${violations.length} row(s))`,
      );
    }
  } finally {
    db.pragma("foreign_keys = ON");
  }
}

export function migrateSocialDb(db: SocialDb): void {
  db.exec(schemaSql());
  // Existing production DBs keep CREATE TABLE IF NOT EXISTS; add rank safely.
  ensureColumn(db, "match_stat_events", "rank", "INTEGER");
  // Cookie/ephemeral feature: additive, safe to run twice (ensureColumn no-ops).
  ensureColumn(db, "users", "browser_kind", "TEXT");
  ensureColumn(db, "users", "ephemeral", "INTEGER NOT NULL DEFAULT 0");
  {
    const cols = db.prepare(`PRAGMA table_info(users)`).all() as { name: string }[];
    const names = new Set(cols.map((c) => c.name));
    // Legacy test DBs may lack `handle`; skip the partial index until the column exists.
    if (names.has("handle") && names.has("ephemeral") && names.has("browser_kind")) {
      db.exec(`
        CREATE INDEX IF NOT EXISTS ix_users_ephemeral_release
          ON users(ephemeral, last_seen_at)
          WHERE ephemeral = 1 AND handle IS NOT NULL AND browser_kind IS NOT NULL
      `);
    }
  }
  migrateGiftCodeRedemptionsCascade(db);
  migrateDirectMessagesStickers(db);
  // Issue #131 D6: every active user gets a privacy row (default stats_public=1).
  // Guard deleted_at — legacy test DBs may lack the column while users still exists.
  const userCols = db.prepare(`PRAGMA table_info(users)`).all() as { name: string }[];
  if (userCols.some((col) => col.name === "id")) {
    const where = userCols.some((col) => col.name === "deleted_at")
      ? "WHERE deleted_at IS NULL"
      : "";
    db.prepare(
      `INSERT OR IGNORE INTO user_privacy (user_id, stats_public, all_current_streak, all_best_streak, updated_at)
       SELECT id, 1, 0, 0, CAST(strftime('%s','now') AS INTEGER) * 1000
       FROM users ${where}`,
    ).run();
  }
  const insert = db.prepare(
    "INSERT OR IGNORE INTO reserved_handles(handle_lower) VALUES (?)",
  );
  const tx = db.transaction((handles: readonly string[]) => {
    for (const handle of handles) insert.run(handle);
  });
  tx(RESERVED_HANDLES);
}

export function openSocialDb(filePath?: string): SocialDb {
  const resolved = filePath ?? resolveSqlitePath();
  const db = new Database(resolved);
  applyConnectionPragmas(db);
  migrateSocialDb(db);
  return db;
}

/** Process-wide DB used by the HTTP/socket server. */
export function getSocialDb(): SocialDb {
  if (!dbSingleton) {
    dbPathUsed = resolveSqlitePath();
    dbSingleton = openSocialDb(dbPathUsed);
  }
  return dbSingleton;
}

export function getSocialDbPath(): string | null {
  return dbPathUsed;
}

/** Close and forget the singleton (tests). Optionally delete the file. */
export function closeSocialDb(options?: { unlink?: boolean }): void {
  if (dbSingleton) {
    dbSingleton.close();
    dbSingleton = null;
  }
  if (options?.unlink && dbPathUsed && dbPathUsed !== ":memory:" && existsSync(dbPathUsed)) {
    try {
      unlinkSync(dbPathUsed);
      const wal = `${dbPathUsed}-wal`;
      const shm = `${dbPathUsed}-shm`;
      if (existsSync(wal)) unlinkSync(wal);
      if (existsSync(shm)) unlinkSync(shm);
    } catch {
      /* ignore */
    }
  }
  dbPathUsed = null;
}

/** Replace the singleton with a fresh DB (tests). */
export function resetSocialDbForTests(filePath?: string): SocialDb {
  closeSocialDb({ unlink: true });
  dbPathUsed = filePath ?? resolveSqlitePath();
  dbSingleton = openSocialDb(dbPathUsed);
  return dbSingleton;
}
