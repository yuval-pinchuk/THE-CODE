import { accessSync, constants, existsSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";

function isWritableDir(dir: string): boolean {
  try {
    accessSync(dir, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolve the SQLite file path.
 * - SQLITE_DB_PATH when set
 * - /data/nine-lock.sqlite when /data exists and is writable (Fly volume)
 * - ./data/nine-lock.sqlite in normal local/dev runs
 * - a unique temp file when NODE_ENV=test (or SQLITE_DB_PATH=:memory:)
 */
export function resolveSqlitePath(env: NodeJS.ProcessEnv = process.env): string {
  const explicit = env.SQLITE_DB_PATH?.trim();
  if (explicit) {
    if (explicit === ":memory:") return ":memory:";
    ensureParentDir(explicit);
    return explicit;
  }

  if (env.NODE_ENV === "test") {
    const file = path.join(os.tmpdir(), `nine-lock-test-${process.pid}-${Date.now()}.sqlite`);
    ensureParentDir(file);
    return file;
  }

  if (existsSync("/data") && isWritableDir("/data")) {
    const file = "/data/nine-lock.sqlite";
    ensureParentDir(file);
    return file;
  }

  const local = path.resolve(process.cwd(), "data", "nine-lock.sqlite");
  ensureParentDir(local);
  return local;
}

export function ensureParentDir(filePath: string): void {
  if (filePath === ":memory:") return;
  mkdirSync(path.dirname(filePath), { recursive: true });
}
