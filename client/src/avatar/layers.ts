import { equippedLayerPaths, sanitizeAvatar, type AvatarConfig } from "../../../shared/avatar";

const preloaded = new Set<string>();

export function avatarUrl(relativePath: string): string {
  return `/avatars/${relativePath}`;
}

export function layerUrls(avatar: AvatarConfig): string[] {
  return equippedLayerPaths(sanitizeAvatar(avatar)).map(avatarUrl);
}

/** Warm the equipped layers of people already in the room. Shop thumbs load with their tab. */
export function preloadAvatar(avatar: AvatarConfig): void {
  if (typeof Image === "undefined") return;
  for (const url of layerUrls(avatar)) {
    if (preloaded.has(url)) continue;
    preloaded.add(url);
    const image = new Image();
    image.decoding = "async";
    image.src = url;
  }
}

export function firstGrapheme(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "?";
  const Segmenter = (Intl as { Segmenter?: typeof Intl.Segmenter }).Segmenter;
  if (Segmenter) {
    const segmenter = new Segmenter(undefined, { granularity: "grapheme" });
    const first = segmenter.segment(trimmed)[Symbol.iterator]().next().value;
    if (first?.segment) return first.segment;
  }
  return Array.from(trimmed)[0] ?? "?";
}

const BADGE_COLORS = ["#1a7f6e", "#0b3d4a", "#8a4b2f", "#6b3f88", "#1d4e89", "#8a5a12"];

export function badgeColor(name: string): string {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return BADGE_COLORS[hash % BADGE_COLORS.length];
}
