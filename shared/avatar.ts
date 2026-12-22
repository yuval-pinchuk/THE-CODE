export const BG_IDS = ["circle_mint", "circle_cream"] as const;
export type BgId = (typeof BG_IDS)[number];

export const BODY_IDS = [
  "body_teal",
  "body_coral",
  "body_navy",
  "body_orange",
  "body_plum",
  "body_sage",
  "body_sky",
  "body_graphite",
] as const;
export type BodyId = (typeof BODY_IDS)[number];

export const BODY_NAMES: Record<BodyId, { en: string; he: string }> = {
  body_teal: { en: "Teal", he: "טורקיז" },
  body_coral: { en: "Coral Red", he: "קורל-אדום" },
  body_navy: { en: "Navy", he: "נייבי" },
  body_orange: { en: "Orange", he: "כתום" },
  body_plum: { en: "Plum", he: "שזיף" },
  body_sage: { en: "Sage", he: "מרווה" },
  body_sky: { en: "Sky Blue", he: "תכלת" },
  body_graphite: { en: "Graphite", he: "גרפיט" },
};

export const FACE_IDS = [
  "face_happy",
  "face_wink",
  "face_cool",
  "face_starry",
  "face_surprised",
  "face_calm",
] as const;
export type FaceId = (typeof FACE_IDS)[number];

export const FACE_NAMES: Record<FaceId, { en: string; he: string }> = {
  face_happy: { en: "Happy", he: "שמח" },
  face_wink: { en: "Wink", he: "קורץ" },
  face_cool: { en: "Cool", he: "קול" },
  face_starry: { en: "Starry", he: "נלהב" },
  face_surprised: { en: "Surprised", he: "מופתע" },
  face_calm: { en: "Calm", he: "רגוע" },
};

export const SHOP_SLOTS = ["hat", "glasses", "finish", "side"] as const;
export type ShopSlot = (typeof SHOP_SLOTS)[number];
export type ItemTier = "free" | "common" | "rare" | "legendary";
export type SideLayerSlot = "side_behind" | "side_over";

export interface ShopItem {
  id: string;
  slot: ShopSlot;
  price: number;
  tier: ItemTier;
  nameEn: string;
  nameHe: string;
  layerSlot?: SideLayerSlot;
  /** Achievement-only cosmetic; never purchasable with coins (#112). */
  exclusive?: boolean;
  hidesShackle?: boolean;
  replacesBody?: boolean;
}

export const SHOP_ITEMS: readonly ShopItem[] = [
  { id: "hat_wizard", slot: "hat", price: 0, tier: "free", nameEn: "Wizard Hat", nameHe: "כובע קוסם", hidesShackle: true },
  { id: "hat_beanie", slot: "hat", price: 150, tier: "common", nameEn: "Knit Beanie", nameHe: "כובע צמר", hidesShackle: true },
  { id: "hat_fedora", slot: "hat", price: 1000, tier: "rare", nameEn: "Detective Fedora", nameHe: "מגבעת בלש", hidesShackle: true },
  { id: "hat_crown", slot: "hat", price: 3200, tier: "legendary", nameEn: "Gold Crown", nameHe: "כתר זהב", hidesShackle: true },
  {
    id: "hat_laurel",
    slot: "hat",
    price: 0,
    tier: "legendary",
    nameEn: "Golden Laurel Crown",
    nameHe: "זר דפנה מוזהב",
    exclusive: true,
    hidesShackle: true,
  },
  { id: "glasses_round", slot: "glasses", price: 0, tier: "free", nameEn: "Round Glasses", nameHe: "משקפיים עגולים" },
  { id: "glasses_aviator", slot: "glasses", price: 180, tier: "common", nameEn: "Aviator Sunglasses", nameHe: "משקפי טייסים" },
  { id: "glasses_star", slot: "glasses", price: 950, tier: "rare", nameEn: "Star Glasses", nameHe: "משקפי כוכב" },
  { id: "glasses_cyber", slot: "glasses", price: 1000, tier: "rare", nameEn: "Cyber Visor", nameHe: "מגן סייבר" },
  {
    id: "glasses_monocle_gold",
    slot: "glasses",
    price: 0,
    tier: "legendary",
    nameEn: "Golden Monocle",
    nameHe: "מונוקל מוזהב",
    exclusive: true,
  },
  { id: "finish_chrome", slot: "finish", price: 150, tier: "common", nameEn: "Chrome Titanium", nameHe: "כרום טיטניום", replacesBody: true },
  { id: "finish_cyber", slot: "finish", price: 200, tier: "common", nameEn: "Neon Carbon", nameHe: "קרבון ניאון", replacesBody: true },
  { id: "finish_gold", slot: "finish", price: 950, tier: "rare", nameEn: "Brushed Gold", nameHe: "זהב טהור מוברש", replacesBody: true },
  { id: "finish_diamond", slot: "finish", price: 3500, tier: "legendary", nameEn: "Diamond Crystal", nameHe: "קריסטל יהלום", replacesBody: true },
  {
    id: "finish_obsidian_gold",
    slot: "finish",
    price: 0,
    tier: "legendary",
    nameEn: "Obsidian Gold",
    nameHe: "אובסידיאן וזהב",
    exclusive: true,
    replacesBody: true,
  },
  { id: "side_antennas", slot: "side", price: 120, tier: "common", nameEn: "Cyber Antennas", nameHe: "אנטנות סייבר", layerSlot: "side_behind" },
  { id: "side_headphones", slot: "side", price: 180, tier: "common", nameEn: "Gaming Headphones", nameHe: "אוזניות גיימינג", layerSlot: "side_over" },
  { id: "side_wings", slot: "side", price: 950, tier: "rare", nameEn: "Jet Wings", nameHe: "כנפי סילון", layerSlot: "side_behind" },
] as const;

export const STARTER_ITEM_IDS: readonly string[] = SHOP_ITEMS
  .filter((item) => item.price === 0 && !item.exclusive)
  .map((item) => item.id);

export const EXCLUSIVE_SHOP_ITEM_IDS: readonly string[] = SHOP_ITEMS
  .filter((item) => item.exclusive)
  .map((item) => item.id);

export const RENDER_Z_ORDER = [
  "bg",
  "side_behind",
  "body_or_finish",
  "side_over",
  "shackle_if_no_hat",
  "face",
  "glasses",
  "hat",
] as const;

export interface AvatarConfig {
  bg: BgId;
  body: BodyId;
  face: FaceId;
  hat: string | null;
  glasses: string | null;
  finish: string | null;
  side: string | null;
}

export const AVATAR_MAX_BYTES = 512;
export const AVATAR_FIELD_MAX_LEN = 32;
export const LAYER_MAX_BYTES = 15_000;
export const COMPOSITE_MAX_BYTES = 80_000;

const BG_SET = new Set<string>(BG_IDS);
const BODY_SET = new Set<string>(BODY_IDS);
const FACE_SET = new Set<string>(FACE_IDS);
const SHOP_BY_ID = new Map<string, ShopItem>(SHOP_ITEMS.map((item) => [item.id, item]));

export function shopItem(id: string): ShopItem | undefined {
  return SHOP_BY_ID.get(id);
}

export function itemsForSlot(slot: ShopSlot): ShopItem[] {
  return SHOP_ITEMS.filter((item) => item.slot === slot);
}

export function defaultAvatar(): AvatarConfig {
  return {
    bg: "circle_mint",
    body: "body_teal",
    face: "face_happy",
    hat: null,
    glasses: null,
    finish: null,
    side: null,
  };
}

export function botAvatar(): AvatarConfig {
  return {
    bg: "circle_cream",
    body: "body_graphite",
    face: "face_cool",
    hat: null,
    glasses: "glasses_round",
    finish: null,
    side: "side_antennas",
  };
}

function readString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (value.length === 0 || value.length > AVATAR_FIELD_MAX_LEN) return null;
  return value;
}

function readSlot(value: unknown, slot: ShopSlot): string | null {
  const id = readString(value);
  if (!id) return null;
  const item = SHOP_BY_ID.get(id);
  return item && item.slot === slot ? item.id : null;
}

function serializedBytes(raw: unknown): number {
  try {
    const text = JSON.stringify(raw);
    if (typeof text !== "string") return Infinity;
    return typeof TextEncoder !== "undefined" ? new TextEncoder().encode(text).length : text.length * 2;
  } catch {
    return Infinity;
  }
}

/**
 * Validates and normalizes any avatar payload (including legacy human-avatar saves)
 * into a clean Lock-Bot AvatarConfig. Unknown/legacy fields fall back safely without throwing.
 */
export function sanitizeAvatar(raw: unknown): AvatarConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return defaultAvatar();
  if (serializedBytes(raw) > AVATAR_MAX_BYTES) return defaultAvatar();
  const obj = raw as Record<string, unknown>;
  const bgRaw = readString(obj.bg);
  const bg: BgId = bgRaw && BG_SET.has(bgRaw) ? (bgRaw as BgId) : "circle_mint";
  const bodyRaw = readString(obj.body);
  const body: BodyId = bodyRaw && BODY_SET.has(bodyRaw) ? (bodyRaw as BodyId) : "body_teal";
  const faceRaw = readString(obj.face);
  const face: FaceId = faceRaw && FACE_SET.has(faceRaw) ? (faceRaw as FaceId) : "face_happy";
  return {
    bg,
    body,
    face,
    hat: readSlot(obj.hat, "hat"),
    glasses: readSlot(obj.glasses, "glasses"),
    finish: readSlot(obj.finish, "finish"),
    side: readSlot(obj.side, "side"),
  };
}

export function equipSlot(avatar: AvatarConfig, slot: ShopSlot, itemId: string | null): AvatarConfig {
  const next = itemId == null ? null : readSlot(itemId, slot);
  return { ...avatar, [slot]: next };
}

/**
 * Relative asset paths under /avatars/ in exact renderZOrder:
 * bg -> side_behind -> body_or_finish -> side_over -> shackle_if_no_hat -> face -> glasses -> hat
 */
export function equippedLayerPaths(avatar: AvatarConfig): string[] {
  const clean = sanitizeAvatar(avatar);
  const sideItem = clean.side ? SHOP_BY_ID.get(clean.side) : undefined;
  const paths: string[] = [`bg/${clean.bg}.webp`];
  if (sideItem && sideItem.layerSlot === "side_behind") {
    paths.push(`accessories/${sideItem.id}.webp`);
  }
  paths.push(clean.finish ? `accessories/${clean.finish}.webp` : `bodies/${clean.body}.webp`);
  if (sideItem && sideItem.layerSlot === "side_over") {
    paths.push(`accessories/${sideItem.id}.webp`);
  }
  if (!clean.hat) {
    paths.push("shackle/shackle_gold.webp");
  }
  paths.push(`faces/${clean.face}.webp`);
  if (clean.glasses) {
    paths.push(`accessories/${clean.glasses}.webp`);
  }
  if (clean.hat) {
    paths.push(`accessories/${clean.hat}.webp`);
  }
  return paths;
}
