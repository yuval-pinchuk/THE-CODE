-- Nine Lock · #112 Achievements & Exclusive Lock-Bot Unlockables (Phase 4B)
-- Incremental DDL on top of #109 (/workspace/handoffs/social-db-friends/schema.sql),
-- #110 (/workspace/handoffs/dm-room-invites/schema.sql) and #111 (/workspace/handoffs/profile-stats/schema.sql).
-- Run #109, #110, #111, then this file. Same connection pragmas:
--   PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
-- Tested on SQLite 3.46.1.
PRAGMA foreign_keys = ON;

-- One row per unlocked achievement per user. Progress is NOT stored here:
-- it is computed on read from #111 user_stats / user_privacy / match_stat_events and #109 friendships.
-- The achievement catalog (ids, targets, rewards) lives in code: see achievements.json.
CREATE TABLE IF NOT EXISTS user_achievements (
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  achievement_id  TEXT NOT NULL CHECK (achievement_id IN (
                    'first_solve','first_mp_win','social_5','hard_ai_win',
                    'streak_5','quick_solve','mp_10_games','gold_10',
                    'solve_50','solve_100')),
  unlocked_at     INTEGER NOT NULL,                 -- unix ms, set once by the server
  seen_at         INTEGER,                          -- unix ms when the unlock banner was shown/dismissed; NULL = pending banner
  reward_item_id  TEXT CHECK (reward_item_id IS NULL OR reward_item_id IN (
                    'glasses_monocle_gold','hat_laurel','finish_obsidian_gold')),
  PRIMARY KEY (user_id, achievement_id)
);
CREATE INDEX IF NOT EXISTS ix_ua_unseen ON user_achievements(user_id) WHERE seen_at IS NULL;

-- Idempotent unlock (safe to call after every stats write, on reconnect, and on retroactive settlement):
--   INSERT INTO user_achievements (user_id, achievement_id, unlocked_at, reward_item_id)
--   VALUES (?, ?, ?, ?) ON CONFLICT (user_id, achievement_id) DO NOTHING;
-- Only rows actually inserted (changes() = 1) emit socket "achievement:unlocked".

-- Exclusive ownership is derived, never duplicated:
--   SELECT reward_item_id FROM user_achievements WHERE user_id = ? AND reward_item_id IS NOT NULL;
-- The shop/purchase path must reject any item id in the exclusive set (not purchasable with coins).

-- Progress sources (computed, read-only) — synced with #111 guess medals:
--   first_solve, solve_50, solve_100 : SUM(user_stats.solved) over both modes
--   first_mp_win                     : COUNT match_stat_events WHERE mode='multiplayer' AND outcome='solved' AND rank=1
--   gold_10                          : SUM(user_stats.gold_guess_medals) over both modes (>= 50)
--   hard_ai_win                      : user_stats.wins_hard WHERE mode='computer'
--   mp_10_games                      : user_stats.games WHERE mode='multiplayer' (abandoned counted as in #111)
--   streak_5                         : user_privacy.all_best_streak (best streak across both modes)
--   quick_solve                      : EXISTS match_stat_events WHERE outcome='solved' AND guesses <= 3
--   social_5                         : COUNT accepted friendships of the user (#109)
