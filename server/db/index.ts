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

export function migrateSocialDb(db: SocialDb): void {
  db.exec(schemaSql());
  // Existing production DBs keep CREATE TABLE IF NOT EXISTS; add rank safely.
  ensureColumn(db, "match_stat_events", "rank", "INTEGER");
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
