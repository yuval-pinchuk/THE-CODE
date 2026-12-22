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
-- Issue #111: profile statistics (guess medals across all modes).

CREATE TABLE IF NOT EXISTS match_stat_events (
  match_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mode TEXT NOT NULL CHECK (mode IN ('multiplayer', 'computer')),
  difficulty TEXT CHECK (
    difficulty IS NULL OR difficulty IN ('easy', 'medium', 'hard')
  ),
  outcome TEXT NOT NULL CHECK (
    outcome IN ('pending', 'solved', 'unsolved', 'abandoned')
  ),
  guesses INTEGER CHECK (guesses IS NULL OR guesses >= 0),
  gold_guess_medals INTEGER NOT NULL DEFAULT 0 CHECK (gold_guess_medals >= 0),
  silver_guess_medals INTEGER NOT NULL DEFAULT 0 CHECK (silver_guess_medals >= 0),
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  applied_at INTEGER,
  PRIMARY KEY (match_id, user_id)
);

CREATE INDEX IF NOT EXISTS ix_mse_user
  ON match_stat_events(user_id, ended_at);

CREATE TABLE IF NOT EXISTS user_stats (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mode TEXT NOT NULL CHECK (mode IN ('multiplayer', 'computer')),
  games INTEGER NOT NULL DEFAULT 0 CHECK (games >= 0),
  solved INTEGER NOT NULL DEFAULT 0 CHECK (solved >= 0),
  guesses_solved INTEGER NOT NULL DEFAULT 0 CHECK (guesses_solved >= 0),
  current_streak INTEGER NOT NULL DEFAULT 0 CHECK (current_streak >= 0),
  best_streak INTEGER NOT NULL DEFAULT 0 CHECK (best_streak >= 0),
  gold_guess_medals INTEGER NOT NULL DEFAULT 0 CHECK (gold_guess_medals >= 0),
  silver_guess_medals INTEGER NOT NULL DEFAULT 0 CHECK (silver_guess_medals >= 0),
  wins_easy INTEGER NOT NULL DEFAULT 0 CHECK (wins_easy >= 0),
  wins_medium INTEGER NOT NULL DEFAULT 0 CHECK (wins_medium >= 0),
  wins_hard INTEGER NOT NULL DEFAULT 0 CHECK (wins_hard >= 0),
  updated_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, mode),
  CHECK (solved <= games)
);

CREATE TABLE IF NOT EXISTS user_privacy (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  stats_public INTEGER NOT NULL DEFAULT 1 CHECK (stats_public IN (0, 1)),
  all_current_streak INTEGER NOT NULL DEFAULT 0 CHECK (all_current_streak >= 0),
  all_best_streak INTEGER NOT NULL DEFAULT 0 CHECK (all_best_streak >= 0),
  updated_at INTEGER NOT NULL
);

-- Issue #112: Achievements & exclusive Lock-Bot unlockables (Phase 4B).
-- Progress is computed on read from #111/#109 tables; this stores unlocks only.

CREATE TABLE IF NOT EXISTS user_achievements (
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  achievement_id  TEXT NOT NULL CHECK (achievement_id IN (
                    'first_solve','first_mp_win','social_5','hard_ai_win',
                    'streak_5','quick_solve','mp_10_games','gold_10',
                    'solve_50','solve_100')),
  unlocked_at     INTEGER NOT NULL,
  seen_at         INTEGER,
  reward_item_id  TEXT CHECK (reward_item_id IS NULL OR reward_item_id IN (
                    'glasses_monocle_gold','hat_laurel','finish_obsidian_gold')),
  PRIMARY KEY (user_id, achievement_id)
);

CREATE INDEX IF NOT EXISTS ix_ua_unseen
  ON user_achievements(user_id) WHERE seen_at IS NULL;
