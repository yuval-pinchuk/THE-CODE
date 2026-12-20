import type { AvatarConfig, SkinId } from "../../../shared/avatar";

const SKIN_TARGETS: Record<Exclude<SkinId, "skin_3">, [number, number, number]> = {
  skin_1: [236, 206, 188],
  skin_2: [224, 172, 132],
  skin_4: [176, 114, 74],
  skin_5: [132, 80, 50],
  skin_6: [78, 48, 32],
};

const CLOTH_TARGETS: Record<"color1" | "color2" | "color3", [number, number, number]> = {
  color1: [26, 127, 110],
  color2: [196, 72, 48],
  color3: [28, 58, 112],
};

const cache = new Map<string, string>();

function clamp(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function luma(r: number, g: number, b: number): number {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function isSkin(r: number, g: number, b: number): boolean {
  return r > 130 && r > g + 25 && r > b + 40 && g > b && b < 180;
}

function scaleTo(target: [number, number, number], light: number, pivot: number): [number, number, number] {
  const factor = light / pivot;
  return [clamp(target[0] * factor), clamp(target[1] * factor), clamp(target[2] * factor)];
}

function altHair(r: number, g: number, b: number): [number, number, number] {
  const light = luma(r, g, b);
  const chroma = Math.max(r, g, b) - Math.min(r, g, b);
  if (chroma < 36 && light > 0.35) return scaleTo([118, 68, 42], light, 0.55);
  return scaleTo([148, 62, 34], Math.min(1, light * 1.4 + 0.08), 0.28);
}

function clothVariant(cloth: string): "default" | "color1" | "color2" | "color3" {
  if (cloth.endsWith("_color1")) return "color1";
  if (cloth.endsWith("_color2")) return "color2";
  if (cloth.endsWith("_color3")) return "color3";
  return "default";
}

/** Recolor skin, hair, and clothing on the WebP pixels. The default look is the original file. */
export function paintBase(image: CanvasImageSource, avatar: AvatarConfig): string | null {
  const skin = avatar.skin;
  const hairAlt = avatar.hair.endsWith("_alt");
  const cloth = clothVariant(avatar.cloth);
  if (skin === "skin_3" && !hairAlt && cloth === "default") return null;
  const key = `${avatar.base}|${avatar.hat ? "hat" : "full"}|${skin}|${avatar.hair}|${avatar.cloth}`;
  const cached = cache.get(key);
  if (cached) return cached;
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(image, 0, 0, 256, 256);
  const frame = context.getImageData(0, 0, 256, 256);
  const data = frame.data;
  const skinTarget = skin === "skin_3" ? null : SKIN_TARGETS[skin];
  const clothTarget = cloth === "default" ? null : CLOTH_TARGETS[cloth];
  for (let y = 0; y < 256; y += 1) {
    for (let x = 0; x < 256; x += 1) {
      const index = (y * 256 + x) * 4;
      if (data[index + 3] < 20) continue;
      const r = data[index];
      const g = data[index + 1];
      const b = data[index + 2];
      let next: [number, number, number] | null = null;
      if (clothTarget && y >= 192) next = scaleTo(clothTarget, luma(r, g, b), 0.42);
      else if (skinTarget && y < 198 && isSkin(r, g, b)) next = scaleTo(skinTarget, luma(r, g, b), 0.52);
      else if (hairAlt && y < 170 && !isSkin(r, g, b)) next = altHair(r, g, b);
      if (!next) continue;
      data[index] = next[0];
      data[index + 1] = next[1];
      data[index + 2] = next[2];
    }
  }
  context.putImageData(frame, 0, 0);
  const url = canvas.toDataURL("image/png");
  cache.set(key, url);
  return url;
}
