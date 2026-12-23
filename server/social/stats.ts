import type { SocialDb } from "../db/index.js";
import type { UserRow } from "./account.js";
import { findUserById } from "./account.js";
import {
  friendshipRelation,
  isBlockedEitherWay,
  type PublicProfileRelation,
} from "./friends.js";

export type StatsMode = "multiplayer" | "computer";
export type StatsOutcome = "pending" | "solved" | "unsolved" | "abandoned";
export type StatsDifficulty = "easy" | "medium" | "hard";

export type MatchStatsPayload = {
  mode: StatsMode;
  difficulty?: StatsDifficulty | null;
  outcome: StatsOutcome;
  guesses?: number | null;
  goldGuessMedals?: number;
  silverGuessMedals?: number;
  /** 1-based podium place (multiplayer solve order). Null when unsolved/abandoned/computer. */
  rank?: number | null;
  startedAt: number;
  endedAt?: number | null;
};

export type ModeStatsView = {
  games: number;
  solved: number;
  solveRate: number;
  currentStreak: number;
  bestStreak: number;
  avgGuesses: number | null;
  guessMedals: { gold: number; silver: number };
  computerWins: { easy: number; medium: number; hard: number };
};

type UserStatsRow = {
  user_id: string;
  mode: StatsMode;
  games: number;
  solved: number;
  guesses_solved: number;
  current_streak: number;
  best_streak: number;
  gold_guess_medals: number;
  silver_guess_medals: number;
  wins_easy: number;
  wins_medium: number;
  wins_hard: number;
  updated_at: number;
};

type PrivacyRow = {
  user_id: string;
  stats_public: number;
  all_current_streak: number;
  all_best_streak: number;
  updated_at: number;
};

function clampNonNeg(n: unknown, fallback = 0): number {
  if (typeof n !== "number" || !Number.isFinite(n)) return fallback;
  return Math.max(0, Math.floor(n));
}

export function ensurePrivacyRow(db: SocialDb, userId: string, now = Date.now()): PrivacyRow {
  db.prepare(
    `INSERT OR IGNORE INTO user_privacy(user_id, stats_public, all_current_streak, all_best_streak, updated_at)
     VALUES (?, 1, 0, 0, ?)`,
  ).run(userId, now);
  const row = db
    .prepare(`SELECT * FROM user_privacy WHERE user_id = ?`)
    .get(userId) as PrivacyRow | undefined;
  if (!row) throw new Error("user_privacy missing");
  return row;
}

function ensureStatsRow(db: SocialDb, userId: string, mode: StatsMode, now = Date.now()): UserStatsRow {
  db.prepare(
    `INSERT OR IGNORE INTO user_stats(
       user_id, mode, games, solved, guesses_solved, current_streak, best_streak,
       gold_guess_medals, silver_guess_medals, wins_easy, wins_medium, wins_hard, updated_at
     ) VALUES (?, ?, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ?)`,
  ).run(userId, mode, now);
  const row = db
    .prepare(`SELECT * FROM user_stats WHERE user_id = ? AND mode = ?`)
    .get(userId, mode) as UserStatsRow | undefined;
  if (!row) throw new Error("user_stats missing");
  return row;
}

function emptyModeView(): ModeStatsView {
  return {
    games: 0,
    solved: 0,
    solveRate: 0,
    currentStreak: 0,
    bestStreak: 0,
    avgGuesses: null,
    guessMedals: { gold: 0, silver: 0 },
    computerWins: { easy: 0, medium: 0, hard: 0 },
  };
}

function rowToModeView(row: UserStatsRow | null | undefined): ModeStatsView {
  if (!row) return emptyModeView();
  const games = row.games;
  const solved = row.solved;
  return {
    games,
    solved,
    solveRate: games > 0 ? Math.round((solved / games) * 100) : 0,
    currentStreak: row.current_streak,
    bestStreak: row.best_streak,
    avgGuesses:
      solved > 0 ? Math.round((row.guesses_solved / solved) * 10) / 10 : null,
    guessMedals: {
      gold: row.gold_guess_medals,
      silver: row.silver_guess_medals,
    },
    computerWins: {
      easy: row.wins_easy,
      medium: row.wins_medium,
      hard: row.wins_hard,
    },
  };
}

function sumModeViews(
  multiplayer: UserStatsRow,
  computer: UserStatsRow,
  privacy: PrivacyRow,
): ModeStatsView {
  const games = multiplayer.games + computer.games;
  const solved = multiplayer.solved + computer.solved;
  const guessesSolved = multiplayer.guesses_solved + computer.guesses_solved;
  return {
    games,
    solved,
    solveRate: games > 0 ? Math.round((solved / games) * 100) : 0,
    currentStreak: privacy.all_current_streak,
    bestStreak: privacy.all_best_streak,
    avgGuesses: solved > 0 ? Math.round((guessesSolved / solved) * 10) / 10 : null,
    guessMedals: {
      gold: multiplayer.gold_guess_medals + computer.gold_guess_medals,
      silver: multiplayer.silver_guess_medals + computer.silver_guess_medals,
    },
    computerWins: {
      easy: computer.wins_easy,
      medium: computer.wins_medium,
      hard: computer.wins_hard,
    },
  };
}

/**
 * Atomic idempotent recording. Updates aggregates only when the
 * (match_id, user_id) event row is newly inserted.
 */
export function recordMatchStats(
  db: SocialDb,
  matchId: string,
  userId: string,
  payload: MatchStatsPayload,
  now = Date.now(),
): { applied: boolean } {
  if (!matchId || matchId.length < 4 || matchId.length > 80) {
    return { applied: false };
  }
  if (!userId) return { applied: false };

  const mode = payload.mode;
  if (mode !== "multiplayer" && mode !== "computer") return { applied: false };

  const outcome = payload.outcome;
  if (
    outcome !== "pending" &&
    outcome !== "solved" &&
    outcome !== "unsolved" &&
    outcome !== "abandoned"
  ) {
    return { applied: false };
  }

  const difficulty =
    payload.difficulty === "easy" ||
    payload.difficulty === "medium" ||
    payload.difficulty === "hard"
      ? payload.difficulty
      : null;

  const guesses =
    payload.guesses == null ? null : clampNonNeg(payload.guesses);
  const gold = clampNonNeg(payload.goldGuessMedals);
  const silver = clampNonNeg(payload.silverGuessMedals);
  const rankRaw = payload.rank;
  const rank =
    typeof rankRaw === "number" && Number.isFinite(rankRaw) && Math.floor(rankRaw) >= 1
      ? Math.floor(rankRaw)
      : null;
  const startedAt = clampNonNeg(payload.startedAt, now);
  const endedAt =
    payload.endedAt == null ? now : clampNonNeg(payload.endedAt, now);

  const apply = db.transaction(() => {
    const insert = db
      .prepare(
        `INSERT INTO match_stat_events(
           match_id, user_id, mode, difficulty, outcome, guesses,
           gold_guess_medals, silver_guess_medals, rank, started_at, ended_at, applied_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(match_id, user_id) DO NOTHING`,
      )
      .run(
        matchId,
        userId,
        mode,
        difficulty,
        outcome,
        guesses,
        gold,
        silver,
        rank,
        startedAt,
        endedAt,
        now,
      );

    if (insert.changes !== 1) return false;

    // pending events are stored for idempotency but do not bump games.
    if (outcome === "pending") return true;

    ensurePrivacyRow(db, userId, now);
    ensureStatsRow(db, userId, mode, now);

    const solvedDelta = outcome === "solved" ? 1 : 0;
    const guessesSolvedDelta =
      outcome === "solved" && guesses != null ? guesses : 0;
    const streakDelta = outcome === "solved" ? 1 : 0;
    const resetStreak = outcome === "solved" ? 0 : 1;

    let winsEasy = 0;
    let winsMedium = 0;
    let winsHard = 0;
    if (outcome === "solved" && mode === "computer") {
      if (difficulty === "easy") winsEasy = 1;
      else if (difficulty === "medium") winsMedium = 1;
      else if (difficulty === "hard") winsHard = 1;
    }

    db.prepare(
      `UPDATE user_stats SET
         games = games + 1,
         solved = solved + ?,
         guesses_solved = guesses_solved + ?,
         current_streak = CASE WHEN ? = 1 THEN 0 ELSE current_streak + ? END,
         best_streak = CASE
           WHEN ? = 1 THEN best_streak
           ELSE MAX(best_streak, current_streak + ?)
         END,
         gold_guess_medals = gold_guess_medals + ?,
         silver_guess_medals = silver_guess_medals + ?,
         wins_easy = wins_easy + ?,
         wins_medium = wins_medium + ?,
         wins_hard = wins_hard + ?,
         updated_at = ?
       WHERE user_id = ? AND mode = ?`,
    ).run(
      solvedDelta,
      guessesSolvedDelta,
      resetStreak,
      streakDelta,
      resetStreak,
      streakDelta,
      gold,
      silver,
      winsEasy,
      winsMedium,
      winsHard,
      now,
      userId,
      mode,
    );

    db.prepare(
      `UPDATE user_privacy SET
         all_current_streak = CASE WHEN ? = 1 THEN 0 ELSE all_current_streak + ? END,
         all_best_streak = CASE
           WHEN ? = 1 THEN all_best_streak
           ELSE MAX(all_best_streak, all_current_streak + ?)
         END,
         updated_at = ?
       WHERE user_id = ?`,
    ).run(resetStreak, streakDelta, resetStreak, streakDelta, now, userId);

    return true;
  });

  return { applied: apply() };
}

export function getStatsBundle(db: SocialDb, userId: string) {
  const privacy = ensurePrivacyRow(db, userId);
  const mp = ensureStatsRow(db, userId, "multiplayer");
  const cp = ensureStatsRow(db, userId, "computer");
  return {
    all: sumModeViews(mp, cp, privacy),
    multiplayer: rowToModeView(mp),
    computer: rowToModeView(cp),
    statsPublic: privacy.stats_public === 1,
  };
}

export function setStatsPublic(
  db: SocialDb,
  userId: string,
  statsPublic: boolean,
  now = Date.now(),
): { statsPublic: boolean } {
  ensurePrivacyRow(db, userId, now);
  db.prepare(
    `UPDATE user_privacy SET stats_public = ?, updated_at = ? WHERE user_id = ?`,
  ).run(statsPublic ? 1 : 0, now, userId);
  return { statsPublic };
}

function areAcceptedFriends(db: SocialDb, a: string, b: string): boolean {
  const row = db
    .prepare(
      `SELECT 1 AS ok FROM friendships
       WHERE status = 'accepted'
         AND pair_a = min(?, ?) AND pair_b = max(?, ?)
       LIMIT 1`,
    )
    .get(a, b, a, b) as { ok: number } | undefined;
  return Boolean(row);
}

export type FriendStatsResult =
  | {
      ok: true;
      profile: {
        userId: string;
        displayName: string | null;
        handle: string | null;
        avatar: unknown | null;
        presence: "online" | "in_room" | "offline";
      };
      hidden: true;
    }
  | {
      ok: true;
      profile: {
        userId: string;
        displayName: string | null;
        handle: string | null;
        avatar: unknown | null;
        presence: "online" | "in_room" | "offline";
      };
      hidden: false;
      stats: {
        all: ModeStatsView;
        multiplayer: ModeStatsView;
        computer: ModeStatsView;
      };
    }
  | { ok: false; status: 403; code: "profile_unavailable"; message: string };

function parseAvatar(json: string | null): unknown | null {
  if (!json) return null;
  try {
    return JSON.parse(json) as unknown;
  } catch {
    return null;
  }
}

export type PublicProfileResult =
  | {
      ok: true;
      profile: {
        userId: string;
        handle: string | null;
        avatar: unknown | null;
      };
      relation: PublicProfileRelation;
      requestId?: string;
      statsHidden: true;
    }
  | {
      ok: true;
      profile: {
        userId: string;
        handle: string | null;
        avatar: unknown | null;
      };
      relation: PublicProfileRelation;
      requestId?: string;
      statsHidden: false;
      stats: {
        all: ModeStatsView;
        multiplayer: ModeStatsView;
        computer: ModeStatsView;
      };
    }
  | { ok: false; status: 403; code: "profile_unavailable"; message: string };

/**
 * Public player profile for the compact Player Profile Card (#131).
 * Privacy (`stats_public`) applies to everyone including friends (D1).
 * Hidden responses MUST omit the `stats` key entirely.
 */
export function getPublicProfile(
  db: SocialDb,
  me: UserRow,
  targetUserId: string,
): PublicProfileResult {
  if (!targetUserId || targetUserId === me.id) {
    return {
      ok: false,
      status: 403,
      code: "profile_unavailable",
      message: "הפרופיל לא זמין",
    };
  }
  if (isBlockedEitherWay(db, me.id, targetUserId)) {
    return {
      ok: false,
      status: 403,
      code: "profile_unavailable",
      message: "הפרופיל לא זמין",
    };
  }
  const target = findUserById(db, targetUserId);
  if (!target || target.deleted_at != null) {
    return {
      ok: false,
      status: 403,
      code: "profile_unavailable",
      message: "הפרופיל לא זמין",
    };
  }

  const { relation, requestId } = friendshipRelation(db, me.id, target.id);
  const profile = {
    userId: target.id,
    handle: target.handle,
    avatar: parseAvatar(target.avatar_json),
  };

  const privacy = ensurePrivacyRow(db, target.id);
  if (privacy.stats_public !== 1) {
    return {
      ok: true,
      profile,
      relation,
      ...(relation === "incoming" && requestId ? { requestId } : {}),
      statsHidden: true,
    };
  }

  const bundle = getStatsBundle(db, target.id);
  return {
    ok: true,
    profile,
    relation,
    ...(relation === "incoming" && requestId ? { requestId } : {}),
    statsHidden: false,
    stats: {
      all: bundle.all,
      multiplayer: bundle.multiplayer,
      computer: bundle.computer,
    },
  };
}

/** Idempotent boot backfill so every active user has a privacy row (D6). */
export function backfillUserPrivacyRows(db: SocialDb): void {
  db.prepare(
    `INSERT OR IGNORE INTO user_privacy (user_id, stats_public, all_current_streak, all_best_streak, updated_at)
     SELECT id, 1, 0, 0, CAST(strftime('%s','now') AS INTEGER) * 1000
     FROM users WHERE deleted_at IS NULL`,
  ).run();
}

export function getFriendStats(
  db: SocialDb,
  me: UserRow,
  friendId: string,
  presenceOf: (userId: string, hidePresence: boolean) => "online" | "in_room" | "offline",
): FriendStatsResult {
  if (!friendId || friendId === me.id) {
    return {
      ok: false,
      status: 403,
      code: "profile_unavailable",
      message: "הפרופיל לא זמין",
    };
  }
  if (isBlockedEitherWay(db, me.id, friendId) || !areAcceptedFriends(db, me.id, friendId)) {
    return {
      ok: false,
      status: 403,
      code: "profile_unavailable",
      message: "הפרופיל לא זמין",
    };
  }
  const friend = findUserById(db, friendId);
  if (!friend || friend.deleted_at != null) {
    return {
      ok: false,
      status: 403,
      code: "profile_unavailable",
      message: "הפרופיל לא זמין",
    };
  }

  const profile = {
    userId: friend.id,
    displayName: friend.display_name,
    handle: friend.handle,
    avatar: parseAvatar(friend.avatar_json),
    presence: presenceOf(friend.id, friend.hide_presence === 1),
  };

  const privacy = ensurePrivacyRow(db, friend.id);
  if (privacy.stats_public !== 1) {
    return { ok: true, profile, hidden: true };
  }

  const bundle = getStatsBundle(db, friend.id);
  return {
    ok: true,
    profile,
    hidden: false,
    stats: {
      all: bundle.all,
      multiplayer: bundle.multiplayer,
      computer: bundle.computer,
    },
  };
}

export function validateComputerMatchBody(body: unknown): {
  ok: true;
  matchId: string;
  difficulty: StatsDifficulty;
  outcome: "solved" | "unsolved" | "abandoned";
  guesses: number;
  goldGuessMedals: number;
  silverGuessMedals: number;
} | { ok: false; status: number; code: string } {
  if (!body || typeof body !== "object") {
    return { ok: false, status: 400, code: "invalid" };
  }
  const raw = body as Record<string, unknown>;
  const matchId = typeof raw.matchId === "string" ? raw.matchId.trim() : "";
  if (!matchId || matchId.length < 4 || matchId.length > 80) {
    return { ok: false, status: 400, code: "invalid_match_id" };
  }
  const difficulty = raw.difficulty;
  if (difficulty !== "easy" && difficulty !== "medium" && difficulty !== "hard") {
    return { ok: false, status: 400, code: "invalid_difficulty" };
  }
  const outcome = raw.outcome;
  if (outcome !== "solved" && outcome !== "unsolved" && outcome !== "abandoned") {
    return { ok: false, status: 400, code: "invalid_outcome" };
  }
  if (typeof raw.guesses !== "number" || !Number.isFinite(raw.guesses) || raw.guesses < 0) {
    return { ok: false, status: 400, code: "invalid_guesses" };
  }
  if (
    typeof raw.goldGuessMedals !== "number" ||
    !Number.isFinite(raw.goldGuessMedals) ||
    raw.goldGuessMedals < 0 ||
    typeof raw.silverGuessMedals !== "number" ||
    !Number.isFinite(raw.silverGuessMedals) ||
    raw.silverGuessMedals < 0
  ) {
    return { ok: false, status: 400, code: "invalid_medals" };
  }
  const guesses = clampNonNeg(raw.guesses);
  const goldGuessMedals = clampNonNeg(raw.goldGuessMedals);
  const silverGuessMedals = clampNonNeg(raw.silverGuessMedals);
  return {
    ok: true,
    matchId,
    difficulty,
    outcome,
    guesses,
    goldGuessMedals,
    silverGuessMedals,
  };
}
