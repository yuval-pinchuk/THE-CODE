/**
 * Avatar catalog, anchors, and server/client sanitizer (issue #103).
 * Art lives in client/public/avatars as 256×256 transparent WebP layers.
 */

export const BASE_IDS = [
  "teen_boy",
  "teen_girl",
  "young_man",
  "young_woman",
  "older_man",
  "older_woman",
] as const;

export type BaseId = (typeof BASE_IDS)[number];

export const SKIN_IDS = ["skin_1", "skin_2", "skin_3", "skin_4", "skin_5", "skin_6"] as const;
export type SkinId = (typeof SKIN_IDS)[number];

export const FACIAL_IDS = ["beard_short", "mustache_goatee"] as const;
export type FacialId = (typeof FACIAL_IDS)[number];

export const FACIAL_BASES: readonly BaseId[] = ["young_man", "older_man"];

export type ShopSlot = "hat" | "glasses" | "necklace" | "earrings";
export type ShopTier = "free" | "common" | "rare" | "legendary";

export interface ShopItem {
  id: string;
  slot: ShopSlot;
  tier: ShopTier;
  price: number;
  nameEn: string;
  nameHe: string;
}

/** Table 6.4, including the three approved earrings. */
export const SHOP_ITEMS: readonly ShopItem[] = [
  { id: "hat_cap", slot: "hat", tier: "free", price: 0, nameEn: "Street cap", nameHe: "כובע מצחייה רחוב" },
  { id: "hat_beanie", slot: "hat", tier: "common", price: 150, nameEn: "Knit beanie", nameHe: "כובע צמר סרוג" },
  { id: "hat_fedora", slot: "hat", tier: "rare", price: 1000, nameEn: "Detective fedora", nameHe: "מגבעת בלש" },
  { id: "hat_crown", slot: "hat", tier: "legendary", price: 3200, nameEn: "Jeweled gold crown", nameHe: "כתר זהב משובץ" },
  { id: "glasses_round", slot: "glasses", tier: "free", price: 0, nameEn: "Classic round glasses", nameHe: "משקפיים עגולים קלאסיים" },
  { id: "glasses_aviator", slot: "glasses", tier: "common", price: 180, nameEn: "Aviator glasses", nameHe: "משקפי טייסים" },
  { id: "glasses_star", slot: "glasses", tier: "rare", price: 950, nameEn: "Star glasses", nameHe: "משקפי כוכב" },
  { id: "glasses_cyber", slot: "glasses", tier: "rare", price: 1000, nameEn: "Cyber visor", nameHe: "מגן סייבר" },
  { id: "neck_bowtie", slot: "necklace", tier: "common", price: 100, nameEn: "Bow tie", nameHe: "עניבת פרפר" },
  { id: "neck_scarf", slot: "necklace", tier: "common", price: 200, nameEn: "Striped scarf", nameHe: "צעיף פסים" },
  { id: "neck_silver", slot: "necklace", tier: "rare", price: 900, nameEn: "Silver medal pendant", nameHe: "תליון מדליית כסף" },
  { id: "neck_goldlock", slot: "necklace", tier: "legendary", price: 3500, nameEn: "Gold Nine Lock chain", nameHe: "שרשרת זהב עם מנעול Nine Lock" },
  { id: "ear_studs", slot: "earrings", tier: "common", price: 120, nameEn: "Stud earrings", nameHe: "עגילי נקודה" },
  { id: "ear_hoops", slot: "earrings", tier: "common", price: 180, nameEn: "Hoop earrings", nameHe: "עגילי חישוק" },
  { id: "ear_drops", slot: "earrings", tier: "rare", price: 950, nameEn: "Gem drop earrings", nameHe: "עגילי טיפה משובצים" },
];

export const STARTER_ITEM_IDS = ["hat_cap", "glasses_round"] as const;

export const BASE_NAMES: Record<BaseId, { en: string; he: string }> = {
  teen_boy: { en: "Teen Boy", he: "נער" },
  teen_girl: { en: "Teen Girl", he: "נערה" },
  young_man: { en: "Young Man", he: "גבר צעיר" },
  young_woman: { en: "Young Woman", he: "אישה צעירה" },
  older_man: { en: "Older Man", he: "גבר מבוגר" },
  older_woman: { en: "Older Woman", he: "אישה מבוגרת" },
};

export interface AvatarConfig {
  base: BaseId;
  skin: SkinId;
  hair: string;
  facial: FacialId | null;
  cloth: string;
  hat: string | null;
  glasses: string | null;
  necklace: string | null;
  earrings: string | null;
}

export interface Anchor {
  x: number;
  y: number;
  scale: number;
  rotation: number;
}

export interface BaseAnchors {
  hat: Anchor;
  glasses: Anchor;
  necklace: Anchor;
  earrings: { left: Anchor; right: Anchor };
  facial?: Anchor;
}

/**
 * 256×256 artboard anchors. `earrings.right` sits on the far side of the 3/4
 * face, inset so it stays on the head instead of floating in empty space.
 */
export const ANCHORS: Record<BaseId, BaseAnchors> = {
  teen_boy: {
    hat: { x: 132, y: 48, scale: 0.56, rotation: 0 },
    glasses: { x: 140, y: 114, scale: 0.44, rotation: 0 },
    necklace: { x: 124, y: 212, scale: 0.48, rotation: 0 },
    earrings: {
      left: { x: 78, y: 126, scale: 0.14, rotation: 0 },
      right: { x: 168, y: 126, scale: 0.12, rotation: 0 },
    },
  },
  teen_girl: {
    hat: { x: 136, y: 46, scale: 0.54, rotation: 0 },
    glasses: { x: 142, y: 116, scale: 0.42, rotation: 0 },
    necklace: { x: 130, y: 212, scale: 0.42, rotation: 0 },
    earrings: {
      left: { x: 86, y: 128, scale: 0.16, rotation: 0 },
      right: { x: 166, y: 128, scale: 0.13, rotation: 0 },
    },
  },
  young_man: {
    hat: { x: 136, y: 48, scale: 0.54, rotation: 0 },
    glasses: { x: 144, y: 110, scale: 0.42, rotation: 0 },
    necklace: { x: 124, y: 212, scale: 0.46, rotation: 0 },
    earrings: {
      left: { x: 82, y: 118, scale: 0.14, rotation: 0 },
      right: { x: 178, y: 118, scale: 0.12, rotation: 0 },
    },
    facial: { x: 142, y: 138, scale: 0.46, rotation: 0 },
  },
  young_woman: {
    hat: { x: 136, y: 46, scale: 0.52, rotation: 0 },
    glasses: { x: 144, y: 114, scale: 0.42, rotation: 0 },
    necklace: { x: 128, y: 212, scale: 0.42, rotation: 0 },
    earrings: {
      left: { x: 92, y: 124, scale: 0.17, rotation: 0 },
      right: { x: 168, y: 124, scale: 0.14, rotation: 0 },
    },
  },
  older_man: {
    hat: { x: 134, y: 46, scale: 0.54, rotation: 0 },
    glasses: { x: 142, y: 110, scale: 0.42, rotation: 0 },
    necklace: { x: 124, y: 214, scale: 0.4, rotation: 0 },
    earrings: {
      left: { x: 84, y: 118, scale: 0.14, rotation: 0 },
      right: { x: 172, y: 118, scale: 0.12, rotation: 0 },
    },
    facial: { x: 142, y: 138, scale: 0.46, rotation: 0 },
  },
  older_woman: {
    hat: { x: 136, y: 46, scale: 0.54, rotation: 0 },
    glasses: { x: 144, y: 114, scale: 0.42, rotation: 0 },
    necklace: { x: 128, y: 214, scale: 0.46, rotation: 0 },
    earrings: {
      left: { x: 86, y: 126, scale: 0.16, rotation: 0 },
      right: { x: 170, y: 126, scale: 0.13, rotation: 0 },
    },
  },
};

const SHOP_BY_ID = new Map(SHOP_ITEMS.map((item) => [item.id, item]));
const HAT_IDS = new Set(SHOP_ITEMS.filter((item) => item.slot === "hat").map((item) => item.id));
const GLASSES_IDS = new Set(SHOP_ITEMS.filter((item) => item.slot === "glasses").map((item) => item.id));
const NECK_IDS = new Set(SHOP_ITEMS.filter((item) => item.slot === "necklace").map((item) => item.id));
const EAR_IDS = new Set(SHOP_ITEMS.filter((item) => item.slot === "earrings").map((item) => item.id));

const HAIR_IDS = new Set(BASE_IDS.flatMap((base) => [`${base}_default`, `${base}_alt`]));
const CLOTH_IDS = new Set(
  BASE_IDS.flatMap((base) => [`${base}_default`, `${base}_color1`, `${base}_color2`, `${base}_color3`]),
);

export const AVATAR_MAX_BYTES = 512;
export const LAYER_MAX_BYTES = 15 * 1024;
export const COMPOSITE_MAX_BYTES = 80 * 1024;

export function supportsFacial(base: BaseId): boolean {
  return base === "young_man" || base === "older_man";
}

export function shopItem(id: string): ShopItem | undefined {
  return SHOP_BY_ID.get(id);
}

export function itemsForSlot(slot: ShopSlot): ShopItem[] {
  return SHOP_ITEMS.filter((item) => item.slot === slot);
}

export function defaultAvatar(): AvatarConfig {
  return {
    base: "young_man",
    skin: "skin_3",
    hair: "young_man_default",
    facial: null,
    cloth: "young_man_default",
    hat: null,
    glasses: null,
    necklace: null,
    earrings: null,
  };
}

/** Fixed computer opponent. */
export function botAvatar(): AvatarConfig {
  return {
    base: "older_man",
    skin: "skin_3",
    hair: "older_man_default",
    facial: null,
    cloth: "older_man_default",
    hat: null,
    glasses: "glasses_round",
    necklace: null,
    earrings: null,
  };
}

export const BOT_AVATAR: AvatarConfig = botAvatar();

function isBaseId(value: string): value is BaseId {
  return (BASE_IDS as readonly string[]).includes(value);
}

function isSkinId(value: string): value is SkinId {
  return (SKIN_IDS as readonly string[]).includes(value);
}

function isFacialId(value: string): value is FacialId {
  return (FACIAL_IDS as readonly string[]).includes(value);
}

function readOptional(value: unknown, allowed: Set<string>): string | null {
  if (value == null) return null;
  if (typeof value !== "string" || value.length === 0 || value.length > 32) return null;
  return allowed.has(value) ? value : null;
}

export function hairForBase(base: BaseId, variant: "default" | "alt"): string {
  return `${base}_${variant}`;
}

export function clothForBase(base: BaseId, variant: "default" | "color1" | "color2" | "color3"): string {
  return variant === "default" ? `${base}_default` : `${base}_${variant}`;
}

export function hairVariant(hair: string): "default" | "alt" {
  return hair.endsWith("_alt") ? "alt" : "default";
}

export function clothVariant(cloth: string): "default" | "color1" | "color2" | "color3" {
  if (cloth.endsWith("_color1")) return "color1";
  if (cloth.endsWith("_color2")) return "color2";
  if (cloth.endsWith("_color3")) return "color3";
  return "default";
}

/** Keep facial hair in the config when the base hides it, so switching back restores it. */
export function withBase(avatar: AvatarConfig, base: BaseId): AvatarConfig {
  return sanitizeAvatar({
    ...avatar,
    base,
    hair: hairForBase(base, hairVariant(avatar.hair)),
    cloth: clothForBase(base, clothVariant(avatar.cloth)),
  });
}

export function equipSlot(avatar: AvatarConfig, slot: ShopSlot | "facial", id: string | null): AvatarConfig {
  return sanitizeAvatar({ ...avatar, [slot]: id });
}

export function avatarsEqual(a: AvatarConfig | null | undefined, b: AvatarConfig | null | undefined): boolean {
  if (!a || !b) return a === b;
  return (
    a.base === b.base &&
    a.skin === b.skin &&
    a.hair === b.hair &&
    a.facial === b.facial &&
    a.cloth === b.cloth &&
    a.hat === b.hat &&
    a.glasses === b.glasses &&
    a.necklace === b.necklace &&
    a.earrings === b.earrings
  );
}

/**
 * Drop unknown keys, reject oversized payloads, and keep only whitelist ids.
 * Unknown base becomes young_man. Other unknown ids become null or the base default.
 * A valid facial id is kept even on a base that hides it.
 */
export function sanitizeAvatar(input: unknown): AvatarConfig {
  const fallback = defaultAvatar();
  if (input == null || typeof input !== "object" || Array.isArray(input)) return fallback;
  let serialized: string;
  try {
    serialized = JSON.stringify(input);
  } catch {
    return fallback;
  }
  if (typeof serialized !== "string" || serialized.length > AVATAR_MAX_BYTES) return fallback;

  const raw = input as Record<string, unknown>;
  const baseValue = raw.base;
  const base: BaseId =
    typeof baseValue === "string" && baseValue.length <= 32 && isBaseId(baseValue) ? baseValue : "young_man";

  const skinValue = raw.skin;
  const skin: SkinId =
    typeof skinValue === "string" && skinValue.length <= 32 && isSkinId(skinValue) ? skinValue : "skin_3";

  const hairRaw = raw.hair;
  const hair =
    typeof hairRaw === "string" && hairRaw.length <= 32 && HAIR_IDS.has(hairRaw) && hairRaw.startsWith(`${base}_`)
      ? hairRaw
      : hairForBase(base, "default");

  const clothRaw = raw.cloth;
  const cloth =
    typeof clothRaw === "string" && clothRaw.length <= 32 && CLOTH_IDS.has(clothRaw) && clothRaw.startsWith(`${base}_`)
      ? clothRaw
      : clothForBase(base, "default");

  const facialRaw = raw.facial;
  const facial =
    facialRaw == null
      ? null
      : typeof facialRaw === "string" && facialRaw.length <= 32 && isFacialId(facialRaw)
        ? facialRaw
        : null;

  return {
    base,
    skin,
    hair,
    facial,
    cloth,
    hat: readOptional(raw.hat, HAT_IDS),
    glasses: readOptional(raw.glasses, GLASSES_IDS),
    necklace: readOptional(raw.necklace, NECK_IDS),
    earrings: readOptional(raw.earrings, EAR_IDS),
  };
}

/** Relative paths under /avatars for the layers this avatar actually paints. */
export function equippedLayerPaths(avatar: AvatarConfig): string[] {
  const clean = sanitizeAvatar(avatar);
  const paths = [`bases/${clean.base}${clean.hat ? "_underhat" : ""}.webp`];
  if (clean.necklace) paths.push(`accessories/${clean.necklace}.webp`);
  if (clean.facial && supportsFacial(clean.base)) paths.push(`facial/${clean.facial}.webp`);
  if (clean.earrings) {
    paths.push(`accessories/${clean.earrings}_left.webp`);
    paths.push(`accessories/${clean.earrings}_right.webp`);
  }
  if (clean.glasses) paths.push(`accessories/${clean.glasses}.webp`);
  if (clean.hat) paths.push(`accessories/${clean.hat}.webp`);
  return paths;
}

export function showsFacial(avatar: AvatarConfig): boolean {
  return Boolean(avatar.facial && supportsFacial(avatar.base));
}
