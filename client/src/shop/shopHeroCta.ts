/**
 * Pure CTA / badge / tap-action helpers for the fixed-height shop hero.
 * Owned & free items equip on tap — preview CTAs exist only for buy / coins / achievement.
 */

export type ShopHeroBadgeKind = "hidden" | "preview";

export type ShopHeroBadge = {
  kind: ShopHeroBadgeKind;
  /** Currently equipped item name shown inside the preview badge. */
  equippedName?: string;
};

export type ShopHeroCtaKind =
  | "inUse"
  | "buyEquip"
  | "buyUse"
  | "needCoins"
  | "achievement";

export type ShopHeroCta = {
  kind: ShopHeroCtaKind;
  /** Coin price for buy states. */
  price?: number;
  /** Coins still needed for needCoins. */
  missing?: number;
  /** Achievement title when available (optional; pill may stay generic). */
  achievementName?: string | null;
  /** False for inUse / needCoins / achievement. */
  interactive: boolean;
  disabled: boolean;
};

export type ShopHeroSelection =
  | { mode: "idle" }
  | {
      mode: "accessory";
      exclusive: boolean;
      price: number;
      coins: number;
      achievementName?: string | null;
    }
  | {
      mode: "cosmetic";
      price: number;
      coins: number;
    };

/** Badge row: visible only while previewing; otherwise hidden (keeps height). */
export function resolveShopHeroBadge(
  previewActive: boolean,
  equippedName: string,
): ShopHeroBadge {
  if (previewActive) {
    return { kind: "preview", equippedName };
  }
  return { kind: "hidden" };
}

/**
 * CTA row state for the current selection.
 * Free/owned items never linger in preview — callers pass mode "idle".
 */
export function resolveShopHeroCta(selection: ShopHeroSelection): ShopHeroCta {
  if (selection.mode === "idle") {
    return { kind: "inUse", interactive: false, disabled: true };
  }

  if (selection.mode === "accessory") {
    if (selection.exclusive) {
      return {
        kind: "achievement",
        achievementName: selection.achievementName ?? null,
        interactive: false,
        disabled: true,
      };
    }
    if (selection.coins >= selection.price) {
      return {
        kind: "buyEquip",
        price: selection.price,
        interactive: true,
        disabled: false,
      };
    }
    return {
      kind: "needCoins",
      missing: Math.max(0, selection.price - selection.coins),
      interactive: false,
      disabled: true,
    };
  }

  // cosmetic (theme / fx) — unowned preview only
  if (selection.coins >= selection.price) {
    return {
      kind: "buyUse",
      price: selection.price,
      interactive: true,
      disabled: false,
    };
  }
  return {
    kind: "needCoins",
    missing: Math.max(0, selection.price - selection.coins),
    interactive: false,
    disabled: true,
  };
}

/** Tile tap outcome — shared by accessories, finishes, cosmetics, free colors. */
export type ShopTileTapAction = "noop" | "cancelPreview" | "equipNow" | "preview";

export function resolveShopTileTap(input: {
  isEquipped: boolean;
  /** Owned, free, or achievement-unlocked — can equip without buying. */
  canEquipNow: boolean;
  previewActive: boolean;
}): ShopTileTapAction {
  if (input.isEquipped) {
    return input.previewActive ? "cancelPreview" : "noop";
  }
  if (input.canEquipNow) return "equipNow";
  return "preview";
}
