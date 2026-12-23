/**
 * Issue #112 — Achievements catalog & exclusive Lock-Bot items.
 * Progress is computed from #111 user_stats / match_stat_events and #109 friendships.
 *
 * Product override (#111): gold_10 uses SUM(gold_guess_medals) across both modes ≥ 50
 * (guess medals, not podium medals). first_mp_win uses multiplayer 1st-place finishes (rank = 1).
 */

export const ACHIEVEMENT_IDS = [
  "first_solve",
  "first_mp_win",
  "social_5",
  "hard_ai_win",
  "streak_5",
  "quick_solve",
  "mp_10_games",
  "gold_10",
  "solve_50",
  "solve_100",
] as const;

export type AchievementId = (typeof ACHIEVEMENT_IDS)[number];

export const EXCLUSIVE_ITEM_IDS = [
  "glasses_monocle_gold",
  "hat_laurel",
  "finish_obsidian_gold",
] as const;

export type ExclusiveItemId = (typeof EXCLUSIVE_ITEM_IDS)[number];

export type AchievementMetric =
  | "solved_total"
  | "mp_first_place_wins"
  | "gold_guess_medals_total"
  | "accepted_friends"
  | "computer_wins_hard"
  | "best_streak_all"
  | "solved_in_guesses_le_3"
  | "mp_games";

export type AchievementDef = {
  id: AchievementId;
  tier: 1 | 2 | 3;
  metric: AchievementMetric;
  target: number;
  rewardItemId: ExclusiveItemId | null;
  he: { title: string; desc: string };
  en: { title: string; desc: string };
};

export type ExclusiveItemDef = {
  id: ExclusiveItemId;
  slot: "hat" | "glasses" | "finish";
  unlockedBy: AchievementId;
  hidesShackle?: boolean;
  replacesBody?: boolean;
  he: string;
  en: string;
};

export const EXCLUSIVE_ITEMS: readonly ExclusiveItemDef[] = [
  {
    id: "glasses_monocle_gold",
    slot: "glasses",
    unlockedBy: "social_5",
    he: "מונוקל מוזהב",
    en: "Golden Monocle",
  },
  {
    id: "hat_laurel",
    slot: "hat",
    unlockedBy: "hard_ai_win",
    hidesShackle: true,
    he: "זר דפנה מוזהב",
    en: "Golden Laurel Crown",
  },
  {
    id: "finish_obsidian_gold",
    slot: "finish",
    unlockedBy: "solve_100",
    replacesBody: true,
    he: "אובסידיאן וזהב",
    en: "Obsidian Gold",
  },
] as const;

export const ACHIEVEMENTS: readonly AchievementDef[] = [
  {
    id: "first_solve",
    tier: 1,
    metric: "solved_total",
    target: 1,
    rewardItemId: null,
    he: { title: "פיצוח ראשון", desc: "פותרים קוד בפעם הראשונה" },
    en: { title: "First Crack", desc: "Solve a code for the first time" },
  },
  {
    id: "first_mp_win",
    tier: 1,
    metric: "mp_first_place_wins",
    target: 1,
    rewardItemId: null,
    he: {
      title: "מקום ראשון",
      desc: "זוכים במדליית זהב ראשונה במולטיפלייר",
    },
    en: {
      title: "First Place",
      desc: "Win a first multiplayer gold medal",
    },
  },
  {
    id: "social_5",
    tier: 1,
    metric: "accepted_friends",
    target: 5,
    rewardItemId: "glasses_monocle_gold",
    he: { title: "חבורה סודית", desc: "מוסיפים 5 חברים מאושרים" },
    en: { title: "Secret Circle", desc: "Have 5 accepted friends" },
  },
  {
    id: "hard_ai_win",
    tier: 1,
    metric: "computer_wins_hard",
    target: 1,
    rewardItemId: "hat_laurel",
    he: { title: "אלופי המחשב", desc: "מנצחים את המחשב ברמה קשה" },
    en: { title: "Computer Champions", desc: "Beat the computer on Hard" },
  },
  {
    id: "streak_5",
    tier: 2,
    metric: "best_streak_all",
    target: 5,
    rewardItemId: null,
    he: { title: "על הגל", desc: "פותרים 5 קודים ברצף" },
    en: { title: "On a Roll", desc: "Solve 5 codes in a row" },
  },
  {
    id: "quick_solve",
    tier: 2,
    metric: "solved_in_guesses_le_3",
    target: 1,
    rewardItemId: null,
    he: { title: "בזק", desc: "פותרים קוד ב-3 ניחושים או פחות" },
    en: { title: "Lightning", desc: "Solve a code in 3 guesses or fewer" },
  },
  {
    id: "mp_10_games",
    tier: 2,
    metric: "mp_games",
    target: 10,
    rewardItemId: null,
    he: { title: "שחקני צוות", desc: "משחקים 10 משחקי מולטיפלייר" },
    en: { title: "Team Players", desc: "Play 10 multiplayer games" },
  },
  {
    // #111 product override: guess medals (not podium), target 50 across both modes.
    id: "gold_10",
    tier: 2,
    metric: "gold_guess_medals_total",
    target: 50,
    rewardItemId: null,
    he: { title: "אוספי זהב", desc: "אוספים 50 מדליות זהב בניחושים" },
    en: { title: "Gold Collectors", desc: "Collect 50 gold guess medals" },
  },
  {
    id: "solve_50",
    tier: 3,
    metric: "solved_total",
    target: 50,
    rewardItemId: null,
    he: { title: "מפצחים ותיקים", desc: "פותרים 50 קודים" },
    en: { title: "Veteran Crackers", desc: "Solve 50 codes" },
  },
  {
    id: "solve_100",
    tier: 3,
    metric: "solved_total",
    target: 100,
    rewardItemId: "finish_obsidian_gold",
    he: { title: "אגדת Nine Lock", desc: "פותרים 100 קודים" },
    en: { title: "Nine Lock Legend", desc: "Solve 100 codes" },
  },
] as const;

export const ACHIEVEMENT_TOTAL = ACHIEVEMENTS.length;

const ACHIEVEMENT_BY_ID = new Map(ACHIEVEMENTS.map((a) => [a.id, a]));
const EXCLUSIVE_BY_ID = new Map(EXCLUSIVE_ITEMS.map((i) => [i.id, i]));
const EXCLUSIVE_SET = new Set<string>(EXCLUSIVE_ITEM_IDS);

export function achievementDef(id: string): AchievementDef | undefined {
  return ACHIEVEMENT_BY_ID.get(id as AchievementId);
}

export function exclusiveItemDef(id: string): ExclusiveItemDef | undefined {
  return EXCLUSIVE_BY_ID.get(id as ExclusiveItemId);
}

export function isExclusiveItemId(id: string): boolean {
  return EXCLUSIVE_SET.has(id);
}

/** Server purchase path must reject these — never deduct coins. */
export function assertPurchasableItem(itemId: string): {
  ok: true;
} | {
  ok: false;
  code: "exclusive_not_for_sale" | "unknown_item";
} {
  if (isExclusiveItemId(itemId)) {
    return { ok: false, code: "exclusive_not_for_sale" };
  }
  return { ok: true };
}
