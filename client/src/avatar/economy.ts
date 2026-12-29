import type { Difficulty } from "@shared/types";
import { STARTER_ITEM_IDS, equipSlot, shopItem, type AvatarConfig, type ShopSlot } from "../../../shared/avatar";
import {
  DEFAULT_FX_ID,
  DEFAULT_THEME_ID,
  STICKER_PACK_ID,
  cosmeticItem,
  isFxId,
  isThemeId,
  type FxId,
  type ThemeId,
} from "../../../shared/cosmetics";

export const AVATAR_STORAGE_KEY = "ofiny_avatar_v1";
export const ECONOMY_STORAGE_KEY = "ofiny_economy_v1";
export const VS_COMPUTER_DAILY_CAP = 100;
export const DAILY_REWARD_BASE = 15;
export const WEEKEND_REWARD_BASE = 20;

export interface EconomyState {
  v: 1;
  coins: number;
  ownedItemIds: string[];
  dailyVsComputerDate: string | null;
  dailyVsComputerEarned: number;
  lastAwardedRoundId: string | null;
  /** Coins actually added for lastAwardedRoundId, so the results pill stays stable. */
  lastAwardedCoins: number | null;
  lastAwardCapped: boolean;
  /** Round ids that already received coins (results or pending settlement). */
  settledRoundIds?: string[];
  /** Equipped board theme (Wave 2). Defaults to Classic. */
  equippedThemeId?: ThemeId;
  /** Equipped victory FX (Wave 2). Defaults to Classic. */
  equippedFxId?: FxId;
  /**
   * Gift-code redemption ids already credited locally (keep last 50).
   * Gift coins do NOT touch dailyVsComputerEarned.
   */
  appliedGiftRedemptionIds?: string[];
}

export type RewardKind = "none" | "plus" | "plus-cap" | "cap" | "zero";

export interface RewardView {
  roundId: string | null;
  uncapped: number;
  awarded: number;
  capped: boolean;
  duplicate: boolean;
  kind: RewardKind;
}

export interface RewardInput {
  vsComputer: boolean;
  difficulty: Difficulty | null;
  results: {
    roundId: string;
    entries: { playerId: string; solveOrder: number | null; forfeited?: boolean }[];
  } | null;
  players: { id: string; isBot?: boolean; resultsForfeited?: boolean }[];
  playerId: string;
}

const SETTLED_ROUND_CAP = 80;
const GIFT_REDEMPTION_CAP = 50;

export function defaultEconomy(): EconomyState {
  return {
    v: 1,
    coins: 0,
    ownedItemIds: [...STARTER_ITEM_IDS],
    dailyVsComputerDate: null,
    dailyVsComputerEarned: 0,
    lastAwardedRoundId: null,
    lastAwardedCoins: null,
    lastAwardCapped: false,
    settledRoundIds: [],
    equippedThemeId: DEFAULT_THEME_ID,
    equippedFxId: DEFAULT_FX_ID,
    appliedGiftRedemptionIds: [],
  };
}

export function ownsCosmetic(economy: EconomyState, itemId: string): boolean {
  const item = cosmeticItem(itemId);
  if (!item) return false;
  if (item.price === 0) return true;
  return economy.ownedItemIds.includes(itemId);
}

export function resolveEquippedThemeId(economy: EconomyState): ThemeId {
  const id = economy.equippedThemeId;
  if (isThemeId(id) && ownsCosmetic(economy, id)) return id;
  return DEFAULT_THEME_ID;
}

export function resolveEquippedFxId(economy: EconomyState): FxId {
  const id = economy.equippedFxId;
  if (isFxId(id) && ownsCosmetic(economy, id)) return id;
  return DEFAULT_FX_ID;
}

export interface CosmeticPurchaseResult {
  ok: boolean;
  economy: EconomyState;
  code?: "unknown_item" | "not_enough";
}

/** Buy (if needed) and equip a theme, FX, or sticker pack. Atomic coin debit. */
export function purchaseCosmetic(economy: EconomyState, itemId: string): CosmeticPurchaseResult {
  const item = cosmeticItem(itemId);
  if (!item) return { ok: false, economy, code: "unknown_item" };
  const already = ownsCosmetic(economy, itemId);
  if (!already && economy.coins < item.price) {
    return { ok: false, economy, code: "not_enough" };
  }
  let next: EconomyState = already
    ? { ...economy }
    : {
        ...economy,
        coins: economy.coins - item.price,
        ownedItemIds: economy.ownedItemIds.includes(itemId)
          ? economy.ownedItemIds
          : [...economy.ownedItemIds, itemId],
      };
  if (item.kind === "theme" && isThemeId(item.id)) {
    next = { ...next, equippedThemeId: item.id };
  } else if (item.kind === "fx" && isFxId(item.id)) {
    next = { ...next, equippedFxId: item.id };
  } else if (item.kind === "sticker_pack") {
    // Pack unlock only — no equipped field.
    if (!next.ownedItemIds.includes(STICKER_PACK_ID)) {
      next = { ...next, ownedItemIds: [...next.ownedItemIds, STICKER_PACK_ID] };
    }
  }
  return { ok: true, economy: next };
}

export function equipCosmetic(economy: EconomyState, itemId: string): CosmeticPurchaseResult {
  const item = cosmeticItem(itemId);
  if (!item) return { ok: false, economy, code: "unknown_item" };
  if (!ownsCosmetic(economy, itemId)) return { ok: false, economy, code: "not_enough" };
  if (item.kind === "theme" && isThemeId(item.id)) {
    return { ok: true, economy: { ...economy, equippedThemeId: item.id } };
  }
  if (item.kind === "fx" && isFxId(item.id)) {
    return { ok: true, economy: { ...economy, equippedFxId: item.id } };
  }
  return { ok: true, economy };
}

function rememberSettledRound(economy: EconomyState, roundId: string): string[] {
  const prev = economy.settledRoundIds ?? [];
  if (prev.includes(roundId)) return prev;
  const next = [...prev, roundId];
  if (next.length > SETTLED_ROUND_CAP) return next.slice(next.length - SETTLED_ROUND_CAP);
  return next;
}

function alreadySettled(economy: EconomyState, roundId: string): boolean {
  if (economy.lastAwardedRoundId === roundId) return true;
  return (economy.settledRoundIds ?? []).includes(roundId);
}

/** Idempotent credit from a server pending settlement (by roundId). */
export function applySettlementCoins(
  economy: EconomyState,
  roundId: string,
  coins: number,
): EconomyState {
  if (!roundId || coins <= 0) return economy;
  if (alreadySettled(economy, roundId)) return economy;
  return {
    ...economy,
    v: 1,
    coins: economy.coins + coins,
    lastAwardedRoundId: roundId,
    lastAwardedCoins: coins,
    lastAwardCapped: false,
    settledRoundIds: rememberSettledRound(economy, roundId),
  };
}

/**
 * Idempotent gift-code credit. Does not touch the Vs Computer daily cap bucket
 * or settlement/award round tracking.
 */
export function applyGiftCodeCoins(
  economy: EconomyState,
  redemptionId: string,
  coins: number,
): EconomyState {
  if (!redemptionId || coins <= 0) return economy;
  const prev = economy.appliedGiftRedemptionIds ?? [];
  if (prev.includes(redemptionId)) return economy;
  const nextIds = [...prev, redemptionId];
  return {
    ...economy,
    v: 1,
    coins: economy.coins + Math.floor(coins),
    appliedGiftRedemptionIds:
      nextIds.length > GIFT_REDEMPTION_CAP
        ? nextIds.slice(nextIds.length - GIFT_REDEMPTION_CAP)
        : nextIds,
  };
}

export function giftRedemptionApplied(
  economy: EconomyState,
  redemptionId: string,
): boolean {
  return (economy.appliedGiftRedemptionIds ?? []).includes(redemptionId);
}

export function localDateString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function formatPrice(amount: number): string {
  return Math.max(0, Math.floor(amount)).toLocaleString("en-US");
}

/** Same calendar day, or a clock moved backwards, keeps the stored earnings. A later local date resets. */
export function vsBucket(economy: EconomyState, today: string): { date: string; earned: number } {
  const stored = economy.dailyVsComputerDate;
  if (!stored || !/^\d{4}-\d{2}-\d{2}$/.test(stored) || stored < today) {
    return { date: today, earned: 0 };
  }
  const earned = Number.isFinite(economy.dailyVsComputerEarned)
    ? Math.max(0, Math.min(VS_COMPUTER_DAILY_CAP, Math.floor(economy.dailyVsComputerEarned)))
    : 0;
  return { date: stored, earned };
}

export function toRewardInput(
  state: {
    vsComputer: boolean;
    difficulty: Difficulty | null;
    phase?: string;
    roundId?: string | null;
    results?: RewardInput["results"];
    players: (RewardInput["players"][number] & { hasSolved?: boolean })[];
  },
  playerId: string,
): RewardInput {
  let results = state.results ?? null;
  // Vs-computer keeps phase "playing" with results null until RoundResults — synthesize so
  // Leave/Restart (and the celebration preview) still pay when only one side has solved.
  if (
    !results &&
    state.vsComputer &&
    state.phase === "playing" &&
    state.roundId
  ) {
    const me = state.players.find((p) => p.id === playerId);
    const bot = state.players.find((p) => p.isBot);
    if (me?.hasSolved === true && !bot?.hasSolved) {
      results = {
        roundId: state.roundId,
        entries: [
          { playerId, solveOrder: 1 },
          ...(bot ? [{ playerId: bot.id, solveOrder: null }] : []),
        ],
      };
    } else if (bot?.hasSolved === true && !me?.hasSolved) {
      results = {
        roundId: state.roundId,
        entries: [
          { playerId: bot.id, solveOrder: 1 },
          { playerId, solveOrder: null },
        ],
      };
    }
  }
  return {
    vsComputer: state.vsComputer,
    difficulty: state.difficulty,
    results,
    players: state.players,
    playerId,
  };
}

function kindOf(hasResults: boolean, awarded: number, capped: boolean): RewardKind {
  if (!hasResults) return "none";
  if (awarded > 0 && capped) return "plus-cap";
  if (awarded > 0) return "plus";
  if (capped) return "cap";
  return "zero";
}

export function uncappedReward(input: RewardInput): number {
  if (!input.results) return 0;
  if (input.vsComputer) return vsComputerReward(input);
  return multiplayerReward(input);
}

function vsComputerReward(input: RewardInput): number {
  const results = input.results;
  if (!results) return 0;
  const mine = results.entries.find((entry) => entry.playerId === input.playerId);
  const bot = input.players.find((player) => player.isBot);
  const botEntry = bot ? results.entries.find((entry) => entry.playerId === bot.id) : undefined;
  const playerOrder = mine?.solveOrder ?? null;
  const botOrder = botEntry?.solveOrder ?? null;
  if (playerOrder === 1) {
    if (input.difficulty === "easy") return 15;
    if (input.difficulty === "hard") return 25;
    return 20;
  }
  if (botOrder != null && playerOrder == null) return 5;
  if (botOrder != null && playerOrder != null && botOrder < playerOrder) return 10;
  return 0;
}

function multiplayerReward(input: RewardInput): number {
  const results = input.results;
  if (!results) return 0;
  if (!results.entries.some((entry) => entry.solveOrder != null)) return 0;
  const me = input.players.find((player) => player.id === input.playerId);
  if (me?.resultsForfeited) return 0;
  const mine = results.entries.find((entry) => entry.playerId === input.playerId);
  if (!mine || mine.forfeited) return 0;
  const order = mine.solveOrder;
  if (order == null) return 10;
  if (order === 1) return 30;
  if (order === 2) return 25;
  if (order === 3) return 20;
  return 15;
}

function viewFromStored(economy: EconomyState, roundId: string): RewardView {
  const awarded = economy.lastAwardedCoins ?? 0;
  const capped = economy.lastAwardCapped;
  return {
    roundId,
    uncapped: awarded,
    awarded,
    capped,
    duplicate: true,
    kind: kindOf(true, awarded, capped),
  };
}

export function computeReward(input: RewardInput, economy: EconomyState, today: string): RewardView {
  if (!input.results) {
    return { roundId: null, uncapped: 0, awarded: 0, capped: false, duplicate: false, kind: "none" };
  }
  const uncapped = uncappedReward(input);
  let awarded = uncapped;
  let capped = false;
  if (input.vsComputer) {
    const bucket = vsBucket(economy, today);
    const room = Math.max(0, VS_COMPUTER_DAILY_CAP - bucket.earned);
    awarded = Math.min(uncapped, room);
    capped = awarded < uncapped;
  }
  return {
    roundId: input.results.roundId,
    uncapped,
    awarded,
    capped,
    duplicate: false,
    kind: kindOf(true, awarded, capped),
  };
}

/** Display for a results screen. Repeating a round uses the stored award, not a second clamp. */
export function describeReward(input: RewardInput, economy: EconomyState, today: string): RewardView {
  if (
    input.results &&
    economy.lastAwardedRoundId === input.results.roundId &&
    economy.lastAwardedCoins != null
  ) {
    const uncapped = uncappedReward(input);
    const prevAwarded = economy.lastAwardedCoins;
    if (uncapped <= prevAwarded) {
      return viewFromStored(economy, input.results.roundId);
    }
    // Continue-and-solve upgrade: preview the full round total before/after the delta commits.
    const deltaUncapped = uncapped - prevAwarded;
    let delta = deltaUncapped;
    let capped = false;
    if (input.vsComputer) {
      const bucket = vsBucket(economy, today);
      delta = Math.min(deltaUncapped, Math.max(0, VS_COMPUTER_DAILY_CAP - bucket.earned));
      capped = delta < deltaUncapped;
    }
    const awarded = prevAwarded + delta;
    return {
      roundId: input.results.roundId,
      uncapped,
      awarded,
      capped,
      duplicate: true,
      kind: kindOf(true, awarded, capped),
    };
  }
  return computeReward(input, economy, today);
}

/** Add coins once per roundId, or the upgrade delta when the same round later pays more. */
export function applyReward(economy: EconomyState, input: RewardInput, today: string): EconomyState {
  if (!input.results) return economy;
  if (economy.lastAwardedRoundId === input.results.roundId) {
    const uncapped = uncappedReward(input);
    const prevAwarded = economy.lastAwardedCoins ?? 0;
    if (uncapped <= prevAwarded) return economy;
    const deltaUncapped = uncapped - prevAwarded;
    let delta = deltaUncapped;
    let capped = false;
    let bucket = vsBucket(economy, today);
    if (input.vsComputer) {
      delta = Math.min(deltaUncapped, Math.max(0, VS_COMPUTER_DAILY_CAP - bucket.earned));
      capped = delta < deltaUncapped;
    }
    if (delta === 0 && capped === economy.lastAwardCapped) return economy;
    const next: EconomyState = {
      ...economy,
      v: 1,
      coins: economy.coins + delta,
      lastAwardedCoins: prevAwarded + delta,
      lastAwardCapped: capped,
    };
    if (input.vsComputer) {
      next.dailyVsComputerDate = bucket.date;
      next.dailyVsComputerEarned = bucket.earned + delta;
    }
    return next;
  }
  if (alreadySettled(economy, input.results.roundId) && economy.lastAwardedRoundId !== input.results.roundId) {
    return economy;
  }
  const view = computeReward(input, economy, today);
  const next: EconomyState = {
    ...economy,
    v: 1,
    coins: economy.coins + view.awarded,
    lastAwardedRoundId: input.results.roundId,
    lastAwardedCoins: view.awarded,
    lastAwardCapped: view.capped,
    settledRoundIds: rememberSettledRound(economy, input.results.roundId),
  };
  if (input.vsComputer) {
    const bucket = vsBucket(economy, today);
    next.dailyVsComputerDate = bucket.date;
    next.dailyVsComputerEarned = bucket.earned + view.awarded;
  }
  return next;
}

/**
 * Credit the daily-challenge solve once per UTC dailyDate.
 * Uses the same vs-computer daily cap bucket; roundId is `daily:${dailyDate}`.
 */
export function applyDailyChallengeReward(
  economy: EconomyState,
  dailyDate: string,
  rewardBase: number,
  todayLocal: string,
): ChallengeRewardResult {
  return applyCappedChallengeReward(economy, `daily:${dailyDate}`, rewardBase, todayLocal);
}

/**
 * Credit the weekend-challenge solve once per weekendId (`YYYY-Www`).
 * Shares the vs-computer daily cap bucket; roundId is `weekend:${weekendId}`.
 */
export function applyWeekendReward(
  economy: EconomyState,
  weekendId: string,
  todayLocal: string,
  rewardBase: number = WEEKEND_REWARD_BASE,
): ChallengeRewardResult {
  return applyCappedChallengeReward(economy, `weekend:${weekendId}`, rewardBase, todayLocal);
}

export type ChallengeRewardResult = {
  economy: EconomyState;
  awarded: number;
  capped: boolean;
  duplicate: boolean;
};

function applyCappedChallengeReward(
  economy: EconomyState,
  roundId: string,
  rewardBase: number,
  todayLocal: string,
): ChallengeRewardResult {
  if (alreadySettled(economy, roundId)) {
    const awarded =
      economy.lastAwardedRoundId === roundId ? Math.max(0, economy.lastAwardedCoins ?? 0) : 0;
    const capped = economy.lastAwardedRoundId === roundId ? economy.lastAwardCapped : false;
    return { economy, awarded, capped, duplicate: true };
  }
  const base = Number.isFinite(rewardBase) ? Math.max(0, Math.floor(rewardBase)) : 0;
  const bucket = vsBucket(economy, todayLocal);
  const room = Math.max(0, VS_COMPUTER_DAILY_CAP - bucket.earned);
  const awarded = Math.min(base, room);
  const capped = awarded < base;
  const next: EconomyState = {
    ...economy,
    v: 1,
    coins: economy.coins + awarded,
    dailyVsComputerDate: bucket.date,
    dailyVsComputerEarned: bucket.earned + awarded,
    lastAwardedRoundId: roundId,
    lastAwardedCoins: awarded,
    lastAwardCapped: capped,
    settledRoundIds: rememberSettledRound(economy, roundId),
  };
  return { economy: next, awarded, capped, duplicate: false };
}

export function ownsItem(economy: EconomyState, itemId: string): boolean {
  const item = shopItem(itemId);
  if (!item) return false;
  // Exclusive items are never free starters — ownership comes from achievements.
  if (item.exclusive) return economy.ownedItemIds.includes(itemId);
  if (item.price === 0) return true;
  return economy.ownedItemIds.includes(itemId);
}

/** Grant exclusive unlocks into local owned list without charging coins. */
export function grantExclusiveItems(
  economy: EconomyState,
  itemIds: string[],
): EconomyState {
  let next = economy.ownedItemIds;
  let changed = false;
  for (const id of itemIds) {
    const item = shopItem(id);
    if (!item?.exclusive) continue;
    if (next.includes(id)) continue;
    if (!changed) {
      next = [...next];
      changed = true;
    }
    next.push(id);
  }
  return changed ? { ...economy, ownedItemIds: next } : economy;
}

export interface PurchaseResult {
  ok: boolean;
  economy: EconomyState;
  avatar: AvatarConfig;
  code?: "exclusive_not_for_sale" | "unknown_item" | "not_enough";
}

/** Charge at most once. A second call equips without spending again. Exclusive items cannot be bought. */
export function purchase(economy: EconomyState, avatar: AvatarConfig, itemId: string): PurchaseResult {
  const item = shopItem(itemId);
  if (!item) return { ok: false, economy, avatar, code: "unknown_item" };
  if (item.exclusive) {
    // Never deduct coins for achievement exclusives (AC18).
    return { ok: false, economy, avatar, code: "exclusive_not_for_sale" };
  }
  const already = economy.ownedItemIds.includes(itemId) || item.price === 0;
  if (!already && economy.coins < item.price) {
    return { ok: false, economy, avatar, code: "not_enough" };
  }
  const nextEconomy = already
    ? economy
    : {
        ...economy,
        coins: economy.coins - item.price,
        ownedItemIds: economy.ownedItemIds.includes(itemId)
          ? economy.ownedItemIds
          : [...economy.ownedItemIds, itemId],
      };
  const nextAvatar = equipSlot(avatar, item.slot as ShopSlot, item.id);
  return { ok: true, economy: nextEconomy, avatar: nextAvatar };
}
