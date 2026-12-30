/** Wave 2 — board themes, victory FX, Lock-Bot stickers, theme-matched particles. */

export type CosmeticTier = "free" | "rare" | "legendary";
export type CosmeticKind = "theme" | "fx" | "sticker_pack";

export interface CosmeticItem {
  id: string;
  kind: CosmeticKind;
  price: number;
  tier: CosmeticTier;
  nameEn: string;
  nameHe: string;
  /** CSS data-board-theme value (themes only). Classic omits the attribute. */
  boardThemeAttr?: "vault" | "blueprint" | "obsidian" | null;
}

export const THEME_IDS = [
  "theme_classic",
  "theme_vault",
  "theme_blueprint",
  "theme_obsidian",
] as const;
export type ThemeId = (typeof THEME_IDS)[number];

export const FX_IDS = [
  "fx_classic",
  "fx_gold_confetti",
  "fx_lightning",
  "fx_vault_unlock",
  "fx_lock_open",
] as const;
export type FxId = (typeof FX_IDS)[number];

/** FX ids that were visually upgraded in place (v74). */
export const UPGRADED_FX_IDS = ["fx_gold_confetti", "fx_lightning"] as const;
export type UpgradedFxId = (typeof UPGRADED_FX_IDS)[number];

/** Lock-open pre-dialog timings (named constants — easy to tweak). */
export const LOCK_OPEN_DURATION_MS = 650;
export const LOCK_OPEN_REDUCED_MS = 300;
export const LOCK_OPEN_DIM_MS = 80;
export const LOCK_OPEN_SHACKLE_SETTLE_MS = 330;
export const LOCK_OPEN_SNAP_MS = 420;
export const LOCK_OPEN_SHOCKWAVE_END_MS = 640;
export const LOCK_OPEN_FADE_END_MS = 650;
export const LOCK_OPEN_CELL_STAGGER_MS = 12;
export const LOCK_OPEN_CELL_FLIP_MS = 120;

export const STICKER_IDS = [
  "sticker_gg",
  "sticker_sweat",
  "sticker_cracked",
  "sticker_genius",
  "sticker_mindblown",
  "sticker_hurry",
] as const;
export type StickerId = (typeof STICKER_IDS)[number];

export const STICKER_ID_SET: ReadonlySet<string> = new Set(STICKER_IDS);

export const STICKER_PACK_ID = "sticker_pack_1" as const;
export type StickerPackId = typeof STICKER_PACK_ID;

export const PACK_STICKER_IDS = [
  "sticker_cracked",
  "sticker_genius",
  "sticker_mindblown",
  "sticker_hurry",
] as const satisfies readonly StickerId[];

export const FREE_STICKER_IDS = ["sticker_gg", "sticker_sweat"] as const satisfies readonly StickerId[];

export const DEFAULT_THEME_ID: ThemeId = "theme_classic";
export const DEFAULT_FX_ID: FxId = "fx_classic";

export const STICKER_RATE_GAP_MS = 2_000;

export const COSMETIC_ITEMS: readonly CosmeticItem[] = [
  {
    id: "theme_classic",
    kind: "theme",
    price: 0,
    tier: "free",
    nameEn: "Classic",
    nameHe: "קלאסי",
    boardThemeAttr: null,
  },
  {
    id: "theme_vault",
    kind: "theme",
    price: 750,
    tier: "rare",
    nameEn: "Vault Dark",
    nameHe: "כספת לילה",
    boardThemeAttr: "vault",
  },
  {
    id: "theme_blueprint",
    kind: "theme",
    price: 900,
    tier: "rare",
    nameEn: "Blueprint",
    nameHe: "שרטוט הנדסי",
    boardThemeAttr: "blueprint",
  },
  {
    id: "theme_obsidian",
    kind: "theme",
    price: 2200,
    tier: "legendary",
    nameEn: "Obsidian Gold",
    nameHe: "אובסידיאן זהב",
    boardThemeAttr: "obsidian",
  },
  {
    id: "fx_classic",
    kind: "fx",
    price: 0,
    tier: "free",
    nameEn: "Classic",
    nameHe: "רגיל",
  },
  {
    id: "fx_gold_confetti",
    kind: "fx",
    price: 600,
    tier: "rare",
    nameEn: "Gold Foil & Coins",
    nameHe: "רדיד זהב ומעוף מטבעות",
  },
  {
    id: "fx_lightning",
    kind: "fx",
    price: 950,
    tier: "rare",
    nameEn: "Ignited Frame & Rays",
    nameHe: "מסגרת בוערת וקרניים",
  },
  {
    id: "fx_vault_unlock",
    kind: "fx",
    price: 1800,
    tier: "legendary",
    nameEn: "Vault Unlock",
    nameHe: "פתיחת כספת",
  },
  {
    id: "fx_lock_open",
    kind: "fx",
    price: 1800,
    tier: "legendary",
    nameEn: "Lock Snap",
    nameHe: "פתיחת המנעול",
  },
  {
    id: STICKER_PACK_ID,
    kind: "sticker_pack",
    price: 500,
    tier: "rare",
    nameEn: "Lock-Bot Pack 1",
    nameHe: "חבילת לוק-בוט 1",
  },
] as const;

const COSMETIC_BY_ID = new Map<string, CosmeticItem>(COSMETIC_ITEMS.map((item) => [item.id, item]));
const THEME_SET = new Set<string>(THEME_IDS);
const FX_SET = new Set<string>(FX_IDS);

export function cosmeticItem(id: string): CosmeticItem | undefined {
  return COSMETIC_BY_ID.get(id);
}

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === "string" && THEME_SET.has(value);
}

export function isFxId(value: unknown): value is FxId {
  return typeof value === "string" && FX_SET.has(value);
}

export function isStickerId(value: unknown): value is StickerId {
  return typeof value === "string" && STICKER_ID_SET.has(value);
}

export function isStickerPackOwned(ownedItemIds: readonly string[]): boolean {
  return ownedItemIds.includes(STICKER_PACK_ID);
}

export function isStickerUnlocked(stickerId: StickerId, ownedItemIds: readonly string[]): boolean {
  if ((FREE_STICKER_IDS as readonly string[]).includes(stickerId)) return true;
  return isStickerPackOwned(ownedItemIds);
}

/** Map theme id → CSS data-board-theme value. Classic returns null (omit attribute). */
export function boardThemeAttrFor(themeId: string | null | undefined): "vault" | "blueprint" | "obsidian" | null {
  const item = themeId ? cosmeticItem(themeId) : undefined;
  if (!item || item.kind !== "theme") return null;
  return item.boardThemeAttr ?? null;
}

/* ---------- Theme-matched particle grammar (Addendum 2026-12-28) ---------- */

export type ParticleShapeFamily =
  | "classic_ribbons_dots"
  | "vault_sparks_streaks"
  | "blueprint_wireframes"
  | "obsidian_stars_diamonds";

export type ThemeParticleSpec = {
  themeId: ThemeId;
  shapeFamily: ParticleShapeFamily;
  /** Shape mix as percentages that sum to 100. */
  shapeMix: Readonly<Record<string, number>>;
  palette: readonly string[];
  baseCount: number;
  sizeMin: number;
  sizeMax: number;
  durationMs: number;
  motion: "fountain" | "radial_burst" | "draft_snap" | "regal_arc";
};

export const THEME_PARTICLE_SPECS: Record<ThemeId, ThemeParticleSpec> = {
  theme_classic: {
    themeId: "theme_classic",
    shapeFamily: "classic_ribbons_dots",
    shapeMix: { ribbon: 70, dot: 30 },
    palette: ["#0b3d4a", "#f5c518", "#e85d3f", "#2db8a2", "#fff4d6"],
    baseCount: 75,
    sizeMin: 4,
    sizeMax: 10,
    durationMs: 1400,
    motion: "fountain",
  },
  theme_vault: {
    themeId: "theme_vault",
    shapeFamily: "vault_sparks_streaks",
    shapeMix: { spark: 60, streak: 40 },
    palette: ["#5ce1cf", "#2db8a2", "#eef6f6", "#f5c518", "#1f6f66"],
    baseCount: 70,
    sizeMin: 6,
    sizeMax: 13,
    durationMs: 1450,
    motion: "radial_burst",
  },
  theme_blueprint: {
    themeId: "theme_blueprint",
    shapeFamily: "blueprint_wireframes",
    shapeMix: { triangle: 35, square: 35, crosshair: 30 },
    palette: ["#7dd3fc", "#ffffff", "#38bdf8", "#bae6fd", "#f5c518"],
    baseCount: 65,
    sizeMin: 7,
    sizeMax: 12,
    durationMs: 1500,
    motion: "draft_snap",
  },
  theme_obsidian: {
    themeId: "theme_obsidian",
    shapeFamily: "obsidian_stars_diamonds",
    shapeMix: { star: 45, diamond: 35, speck: 20 },
    palette: ["#e8c56e", "#ffe56a", "#c9a227", "#f6eedc", "#fff6d8"],
    baseCount: 80,
    sizeMin: 5,
    sizeMax: 13,
    durationMs: 1600,
    motion: "regal_arc",
  },
};

/** Metallic gold+coral palette used when fx_gold_confetti overrides colors. */
export const GOLD_CONFETTI_PALETTE = [
  "#f5c518",
  "#ffe56a",
  "#e8c56e",
  "#ff6b4a",
  "#fff1c9",
] as const;

export const MAX_VICTORY_PARTICLES = 95;
export const VAULT_UNLOCK_PARTICLE_DELAY_MS = 250;

export type VictoryParticlePlan = {
  themeId: ThemeId;
  fxId: FxId;
  shapeFamily: ParticleShapeFamily;
  shapeMix: Readonly<Record<string, number>>;
  palette: readonly string[];
  count: number;
  sizeMin: number;
  sizeMax: number;
  durationMs: number;
  motion: ThemeParticleSpec["motion"];
  /** Delay before particles start (ms). Vault unlock uses 250. */
  startDelayMs: number;
  /** Whether CSS/SVG hero layer should render (behind or on the dialog). */
  heroLayer: "none" | "ignited" | "foil" | "vault" | "lock";
};

function clampCount(n: number): number {
  return Math.max(0, Math.min(MAX_VICTORY_PARTICLES, Math.round(n)));
}

/**
 * Composition matrix: Board Theme = particle shape grammar;
 * Victory FX = hero layer / palette / density override.
 */
export function resolveVictoryParticlePlan(
  themeIdRaw: string | null | undefined,
  fxIdRaw: string | null | undefined,
): VictoryParticlePlan {
  const themeId: ThemeId = isThemeId(themeIdRaw) ? themeIdRaw : DEFAULT_THEME_ID;
  const fxId: FxId = isFxId(fxIdRaw) ? fxIdRaw : DEFAULT_FX_ID;
  const spec = THEME_PARTICLE_SPECS[themeId];

  if (fxId === "fx_gold_confetti") {
    // v74: Gold Foil & Coins — theme particles at 60% in the bands; foil is the hero.
    const density = Math.round(spec.baseCount * 0.6);
    return {
      themeId,
      fxId,
      shapeFamily: spec.shapeFamily,
      shapeMix: spec.shapeMix,
      palette: spec.palette,
      count: clampCount(density),
      sizeMin: spec.sizeMin,
      sizeMax: spec.sizeMax,
      durationMs: Math.min(1600, Math.max(spec.durationMs, 1400)),
      motion: spec.motion,
      startDelayMs: 0,
      heroLayer: "foil",
    };
  }

  if (fxId === "fx_lightning") {
    // v74: Ignited Frame & Rays — 50% theme density from dialog edges.
    const density = Math.round(spec.baseCount * 0.5);
    return {
      themeId,
      fxId,
      shapeFamily: spec.shapeFamily,
      shapeMix: spec.shapeMix,
      palette: spec.palette,
      count: clampCount(Math.min(40, Math.max(35, density))),
      sizeMin: spec.sizeMin,
      sizeMax: spec.sizeMax,
      durationMs: Math.min(1600, spec.durationMs),
      motion: spec.motion,
      startDelayMs: 0,
      heroLayer: "ignited",
    };
  }

  if (fxId === "fx_vault_unlock") {
    // 55% theme density, clamped into the 40–45 band (Blueprint/Vault were under).
    const density = Math.round(spec.baseCount * 0.55);
    return {
      themeId,
      fxId,
      shapeFamily: spec.shapeFamily,
      shapeMix: spec.shapeMix,
      palette: spec.palette,
      count: clampCount(Math.min(45, Math.max(40, density))),
      sizeMin: spec.sizeMin,
      sizeMax: spec.sizeMax,
      durationMs: Math.min(1600, Math.max(spec.durationMs, 1600)),
      motion: spec.motion,
      startDelayMs: VAULT_UNLOCK_PARTICLE_DELAY_MS,
      heroLayer: "vault",
    };
  }

  if (fxId === "fx_lock_open") {
    // Pre-dialog lock snap; particles burst at 100% when the dialog mounts.
    return {
      themeId,
      fxId,
      shapeFamily: spec.shapeFamily,
      shapeMix: spec.shapeMix,
      palette: spec.palette,
      count: clampCount(spec.baseCount),
      sizeMin: spec.sizeMin,
      sizeMax: spec.sizeMax,
      durationMs: Math.min(1600, spec.durationMs),
      motion: spec.motion,
      startDelayMs: 0,
      heroLayer: "lock",
    };
  }

  // fx_classic — theme particles at 100% count
  return {
    themeId,
    fxId: "fx_classic",
    shapeFamily: spec.shapeFamily,
    shapeMix: spec.shapeMix,
    palette: spec.palette,
    count: clampCount(spec.baseCount),
    sizeMin: spec.sizeMin,
    sizeMax: spec.sizeMax,
    durationMs: Math.min(1600, spec.durationMs),
    motion: spec.motion,
    startDelayMs: 0,
    heroLayer: "none",
  };
}

/** @deprecated Prefer resolveVictoryParticlePlan — kept for callers that only need a palette. */
export function confettiPaletteForFx(
  fxId: string | null | undefined,
  themeId?: string | null,
): readonly string[] {
  return resolveVictoryParticlePlan(themeId, fxId).palette;
}

export const STICKER_FALLBACK_HE: Record<StickerId, string> = {
  sticker_gg: "[סטיקר: GG]",
  sticker_sweat: "[סטיקר: בקושי]",
  sticker_cracked: "[סטיקר: פוצח!]",
  sticker_genius: "[סטיקר: גאונות]",
  sticker_mindblown: "[סטיקר: וואו]",
  sticker_hurry: "[סטיקר: מהר!]",
};

export const STICKER_FALLBACK_EN: Record<StickerId, string> = {
  sticker_gg: "[Sticker: GG]",
  sticker_sweat: "[Sticker: Close call]",
  sticker_cracked: "[Sticker: Cracked!]",
  sticker_genius: "[Sticker: Genius]",
  sticker_mindblown: "[Sticker: Mind blown]",
  sticker_hurry: "[Sticker: Hurry!]",
};

export function stickerFallbackHe(stickerId: StickerId): string {
  return STICKER_FALLBACK_HE[stickerId];
}

export function stickerPublicUrl(stickerId: StickerId): string {
  return `/avatars/stickers/${stickerId}.webp`;
}
