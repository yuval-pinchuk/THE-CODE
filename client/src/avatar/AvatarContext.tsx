import React, { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import {
  sanitizeAvatar,
  type AvatarConfig,
} from "../../../shared/avatar";
import type { PublicRoomState } from "@shared/types";
import {
  applyDailyChallengeReward,
  applyGiftCodeCoins,
  applyReward,
  applySettlementCoins,
  applyWeekendReward,
  describeReward,
  equipCosmetic,
  grantExclusiveItems,
  localDateString,
  purchase,
  purchaseCosmetic,
  resolveEquippedFxId,
  resolveEquippedThemeId,
  toRewardInput,
  type EconomyState,
  type RewardView,
} from "./economy";
import { loadAvatar, loadEconomy, saveAvatar, saveEconomy } from "./storage";
import { applyConsumableSpend, commitAppliedBuys, readAppliedBuys } from "../shop/consumableSpend";
import { equipSlot, shopItem, type ShopSlot } from "../../../shared/avatar";
import type { FxId, ThemeId } from "../../../shared/cosmetics";

type AvatarApi = {
  avatar: AvatarConfig;
  economy: EconomyState;
  storageError: boolean;
  equippedThemeId: ThemeId;
  equippedFxId: FxId;
  setAvatar: (next: AvatarConfig) => void;
  buyAndEquip: (itemId: string) => boolean;
  /** Buy (if needed) and equip a Wave 2 cosmetic (theme / FX / sticker pack). */
  buyCosmetic: (itemId: string) => boolean;
  /** Equip an already-owned theme or FX. */
  equipCosmeticItem: (itemId: string) => boolean;
  /** Grant exclusive unlocks into ownedItemIds (no coins). */
  grantExclusives: (itemIds: string[]) => void;
  /** Equip an owned exclusive (or any owned shop item) and persist. */
  equipItem: (itemId: string) => boolean;
  /** Take a server-confirmed consumable price from local coins, once per requestId. */
  spendOnConsumable: (requestId: string, price: number) => boolean;
  previewReward: (state: PublicRoomState, playerId: string, now?: Date) => RewardView;
  commitReward: (state: PublicRoomState, playerId: string, now?: Date) => void;
  commitSettlement: (roundId: string, coins: number) => boolean;
  commitDailyReward: (
    dailyDate: string,
    rewardBase: number,
    now?: Date,
  ) => { awarded: number; capped: boolean; duplicate: boolean };
  commitWeekendReward: (
    weekendId: string,
    rewardBase: number,
    now?: Date,
  ) => { awarded: number; capped: boolean; duplicate: boolean };
  /** Idempotent gift-code credit by redemption id (does not touch daily cap). */
  commitGiftCoins: (redemptionId: string, coins: number) => boolean;
};

const AvatarContext = createContext<AvatarApi | null>(null);

export function AvatarProvider({ children }: { children: ReactNode }) {
  const initialAvatar = useMemo(() => loadAvatar(), []);
  const initialEconomy = useMemo(() => loadEconomy(), []);
  const [avatar, setAvatarState] = useState(initialAvatar.value);
  const [economy, setEconomy] = useState(initialEconomy.value);
  const [storageError, setStorageError] = useState(false);
  const avatarRef = useRef(avatar);
  const economyRef = useRef(economy);
  avatarRef.current = avatar;
  economyRef.current = economy;

  const noteFailure = useCallback((ok: boolean) => {
    if (!ok) setStorageError(true);
  }, []);

  const setAvatar = useCallback((next: AvatarConfig) => {
    const clean = sanitizeAvatar(next);
    avatarRef.current = clean;
    setAvatarState(clean);
    noteFailure(saveAvatar(clean));
  }, [noteFailure]);

  const buyAndEquip = useCallback((itemId: string) => {
    const result = purchase(economyRef.current, avatarRef.current, itemId);
    if (!result.ok) return false;
    avatarRef.current = result.avatar;
    economyRef.current = result.economy;
    setAvatarState(result.avatar);
    setEconomy(result.economy);
    noteFailure(saveAvatar(result.avatar));
    noteFailure(saveEconomy(result.economy));
    return true;
  }, [noteFailure]);

  const buyCosmetic = useCallback((itemId: string) => {
    const result = purchaseCosmetic(economyRef.current, itemId);
    if (!result.ok) return false;
    economyRef.current = result.economy;
    setEconomy(result.economy);
    noteFailure(saveEconomy(result.economy));
    return true;
  }, [noteFailure]);

  const equipCosmeticItem = useCallback((itemId: string) => {
    const result = equipCosmetic(economyRef.current, itemId);
    if (!result.ok) return false;
    economyRef.current = result.economy;
    setEconomy(result.economy);
    noteFailure(saveEconomy(result.economy));
    return true;
  }, [noteFailure]);

  const grantExclusives = useCallback((itemIds: string[]) => {
    setEconomy((prev) => {
      const next = grantExclusiveItems(prev, itemIds);
      if (next === prev) return prev;
      economyRef.current = next;
      noteFailure(saveEconomy(next));
      return next;
    });
  }, [noteFailure]);

  const equipItem = useCallback((itemId: string) => {
    const item = shopItem(itemId);
    if (!item) return false;
    const owned =
      item.exclusive
        ? economyRef.current.ownedItemIds.includes(itemId)
        : item.price === 0 || economyRef.current.ownedItemIds.includes(itemId);
    if (!owned) return false;
    const next = equipSlot(avatarRef.current, item.slot as ShopSlot, item.id);
    avatarRef.current = next;
    setAvatarState(next);
    noteFailure(saveAvatar(next));
    return true;
  }, [noteFailure]);

  const spendOnConsumable = useCallback((requestId: string, price: number) => {
    const result = applyConsumableSpend(economyRef.current, readAppliedBuys(), requestId, price);
    if (!result.charged) return false;
    commitAppliedBuys(result.applied);
    economyRef.current = result.economy;
    setEconomy(result.economy);
    noteFailure(saveEconomy(result.economy));
    return true;
  }, [noteFailure]);

  const previewReward = useCallback((state: PublicRoomState, playerId: string, now = new Date()) => {
    return describeReward(toRewardInput(state, playerId), economy, localDateString(now));
  }, [economy]);

  const commitReward = useCallback((state: PublicRoomState, playerId: string, now = new Date()) => {
    const today = localDateString(now);
    setEconomy((prev) => {
      const next = applyReward(prev, toRewardInput(state, playerId), today);
      if (next === prev) return prev;
      economyRef.current = next;
      noteFailure(saveEconomy(next));
      return next;
    });
  }, [noteFailure]);

  const commitSettlement = useCallback((roundId: string, coins: number) => {
    let credited = false;
    setEconomy((prev) => {
      const next = applySettlementCoins(prev, roundId, coins);
      if (next === prev) return prev;
      credited = true;
      economyRef.current = next;
      noteFailure(saveEconomy(next));
      return next;
    });
    return credited;
  }, [noteFailure]);

  const commitDailyReward = useCallback((dailyDate: string, rewardBase: number, now = new Date()) => {
    const today = localDateString(now);
    const result = applyDailyChallengeReward(economyRef.current, dailyDate, rewardBase, today);
    if (result.economy !== economyRef.current) {
      economyRef.current = result.economy;
      setEconomy(result.economy);
      noteFailure(saveEconomy(result.economy));
    }
    return { awarded: result.awarded, capped: result.capped, duplicate: result.duplicate };
  }, [noteFailure]);

  const commitWeekendReward = useCallback((weekendId: string, rewardBase: number, now = new Date()) => {
    const today = localDateString(now);
    const result = applyWeekendReward(economyRef.current, weekendId, today, rewardBase);
    if (result.economy !== economyRef.current) {
      economyRef.current = result.economy;
      setEconomy(result.economy);
      noteFailure(saveEconomy(result.economy));
    }
    return { awarded: result.awarded, capped: result.capped, duplicate: result.duplicate };
  }, [noteFailure]);

  const commitGiftCoins = useCallback((redemptionId: string, coins: number) => {
    let credited = false;
    setEconomy((prev) => {
      const next = applyGiftCodeCoins(prev, redemptionId, coins);
      if (next === prev) return prev;
      credited = true;
      economyRef.current = next;
      noteFailure(saveEconomy(next));
      return next;
    });
    return credited;
  }, [noteFailure]);

  const equippedThemeId = resolveEquippedThemeId(economy);
  const equippedFxId = resolveEquippedFxId(economy);

  const api = useMemo<AvatarApi>(
    () => ({
      avatar,
      economy,
      storageError,
      equippedThemeId,
      equippedFxId,
      setAvatar,
      buyAndEquip,
      buyCosmetic,
      equipCosmeticItem,
      grantExclusives,
      equipItem,
      spendOnConsumable,
      previewReward,
      commitReward,
      commitSettlement,
      commitDailyReward,
      commitWeekendReward,
      commitGiftCoins,
    }),
    [
      avatar,
      economy,
      storageError,
      equippedThemeId,
      equippedFxId,
      setAvatar,
      buyAndEquip,
      buyCosmetic,
      equipCosmeticItem,
      grantExclusives,
      equipItem,
      spendOnConsumable,
      previewReward,
      commitReward,
      commitSettlement,
      commitDailyReward,
      commitWeekendReward,
      commitGiftCoins,
    ],
  );

  return <AvatarContext.Provider value={api}>{children}</AvatarContext.Provider>;
}

export function useAvatar(): AvatarApi {
  const value = useContext(AvatarContext);
  if (!value) throw new Error("AvatarProvider missing");
  return value;
}

export function useAvatarOptional(): AvatarApi | null {
  return useContext(AvatarContext);
}
