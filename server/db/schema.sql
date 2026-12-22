-- Nine Lock social identity + friends (issue #109).
-- SQLite 3.46+; WAL mode is set on every connection in code.

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  display_name TEXT CHECK (
    display_name IS NULL
    OR (length(display_name) BETWEEN 1 AND 24)
  ),
  handle TEXT CHECK (
    handle IS NULL
    OR (length(handle) BETWEEN 3 AND 16)
  ),
  handle_lower TEXT CHECK (
    handle_lower IS NULL
    OR (handle_lower = lower(handle) AND length(handle_lower) BETWEEN 3 AND 16)
  ),
  handle_changed_at INTEGER,
  handle_changes INTEGER NOT NULL DEFAULT 0,
  hide_presence INTEGER NOT NULL DEFAULT 0 CHECK (hide_presence IN (0, 1)),
  avatar_json TEXT,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  deleted_at INTEGER
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_users_handle_lower
  ON users(handle_lower)
  WHERE handle_lower IS NOT NULL;

CREATE TABLE IF NOT EXISTS handle_cooldowns (
  handle_lower TEXT PRIMARY KEY,
  previous_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  locked_until INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS ix_handle_cooldowns_until
  ON handle_cooldowns(locked_until);

CREATE TABLE IF NOT EXISTS friendships (
  id TEXT PRIMARY KEY,
  requester_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  addressee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('pending', 'accepted')),
  created_at INTEGER NOT NULL,
  responded_at INTEGER,
  pair_a TEXT GENERATED ALWAYS AS (min(requester_id, addressee_id)) VIRTUAL,
  pair_b TEXT GENERATED ALWAYS AS (max(requester_id, addressee_id)) VIRTUAL,
  CHECK (requester_id <> addressee_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_friendships_pair
  ON friendships(pair_a, pair_b);

CREATE INDEX IF NOT EXISTS ix_friendships_addressee
  ON friendships(addressee_id, status);

CREATE INDEX IF NOT EXISTS ix_friendships_requester
  ON friendships(requester_id, status);

CREATE TABLE IF NOT EXISTS blocks (
  blocker_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);

CREATE INDEX IF NOT EXISTS ix_blocks_blocked
  ON blocks(blocked_id);

CREATE TABLE IF NOT EXISTS recovery_tokens (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  rotated_at INTEGER
);

CREATE TABLE IF NOT EXISTS reserved_handles (
  handle_lower TEXT PRIMARY KEY
);
