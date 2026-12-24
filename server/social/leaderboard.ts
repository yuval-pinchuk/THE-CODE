/**
 * Weekly Friends Leaderboard (GB-21).
 * Computed on read from match_stat_events (#111) + daily_attempts (#132).
 */
import type { SocialDb } from "../db/index.js";
import type { UserRow } from "./account.js";

const DAY_MS = 86_400_000;
const ROW_CAP = 50;

export type FriendsLeaderboardRow = {
  rank: number | null;
  userId: string;
  handle: string;
  avatar: unknown;
  wins: number | null;
  games: number | null;
  isMe: boolean;
  statsHidden: boolean;
};

export type FriendsLeaderboardResponse = {
  period: "weekly";
  weekStart: string;
  weekEnd: string;
  resetsInMs: number;
  rows: FriendsLeaderboardRow[];
  friendCount: number;
  viewerHasHandle: boolean;
};

type QueryRow = {
  user_id: string;
  handle: string | null;
  avatar_json: string | null;
  visible: number;
  wins: number | null;
  games: number | null;
  best_daily_ms: number | null;
};

const LEADERBOARD_SQL = `
WITH members(user_id) AS (
  SELECT :me
  UNION
  SELECT CASE WHEN requester_id = :me THEN addressee_id ELSE requester_id END
    FROM friendships
   WHERE status = 'accepted' AND (requester_id = :me OR addressee_id = :me)
),
eligible AS (
  SELECT m.user_id, u.handle, u.avatar_json,
         CASE WHEN m.user_id = :me OR COALESCE(p.stats_public, 1) = 1 THEN 1 ELSE 0 END AS visible
    FROM members m
    JOIN users u ON u.id = m.user_id
    LEFT JOIN user_privacy p ON p.user_id = m.user_id
   WHERE u.deleted_at IS NULL
     AND (m.user_id = :me OR u.handle IS NOT NULL)
     AND NOT EXISTS (SELECT 1 FROM blocks b
                      WHERE (b.blocker_id = :me AND b.blocked_id = m.user_id)
                         OR (b.blocker_id = m.user_id AND b.blocked_id = :me))
),
wk AS (
  SELECT e.user_id,
         SUM(CASE WHEN s.outcome = 'solved' AND (s.mode = 'computer' OR s.rank = 1) THEN 1 ELSE 0 END) AS wins,
         SUM(CASE WHEN s.outcome <> 'pending' THEN 1 ELSE 0 END) AS games
    FROM eligible e
    LEFT JOIN match_stat_events s
      ON s.user_id = e.user_id AND s.ended_at >= :ws AND s.ended_at < :we AND s.applied_at IS NOT NULL
   GROUP BY e.user_id
),
dl AS (
  SELECT e.user_id, MIN(d.solve_ms) AS best_daily_ms
    FROM eligible e
    JOIN daily_attempts d ON d.user_id = e.user_id
   WHERE d.status = 'solved' AND d.daily_date >= :wsd AND d.daily_date < :wed
   GROUP BY e.user_id
)
SELECT e.user_id, e.handle, e.avatar_json, e.visible,
       CASE WHEN e.visible = 1 THEN COALESCE(wk.wins, 0) END AS wins,
       CASE WHEN e.visible = 1 THEN COALESCE(wk.games, 0) END AS games,
       CASE WHEN e.visible = 1 THEN dl.best_daily_ms END AS best_daily_ms
  FROM eligible e
  LEFT JOIN wk ON wk.user_id = e.user_id
  LEFT JOIN dl ON dl.user_id = e.user_id
 ORDER BY e.visible DESC,
          CASE WHEN e.visible = 1 THEN COALESCE(wk.wins, 0) ELSE 0 END DESC,
          CASE WHEN e.visible = 1 THEN COALESCE(wk.games, 0) ELSE 0 END ASC,
          CASE WHEN e.visible = 1 THEN (dl.best_daily_ms IS NULL) ELSE 0 END ASC,
          CASE WHEN e.visible = 1 THEN dl.best_daily_ms END ASC,
          e.handle ASC
`;

/** Sunday 00:00:00 UTC → next Sunday 00:00:00 UTC containing `nowMs`. */
export function weeklyBoundsUtc(nowMs: number): {
  weekStartMs: number;
  weekEndMs: number;
  weekStartIso: string;
  weekEndIso: string;
  weekStartDate: string;
  weekEndDate: string;
} {
  const d = new Date(nowMs);
  const day = d.getUTCDay(); // 0 = Sunday
  const weekStartMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day);
  const weekEndMs = weekStartMs + 7 * DAY_MS;
  return {
    weekStartMs,
    weekEndMs,
    weekStartIso: new Date(weekStartMs).toISOString().replace(/\.\d{3}Z$/, "Z"),
    weekEndIso: new Date(weekEndMs).toISOString().replace(/\.\d{3}Z$/, "Z"),
    weekStartDate: utcYmd(weekStartMs),
    weekEndDate: utcYmd(weekEndMs),
  };
}

function utcYmd(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function parseAvatar(json: string | null): unknown {
  if (!json) return null;
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

function countAcceptedFriends(db: SocialDb, viewerId: string): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS n FROM friendships
        WHERE status = 'accepted' AND (requester_id = ? OR addressee_id = ?)`,
    )
    .get(viewerId, viewerId) as { n: number };
  return row.n;
}

/**
 * Build the weekly friends leaderboard for `viewer`.
 * Hidden-stats friends (`stats_public = 0`) appear last with null wins/games/rank —
 * actual figures are never returned in the payload (D1).
 */
export function getFriendsWeeklyLeaderboard(
  db: SocialDb,
  viewer: UserRow,
  nowMs = Date.now(),
): FriendsLeaderboardResponse {
  const bounds = weeklyBoundsUtc(nowMs);
  const raw = db
    .prepare(LEADERBOARD_SQL)
    .all({
      me: viewer.id,
      ws: bounds.weekStartMs,
      we: bounds.weekEndMs,
      wsd: bounds.weekStartDate,
      wed: bounds.weekEndDate,
    }) as QueryRow[];

  const shaped: FriendsLeaderboardRow[] = [];
  let nextRank = 1;
  for (const row of raw) {
    // Guests without a handle are never listed (including self for others' boards;
    // self without handle is omitted from rows — UI shows the pick-handle CTA).
    if (!row.handle) continue;
    const isMe = row.user_id === viewer.id;
    const statsHidden = row.visible !== 1 && !isMe;
    const avatar = parseAvatar(row.avatar_json);
    if (statsHidden) {
      shaped.push({
        rank: null,
        userId: row.user_id,
        handle: row.handle,
        avatar,
        wins: null,
        games: null,
        isMe: false,
        statsHidden: true,
      });
      continue;
    }
    shaped.push({
      rank: nextRank,
      userId: row.user_id,
      handle: row.handle,
      avatar,
      wins: row.wins ?? 0,
      games: row.games ?? 0,
      isMe,
      statsHidden: false,
    });
    nextRank += 1;
  }

  // Cap at 50 ranked/hidden rows, but always pin the viewer's own row if they fall outside.
  const selfRow = shaped.find((r) => r.isMe) ?? null;
  let rows = shaped.slice(0, ROW_CAP);
  if (selfRow && !rows.some((r) => r.isMe)) {
    rows = [...rows, selfRow];
  }

  return {
    period: "weekly",
    weekStart: bounds.weekStartIso,
    weekEnd: bounds.weekEndIso,
    resetsInMs: Math.max(0, bounds.weekEndMs - nowMs),
    rows,
    friendCount: countAcceptedFriends(db, viewer.id),
    viewerHasHandle: Boolean(viewer.handle),
  };
}

/** Exported for schema/query verification tests. */
export const WEEKLY_LEADERBOARD_SQL = LEADERBOARD_SQL;
