import {
  STARTER_ITEM_IDS,
  sanitizeAvatar,
  shopItem,
  type AvatarConfig,
} from "../../../shared/avatar";
import {
  DEFAULT_FX_ID,
  DEFAULT_THEME_ID,
  cosmeticItem,
  isFxId,
  isThemeId,
  type FxId,
  type ThemeId,
} from "../../../shared/cosmetics";
import { safeLocalStorage } from "../safeStorage";
import {
  AVATAR_STORAGE_KEY,
  ECONOMY_STORAGE_KEY,
  defaultEconomy,
  ownsCosmetic,
  type EconomyState,
} from "./economy";

export interface LoadResult<T> {
  value: T;
  /** True when the stored payload uses a future version and must not be overwritten until an edit. */
  preserve: boolean;
}

let storageBroken = false;

export function avatarStorageFailed(): boolean {
  return storageBroken;
}

export function resetAvatarStorageForTests(): void {
  storageBroken = false;
}

function writeRaw(key: string, text: string): boolean {
  safeLocalStorage.setItem(key, text);
  return safeLocalStorage.getItem(key) === text;
}

function persist(key: string, value: unknown, preserve: boolean): boolean {
  if (preserve) return true;
  const text = JSON.stringify(value);
  const ok = writeRaw(key, text);
  if (!ok) storageBroken = true;
  return ok;
}

export function loadAvatar(): LoadResult<AvatarConfig> {
  const raw = safeLocalStorage.getItem(AVATAR_STORAGE_KEY);
  if (raw == null) return { value: sanitizeAvatar(null), preserve: false };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { value: sanitizeAvatar(null), preserve: false };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { value: sanitizeAvatar(null), preserve: false };
  }
  const version = (parsed as { v?: unknown }).v;
  if (typeof version === "number" && version !== 1) {
    return { value: sanitizeAvatar(null), preserve: true };
  }
  return { value: sanitizeAvatar(parsed), preserve: false };
}

export function saveAvatar(avatar: AvatarConfig, preserve = false): boolean {
  const clean = sanitizeAvatar(avatar);
  return persist(AVATAR_STORAGE_KEY, { v: 1, ...clean }, preserve);
}

function asInt(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  const next = Math.floor(value);
  if (next < min || next > max) return fallback;
  return next;
}

/**
 * Keep avatar shop items AND Wave 2 cosmetics (themes, FX, sticker_pack_1).
 * Unknown ids are dropped.
 */
function normalizeOwned(value: unknown): string[] {
  const list = Array.isArray(value)
    ? value.filter(
        (item) =>
          typeof item === "string" &&
          item.length <= 64 &&
          (Boolean(shopItem(item)) || Boolean(cosmeticItem(item))),
      )
    : [];
  const ids = new Set(list);
  for (const starter of STARTER_ITEM_IDS) ids.add(starter);
  return [...ids];
}

function resolveTheme(raw: unknown, owned: string[]): ThemeId {
  if (isThemeId(raw) && (raw === DEFAULT_THEME_ID || owned.includes(raw) || cosmeticItem(raw)?.price === 0)) {
    const probe: EconomyState = { ...defaultEconomy(), ownedItemIds: owned, equippedThemeId: raw };
    if (ownsCosmetic(probe, raw)) return raw;
  }
  return DEFAULT_THEME_ID;
}

function resolveFx(raw: unknown, owned: string[]): FxId {
  if (isFxId(raw) && (raw === DEFAULT_FX_ID || owned.includes(raw) || cosmeticItem(raw)?.price === 0)) {
    const probe: EconomyState = { ...defaultEconomy(), ownedItemIds: owned, equippedFxId: raw };
    if (ownsCosmetic(probe, raw)) return raw;
  }
  return DEFAULT_FX_ID;
}

export function loadEconomy(): LoadResult<EconomyState> {
  const defaults = defaultEconomy();
  const raw = safeLocalStorage.getItem(ECONOMY_STORAGE_KEY);
  if (raw == null) return { value: defaults, preserve: false };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { value: defaults, preserve: false };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { value: defaults, preserve: false };
  }
  const record = parsed as Record<string, unknown>;
  if (typeof record.v === "number" && record.v !== 1) {
    return { value: defaults, preserve: true };
  }
  const date =
    typeof record.dailyVsComputerDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(record.dailyVsComputerDate)
      ? record.dailyVsComputerDate
      : null;
  const roundId =
    typeof record.lastAwardedRoundId === "string" && record.lastAwardedRoundId.length <= 80
      ? record.lastAwardedRoundId
      : record.lastAwardedRoundId == null
        ? null
        : null;
  const awarded =
    typeof record.lastAwardedCoins === "number" && Number.isFinite(record.lastAwardedCoins)
      ? Math.max(0, Math.floor(record.lastAwardedCoins))
      : null;
  const ownedItemIds = normalizeOwned(record.ownedItemIds);
  const equippedThemeId = resolveTheme(record.equippedThemeId, ownedItemIds);
  const equippedFxId = resolveFx(record.equippedFxId, ownedItemIds);
  return {
    value: {
      v: 1,
      coins: asInt(record.coins, 0, 0, 1_000_000_000),
      ownedItemIds,
      dailyVsComputerDate: date,
      dailyVsComputerEarned: asInt(record.dailyVsComputerEarned, 0, 0, 100),
      lastAwardedRoundId: roundId,
      lastAwardedCoins: awarded,
      lastAwardCapped: record.lastAwardCapped === true,
      settledRoundIds: Array.isArray(record.settledRoundIds)
        ? record.settledRoundIds.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 80).slice(-80)
        : [],
      equippedThemeId,
      equippedFxId,
      appliedGiftRedemptionIds: Array.isArray(record.appliedGiftRedemptionIds)
        ? record.appliedGiftRedemptionIds
            .filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 80)
            .slice(-50)
        : [],
    },
    preserve: false,
  };
}

export function saveEconomy(economy: EconomyState, preserve = false): boolean {
  const ownedItemIds = normalizeOwned(economy.ownedItemIds);
  const equippedThemeId = resolveTheme(economy.equippedThemeId, ownedItemIds);
  const equippedFxId = resolveFx(economy.equippedFxId, ownedItemIds);
  return persist(
    ECONOMY_STORAGE_KEY,
    {
      v: 1,
      coins: economy.coins,
      ownedItemIds,
      dailyVsComputerDate: economy.dailyVsComputerDate,
      dailyVsComputerEarned: economy.dailyVsComputerEarned,
      lastAwardedRoundId: economy.lastAwardedRoundId,
      lastAwardedCoins: economy.lastAwardedCoins,
      lastAwardCapped: economy.lastAwardCapped,
      settledRoundIds: economy.settledRoundIds ?? [],
      equippedThemeId,
      equippedFxId,
      appliedGiftRedemptionIds: economy.appliedGiftRedemptionIds ?? [],
    },
    preserve,
  );
}
