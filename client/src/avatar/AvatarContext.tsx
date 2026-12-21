import React, { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import {
  sanitizeAvatar,
  type AvatarConfig,
} from "../../../shared/avatar";
import type { PublicRoomState } from "@shared/types";
import {
  applyReward,
  applySettlementCoins,
  describeReward,
  localDateString,
  purchase,
  toRewardInput,
  type EconomyState,
  type RewardView,
} from "./economy";
import { loadAvatar, loadEconomy, saveAvatar, saveEconomy } from "./storage";

type AvatarApi = {
  avatar: AvatarConfig;
  economy: EconomyState;
  storageError: boolean;
  setAvatar: (next: AvatarConfig) => void;
  buyAndEquip: (itemId: string) => boolean;
  previewReward: (state: PublicRoomState, playerId: string, now?: Date) => RewardView;
  commitReward: (state: PublicRoomState, playerId: string, now?: Date) => void;
  commitSettlement: (roundId: string, coins: number) => boolean;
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

  const api = useMemo<AvatarApi>(
    () => ({
      avatar,
      economy,
      storageError,
      setAvatar,
      buyAndEquip,
      previewReward,
      commitReward,
      commitSettlement,
    }),
    [avatar, economy, storageError, setAvatar, buyAndEquip, previewReward, commitReward, commitSettlement],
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
