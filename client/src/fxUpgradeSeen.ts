import { UPGRADED_FX_IDS, type UpgradedFxId } from "../../shared/cosmetics";
import { safeLocalStorage } from "./safeStorage";

const PREFIX = "nl_fx_upgrade_seen_";

export function fxUpgradeSeenKey(id: UpgradedFxId): string {
  return `${PREFIX}${id}`;
}

export function hasSeenFxUpgrade(id: UpgradedFxId): boolean {
  return safeLocalStorage.getItem(fxUpgradeSeenKey(id)) === "1";
}

export function markFxUpgradeSeen(id: UpgradedFxId): void {
  safeLocalStorage.setItem(fxUpgradeSeenKey(id), "1");
}

/** Owned upgraded FX the player has not yet acknowledged. */
export function pendingFxUpgrades(ownedItemIds: readonly string[]): UpgradedFxId[] {
  return UPGRADED_FX_IDS.filter(
    (id) => ownedItemIds.includes(id) && !hasSeenFxUpgrade(id),
  );
}
