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
  deleted_at INTEGER,
  -- Set only for accounts created after the cookie/ephemeral feature (NULL = legacy).
  browser_kind TEXT CHECK (
    browser_kind IS NULL
    OR browser_kind IN ('app', 'whatsapp', 'other_inapp', 'browser')
  ),
  ephemeral INTEGER NOT NULL DEFAULT 0 CHECK (ephemeral IN (0, 1))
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
  -- 1-based podium place for multiplayer solves; NULL otherwise.
  rank INTEGER CHECK (rank IS NULL OR rank >= 1),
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

-- Issue #110: 1:1 friend DMs, room invites, mutes, abuse reports.
-- room_invites must exist before direct_messages (invite_id FK).

CREATE TABLE IF NOT EXISTS room_invites (
  id TEXT PRIMARY KEY,
  room_code TEXT NOT NULL CHECK (length(room_code) BETWEEN 4 AND 6),
  sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'accepted', 'declined', 'expired', 'cancelled')
  ),
  push_sent_at INTEGER,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  responded_at INTEGER,
  CHECK (sender_id <> recipient_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_room_invites_pending
  ON room_invites(room_code, recipient_id)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS ix_room_invites_recipient
  ON room_invites(recipient_id, status, expires_at);

CREATE INDEX IF NOT EXISTS ix_room_invites_room
  ON room_invites(room_code, status);

CREATE INDEX IF NOT EXISTS ix_room_invites_sender
  ON room_invites(sender_id, status);

CREATE TABLE IF NOT EXISTS direct_messages (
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

CREATE UNIQUE INDEX IF NOT EXISTS ux_dm_client_msg
  ON direct_messages(sender_id, client_msg_id)
  WHERE client_msg_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_dm_thread
  ON direct_messages(pair_a, pair_b, created_at);

CREATE INDEX IF NOT EXISTS ix_dm_recipient
  ON direct_messages(recipient_id, created_at);

CREATE INDEX IF NOT EXISTS ix_dm_expiry
  ON direct_messages(expires_at);

CREATE TABLE IF NOT EXISTS dm_mutes (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  peer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  muted INTEGER NOT NULL DEFAULT 0 CHECK (muted IN (0, 1)),
  last_read_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, peer_id),
  CHECK (user_id <> peer_id)
);

CREATE TABLE IF NOT EXISTS abuse_reports (
  id TEXT PRIMARY KEY,
  reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reported_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message_id TEXT REFERENCES direct_messages(id) ON DELETE SET NULL,
  reason TEXT NOT NULL CHECK (reason IN ('spam', 'harassment', 'offensive', 'other')),
  details TEXT CHECK (details IS NULL OR length(details) <= 300),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed', 'dismissed')),
  created_at INTEGER NOT NULL,
  CHECK (reporter_id <> reported_id)
);

CREATE INDEX IF NOT EXISTS ix_abuse_reports_reported
  ON abuse_reports(reported_id, created_at);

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

-- Nine Lock · Daily Challenge (solo 3×3 speedrun) — SQLite WAL migration
-- Base: main 1.0.65 (f4b719f) server/db/schema.sql = #109 users/friendships/blocks + #111 stats/privacy + #112 achievements.
-- Run AFTER the existing schema on every boot (same pattern as server/db/index.ts). Idempotent (IF NOT EXISTS only, additive).
-- Connection pragmas (unchanged): PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
-- Tested on SQLite 3.46.1 stacked on #109 + #111 + #112.
PRAGMA foreign_keys = ON;

-- 1) One row per player per UTC day. Guests are #109 users rows without a handle, so they play too;
--    they are simply never listed (leaderboard queries require users.handle IS NOT NULL).
--    The SECRET daily code is NOT stored: it is derived on demand server-side
--    (HMAC-SHA256(DAILY_CODE_SECRET, 'nine-lock-daily-v1:' || daily_date) -> deterministic permutation of 1..9).
CREATE TABLE IF NOT EXISTS daily_attempts (
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  daily_date     TEXT NOT NULL CHECK (daily_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'), -- UTC YYYY-MM-DD, fixed at /start
  challenge_no   INTEGER NOT NULL CHECK (challenge_no >= 1),      -- days since DAILY_EPOCH (2026-11-12 = #1) + 1
  status         TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress','solved','gave_up')),
  started_at     INTEGER NOT NULL,                               -- server unix ms, authoritative, never reset
  finished_at    INTEGER,                                        -- server unix ms of solve / give-up
  solve_ms       INTEGER CHECK (solve_ms IS NULL OR solve_ms >= 0), -- finished_at - started_at, server-computed
  guesses_count  INTEGER NOT NULL DEFAULT 0 CHECK (guesses_count >= 0),
  guesses_json   TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(guesses_json) AND json_type(guesses_json) = 'array'),
  -- [{"n":1,"kind":"line","axis":"row","index":0,"values":[1,2,3],"gold":1,"silver":1,"at":1798000000000},
  --  {"n":2,"kind":"solve","grid":[[...]],"correct":false,"at":...}]  -- never contains the secret code
  reward_base    INTEGER NOT NULL DEFAULT 0 CHECK (reward_base IN (0, 15)), -- 15 only when solved; client clamps to the 100 cap
  coins_claimed_at INTEGER,                                      -- set once when the client confirms the reward was applied (telemetry)
  PRIMARY KEY (user_id, daily_date),
  CHECK (
    (status = 'in_progress' AND finished_at IS NULL AND solve_ms IS NULL AND reward_base = 0) OR
    (status = 'solved'      AND finished_at IS NOT NULL AND solve_ms IS NOT NULL AND reward_base = 15) OR
    (status = 'gave_up'     AND finished_at IS NOT NULL AND solve_ms IS NULL AND reward_base = 0)
  ),
  CHECK (finished_at IS NULL OR finished_at >= started_at)
);
-- Global leaderboard for a day: WHERE daily_date = ? AND status = 'solved' ORDER BY solve_ms, guesses_count, finished_at
CREATE INDEX IF NOT EXISTS ix_daily_lb
  ON daily_attempts(daily_date, solve_ms, guesses_count, finished_at) WHERE status = 'solved';

-- 2) Daily streak per user (separate from #111 game streaks). Updated in the same transaction as solve / give-up.
--    current_streak counts consecutive UTC days SOLVED. Displayed streak = current_streak if
--    last_solved_date IN (today_utc, yesterday_utc), else 0 (a missed day breaks it lazily, no cron needed).
CREATE TABLE IF NOT EXISTS daily_streaks (
  user_id          TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  current_streak   INTEGER NOT NULL DEFAULT 0 CHECK (current_streak >= 0),
  best_streak      INTEGER NOT NULL DEFAULT 0 CHECK (best_streak >= 0),
  last_solved_date TEXT CHECK (last_solved_date IS NULL OR last_solved_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  updated_at       INTEGER NOT NULL
);

-- Nine Lock · Weekly Friends Leaderboard (דירוג שבועי לחברים) — SQLite migration
-- Base: main ec14b8f (#137). Additive + idempotent (IF NOT EXISTS only). No new table:
-- weekly wins are computed on read from #111 match_stat_events; the daily tie-breaker
-- reads #132 daily_attempts. Run AFTER server/db/schema.sql on every boot (server/db/index.ts pattern).
-- Connection pragmas unchanged: PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
PRAGMA foreign_keys = ON;

-- Week-window scan per member: WHERE user_id = ? AND ended_at >= ? AND ended_at < ?
CREATE INDEX IF NOT EXISTS ix_mse_user_ended
  ON match_stat_events(user_id, ended_at);

-- Daily tie-breaker: best (lowest) solve_ms among this week's solved dailies.
CREATE INDEX IF NOT EXISTS ix_daily_user_date
  ON daily_attempts(user_id, daily_date) WHERE status = 'solved';

-- Nine Lock · Wave 1 (2026-12-28): Streak Freeze + Consumables + Weekend Modifier Challenge
-- Base: main 5346c45 (#141). Additive + idempotent (IF NOT EXISTS only; no ALTER TABLE).
-- Run AFTER server/db/schema.sql on every boot (same pattern as the weekly-leaderboard block).
-- Connection pragmas unchanged: PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
PRAGMA foreign_keys = ON;

-- 1) Consumable inventory + server-side spend ledger.
--    Coins on main are client-local (localStorage ofiny_economy_v1); the server cannot read the balance.
--    coins_spent = lifetime coins the client reported spending on consumables (audit + monotonic guard).
CREATE TABLE IF NOT EXISTS user_consumables (
  user_id         TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  streak_freeze   INTEGER NOT NULL DEFAULT 0 CHECK (streak_freeze BETWEEN 0 AND 2),
  archive_ticket  INTEGER NOT NULL DEFAULT 0 CHECK (archive_ticket BETWEEN 0 AND 5),
  vault_hint      INTEGER NOT NULL DEFAULT 0 CHECK (vault_hint BETWEEN 0 AND 5),
  coins_spent     INTEGER NOT NULL DEFAULT 0 CHECK (coins_spent >= 0),
  -- Streak Freeze bridge: the missed UTC day covered by a freeze (NULL = none).
  -- displayedStreak treats last_solved_date = bridge_date OR bridge_date - 1 day as alive.
  bridge_date     TEXT CHECK (bridge_date IS NULL OR bridge_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  -- 1 = show the non-blocking "מגן רצף הופעל" banner on next Daily open, then ack to 0.
  freeze_notice   INTEGER NOT NULL DEFAULT 0 CHECK (freeze_notice IN (0, 1)),
  updated_at      INTEGER NOT NULL
);

-- 2) Append-only audit of every buy / consume. request_id makes client retries idempotent.
CREATE TABLE IF NOT EXISTS consumable_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item        TEXT NOT NULL CHECK (item IN ('streak_freeze', 'archive_ticket', 'vault_hint')),
  action      TEXT NOT NULL CHECK (action IN ('buy', 'consume')),
  qty         INTEGER NOT NULL DEFAULT 1 CHECK (qty = 1),
  coins       INTEGER NOT NULL DEFAULT 0 CHECK (coins >= 0),   -- price on buy, 0 on consume
  ref         TEXT,                                            -- e.g. 'archive:2026-12-20', 'vs:ROUND_ID', 'freeze:2026-12-27'
  request_id  TEXT CHECK (request_id IS NULL OR length(request_id) BETWEEN 8 AND 64),
  created_at  INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_consumable_request
  ON consumable_events(user_id, request_id) WHERE request_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_consumable_user_time
  ON consumable_events(user_id, created_at);

-- 3) Archive runs (past Daily dates unlocked with כרטיס ארכיון). Never read by leaderboards,
--    never touches daily_streaks, always 0 coins. One ticket per (user, date); replays resume the same row.
CREATE TABLE IF NOT EXISTS daily_archive_attempts (
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  daily_date     TEXT NOT NULL CHECK (daily_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  challenge_no   INTEGER NOT NULL CHECK (challenge_no >= 1),
  status         TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'solved', 'gave_up')),
  started_at     INTEGER NOT NULL,
  finished_at    INTEGER,
  solve_ms       INTEGER CHECK (solve_ms IS NULL OR solve_ms >= 0),
  guesses_count  INTEGER NOT NULL DEFAULT 0 CHECK (guesses_count >= 0),
  guesses_json   TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(guesses_json) AND json_type(guesses_json) = 'array'),
  PRIMARY KEY (user_id, daily_date),
  CHECK (finished_at IS NULL OR finished_at >= started_at)
);

-- 4) Weekend Modifier Challenge: exactly 1 attempt per user per ISO weekend.
--    weekend_id = ISO week of that Friday, 'YYYY-Www'. Secret code + twist are derived, never stored.
CREATE TABLE IF NOT EXISTS weekend_attempts (
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  weekend_id     TEXT NOT NULL CHECK (weekend_id GLOB '[0-9][0-9][0-9][0-9]-W[0-9][0-9]'),
  twist          TEXT NOT NULL CHECK (twist IN ('pre_revealed_4max', 'no_repeat_line', 'blitz_120')),
  status         TEXT NOT NULL DEFAULT 'in_progress'
                 CHECK (status IN ('in_progress', 'solved', 'failed', 'gave_up')),
  started_at     INTEGER NOT NULL,                 -- server unix ms, never reset
  deadline_at    INTEGER,                          -- blitz_120: min(started_at + 120000, weekend end); else weekend end
  finished_at    INTEGER,
  solve_ms       INTEGER CHECK (solve_ms IS NULL OR solve_ms >= 0),
  guesses_count  INTEGER NOT NULL DEFAULT 0 CHECK (guesses_count >= 0),
  guesses_json   TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(guesses_json) AND json_type(guesses_json) = 'array'),
  reward_base    INTEGER NOT NULL DEFAULT 0 CHECK (reward_base IN (0, 20)),  -- 20 only when solved; client clamps to the 100 cap
  coins_claimed_at INTEGER,
  PRIMARY KEY (user_id, weekend_id),
  CHECK (
    (status = 'in_progress' AND finished_at IS NULL AND solve_ms IS NULL AND reward_base = 0) OR
    (status = 'solved'      AND finished_at IS NOT NULL AND solve_ms IS NOT NULL AND reward_base = 20) OR
    (status IN ('failed', 'gave_up') AND finished_at IS NOT NULL AND solve_ms IS NULL AND reward_base = 0)
  ),
  CHECK (finished_at IS NULL OR finished_at >= started_at)
);
-- Global leaderboard: WHERE weekend_id = ? AND status = 'solved' ORDER BY solve_ms, guesses_count, finished_at
CREATE INDEX IF NOT EXISTS ix_weekend_lb
  ON weekend_attempts(weekend_id, solve_ms, guesses_count, finished_at) WHERE status = 'solved';

-- Nine Lock · Coin gift codes (redeemed in Settings) — SQLite migration
-- Additive + idempotent (IF NOT EXISTS only; no ALTER TABLE), same pattern as the
-- Weekly Friends Leaderboard block. Append to server/db/schema.sql; migrateSocialDb()
-- runs schemaSql() on every boot, so existing production DBs get the new tables.
-- Timestamps are INTEGER epoch milliseconds (same as users.created_at).

CREATE TABLE IF NOT EXISTS gift_codes (
  code            TEXT PRIMARY KEY,                 -- normalized: uppercase, no spaces/dashes
  coins           INTEGER NOT NULL CHECK (coins BETWEEN 1 AND 5000),
  kind            TEXT NOT NULL CHECK (kind IN ('single', 'multi')),
  max_redemptions INTEGER NOT NULL CHECK (max_redemptions >= 1),
  redeemed_count  INTEGER NOT NULL DEFAULT 0 CHECK (redeemed_count >= 0),
  expires_at      INTEGER,                          -- NULL = never expires; expired when now >= expires_at
  note            TEXT CHECK (note IS NULL OR length(note) <= 200),
  created_at      INTEGER NOT NULL,
  disabled        INTEGER NOT NULL DEFAULT 0 CHECK (disabled IN (0, 1)),
  CHECK (kind <> 'single' OR max_redemptions = 1),
  CHECK (redeemed_count <= max_redemptions)
);

-- Alphabet check kept out of SQL so the generator stays the single source of truth:
-- ^[A-HJ-NP-Z2-9]{8,12}$  (A-Z without I and O, digits 2-9; 32 symbols).

CREATE TABLE IF NOT EXISTS gift_code_redemptions (
  id          TEXT PRIMARY KEY,                     -- redemption_id returned to the client (UUID)
  code        TEXT NOT NULL REFERENCES gift_codes(code),
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  coins       INTEGER NOT NULL,                     -- snapshot of gift_codes.coins at redemption
  redeemed_at INTEGER NOT NULL,
  UNIQUE (code, user_id)                            -- one redemption per code per player
);

CREATE INDEX IF NOT EXISTS ix_gift_code_redemptions_user
  ON gift_code_redemptions(user_id, redeemed_at);

-- Nine Lock · Durable device-token cookie + ephemeral handle release (2026-12-31)
-- Additive + idempotent. Fresh installs get columns on CREATE TABLE users above;
-- existing production DBs get them via ensureColumn() in migrateSocialDb().
-- browser_kind NULL = pre-feature account (never auto-released).
-- ephemeral=1 marks client-detected temporary/in-app sessions eligible for release.
-- Index ix_users_ephemeral_release is created in migrateSocialDb() AFTER ensureColumn
-- so existing production DBs (CREATE TABLE IF NOT EXISTS) do not fail on boot.
