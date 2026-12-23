/**
 * Issue #112 — Achievements evaluation, ownership, and mark-seen.
 */
import type { SocialDb } from "../db/index.js";
import {
  ACHIEVEMENTS,
  ACHIEVEMENT_TOTAL,
  EXCLUSIVE_ITEMS,
  achievementDef,
  assertPurchasableItem,
  isExclusiveItemId,
  type AchievementId,
  type ExclusiveItemId,
} from "../../shared/achievements.js";
import { findUserById } from "./account.js";

export type AchievementProgressRow = {
  id: AchievementId;
  tier: 1 | 2 | 3;
  progress: number;
  target: number;
  unlocked: boolean;
  unlockedAt: number | null;
  seen: boolean;
  rewardItemId: ExclusiveItemId | null;
};

export type AchievementsMeResponse = {
  unlockedCount: number;
  total: number;
  achievements: AchievementProgressRow[];
  exclusiveItems: { id: ExclusiveItemId; unlocked: boolean }[];
};

export type NewlyUnlocked = {
  id: AchievementId;
  rewardItemId: ExclusiveItemId | null;
};

export type EvaluateResult = {
  newlyUnlocked: NewlyUnlocked[];
  unlockedCount: number;
};

type MetricSnapshot = {
  solved_total: number;
  mp_first_place_wins: number;
  gold_guess_medals_total: number;
  accepted_friends: number;
  computer_wins_hard: number;
  best_streak_all: number;
  solved_in_guesses_le_3: number;
  mp_games: number;
};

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

function readMetrics(db: SocialDb, userId: string): MetricSnapshot {
  const mp = db
    .prepare(
      `SELECT games, solved, gold_guess_medals, wins_hard
       FROM user_stats WHERE user_id = ? AND mode = 'multiplayer'`,
    )
    .get(userId) as
    | {
        games: number;
        solved: number;
        gold_guess_medals: number;
        wins_hard: number;
      }
    | undefined;
  const cp = db
    .prepare(
      `SELECT games, solved, gold_guess_medals, wins_hard
       FROM user_stats WHERE user_id = ? AND mode = 'computer'`,
    )
    .get(userId) as
    | {
        games: number;
        solved: number;
        gold_guess_medals: number;
        wins_hard: number;
      }
    | undefined;
  const privacy = db
    .prepare(`SELECT all_best_streak FROM user_privacy WHERE user_id = ?`)
    .get(userId) as { all_best_streak: number } | undefined;
  const quick = db
    .prepare(
      `SELECT COUNT(*) AS n FROM match_stat_events
       WHERE user_id = ? AND outcome = 'solved' AND guesses IS NOT NULL AND guesses <= 3`,
    )
    .get(userId) as { n: number };

  const mpGold = mp?.gold_guess_medals ?? 0;
  const cpGold = cp?.gold_guess_medals ?? 0;
  const firstPlaces = db
    .prepare(
      `SELECT COUNT(*) AS n FROM match_stat_events
       WHERE user_id = ?
         AND mode = 'multiplayer'
         AND outcome = 'solved'
         AND rank = 1`,
    )
    .get(userId) as { n: number };
  return {
    solved_total: (mp?.solved ?? 0) + (cp?.solved ?? 0),
    mp_first_place_wins: firstPlaces.n,
    gold_guess_medals_total: mpGold + cpGold,
    accepted_friends: friendsCount(db, userId),
    computer_wins_hard: cp?.wins_hard ?? 0,
    best_streak_all: privacy?.all_best_streak ?? 0,
    solved_in_guesses_le_3: quick.n > 0 ? 1 : 0,
    mp_games: mp?.games ?? 0,
  };
}

function metricValue(metrics: MetricSnapshot, metric: keyof MetricSnapshot): number {
  return metrics[metric] ?? 0;
}

function unlockedCountOf(db: SocialDb, userId: string): number {
  const row = db
    .prepare(`SELECT COUNT(*) AS n FROM user_achievements WHERE user_id = ?`)
    .get(userId) as { n: number };
  return row.n;
}

/**
 * Idempotent evaluation. Only rows actually inserted emit as newlyUnlocked.
 * silent=true (first-load backfill): sets seen_at so there is no banner storm.
 */
export function evaluateAchievements(
  db: SocialDb,
  userId: string,
  opts?: { silent?: boolean; now?: number },
): EvaluateResult {
  const now = opts?.now ?? Date.now();
  const silent = opts?.silent === true;
  const metrics = readMetrics(db, userId);
  const newlyUnlocked: NewlyUnlocked[] = [];

  const insert = db.prepare(
    `INSERT INTO user_achievements (user_id, achievement_id, unlocked_at, seen_at, reward_item_id)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (user_id, achievement_id) DO NOTHING`,
  );

  for (const def of ACHIEVEMENTS) {
    const progress = metricValue(metrics, def.metric);
    if (progress < def.target) continue;
    const seenAt = silent ? now : null;
    const result = insert.run(
      userId,
      def.id,
      now,
      seenAt,
      def.rewardItemId,
    );
    if (result.changes === 1) {
      newlyUnlocked.push({
        id: def.id,
        rewardItemId: def.rewardItemId,
      });
    }
  }

  return {
    newlyUnlocked,
    unlockedCount: unlockedCountOf(db, userId),
  };
}

export function getAchievementsMe(db: SocialDb, userId: string): AchievementsMeResponse {
  // Silent backfill for achievements already met by existing #111/#109 data.
  evaluateAchievements(db, userId, { silent: true });

  const metrics = readMetrics(db, userId);
  const rows = db
    .prepare(
      `SELECT achievement_id, unlocked_at, seen_at, reward_item_id
       FROM user_achievements WHERE user_id = ?`,
    )
    .all(userId) as {
    achievement_id: string;
    unlocked_at: number;
    seen_at: number | null;
    reward_item_id: string | null;
  }[];
  const byId = new Map(rows.map((r) => [r.achievement_id, r]));

  const achievements: AchievementProgressRow[] = ACHIEVEMENTS.map((def) => {
    const row = byId.get(def.id);
    const progress = Math.min(metricValue(metrics, def.metric), def.target);
    // Permanent: once unlocked, stay unlocked even if metric drops (e.g. unfriend).
    const unlocked = Boolean(row);
    return {
      id: def.id,
      tier: def.tier,
      progress: unlocked ? def.target : progress,
      target: def.target,
      unlocked,
      unlockedAt: row?.unlocked_at ?? null,
      seen: row ? row.seen_at != null : true,
      rewardItemId: def.rewardItemId,
    };
  });

  const exclusiveItems = EXCLUSIVE_ITEMS.map((item) => ({
    id: item.id,
    unlocked: rows.some((r) => r.reward_item_id === item.id),
  }));

  return {
    unlockedCount: rows.length,
    total: ACHIEVEMENT_TOTAL,
    achievements,
    exclusiveItems,
  };
}

export function markAchievementsSeen(
  db: SocialDb,
  userId: string,
  ids: string[],
  now = Date.now(),
): { ok: true } {
  const clean = ids.filter((id) => Boolean(achievementDef(id)));
  if (clean.length === 0) return { ok: true };
  const stmt = db.prepare(
    `UPDATE user_achievements
     SET seen_at = ?
     WHERE user_id = ? AND achievement_id = ? AND seen_at IS NULL`,
  );
  const tx = db.transaction(() => {
    for (const id of clean) stmt.run(now, userId, id);
  });
  tx();
  return { ok: true };
}

export function listUnseenAchievements(
  db: SocialDb,
  userId: string,
): NewlyUnlocked[] {
  const rows = db
    .prepare(
      `SELECT achievement_id, reward_item_id
       FROM user_achievements
       WHERE user_id = ? AND seen_at IS NULL
       ORDER BY unlocked_at ASC`,
    )
    .all(userId) as { achievement_id: string; reward_item_id: string | null }[];
  return rows.map((r) => ({
    id: r.achievement_id as AchievementId,
    rewardItemId: (r.reward_item_id as ExclusiveItemId | null) ?? null,
  }));
}

export function exclusiveOwnedIds(db: SocialDb, userId: string): ExclusiveItemId[] {
  const rows = db
    .prepare(
      `SELECT reward_item_id FROM user_achievements
       WHERE user_id = ? AND reward_item_id IS NOT NULL`,
    )
    .all(userId) as { reward_item_id: string }[];
  return rows
    .map((r) => r.reward_item_id)
    .filter((id): id is ExclusiveItemId => isExclusiveItemId(id));
}

/** Reject exclusive items for any coin purchase path. */
export function rejectExclusivePurchase(itemId: string): {
  ok: false;
  code: "exclusive_not_for_sale" | "unknown_item";
} | { ok: true } {
  if (!itemId || typeof itemId !== "string") {
    return { ok: false, code: "unknown_item" };
  }
  return assertPurchasableItem(itemId);
}

export function userHasHandle(db: SocialDb, userId: string): boolean {
  const user = findUserById(db, userId);
  return Boolean(user?.handle);
}

export { ACHIEVEMENT_TOTAL, isExclusiveItemId };
