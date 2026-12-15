import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

/**
 * Lightest and darkest pixels behind each secondary-text run, sampled in Chrome
 * with the text hidden. The box is the text node's own bounds (not an average
 * of the page gradient) on the home and game screens.
 *
 * Tagline and inactive tabs sit on the page gradient. The lightest pixel in
 * that box is still the teal glow, not the cream stop. Panel copy and crossed
 * digits sit on cream or white, which are lighter and therefore an easier pair
 * for this dark token.
 */
const BACKGROUNDS = [
  { name: "tagline 360 lightest", hex: "#c7e2d6", kind: "lightest" },
  { name: "tagline 390 lightest", hex: "#c4e2d7", kind: "lightest" },
  { name: "History tab 360 lightest", hex: "#e3e4da", kind: "lightest" },
  { name: "History tab 390 lightest", hex: "#e8e5df", kind: "lightest" },
  { name: "My code tab 360 lightest", hex: "#e1e5de", kind: "lightest" },
  { name: "My code tab 390 lightest", hex: "#e7e5df", kind: "lightest" },
  { name: "tagline 360 darkest", hex: "#dfd3c7", kind: "darkest" },
  { name: "tagline 390 darkest", hex: "#ddd3c6", kind: "darkest" },
  { name: "History tab 360 darkest", hex: "#deded6", kind: "darkest" },
  { name: "History tab 390 darkest", hex: "#dddfd6", kind: "darkest" },
  { name: "My code tab 360 darkest", hex: "#dcdfd7", kind: "darkest" },
  { name: "My code tab 390 darkest", hex: "#e1e1da", kind: "darkest" },
  { name: "white cell or placeholder", hex: "#ffffff", kind: "other" },
  { name: "cream panel", hex: "#fff8ef", kind: "other" },
] as const;

function channel(hex: string, offset: number): number {
  return parseInt(hex.slice(offset, offset + 2), 16);
}

function linear(channel8: number): number {
  const s = channel8 / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function contrastRatio(foreground: string, background: string): number {
  const luminance = (hex: string) =>
    0.2126 * linear(channel(hex, 1)) +
    0.7152 * linear(channel(hex, 3)) +
    0.0722 * linear(channel(hex, 5));
  const lighter = Math.max(luminance(foreground), luminance(background));
  const darker = Math.min(luminance(foreground), luminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

function mutedToken(): string {
  const css = readFileSync(path.join(import.meta.dirname, "../client/src/styles/global.css"), "utf8");
  const match = css.match(/--muted:\s*(#[0-9a-fA-F]{6})/);
  assert.ok(match, "global.css defines --muted");
  return match[1].toLowerCase();
}

describe("notes digit contrast", () => {
  test("possible and crossed digits clear 4.5:1 on white and on the notes panel", () => {
    const possible = "#0b3d4a";
    const crossed = "#b3322e";
    const muted = "#3a5862";
    const white = "#ffffff";
    const cream = "#fff8ef";
    assert.ok(contrastRatio(possible, white) >= 4.5);
    assert.ok(contrastRatio(crossed, white) >= 6.1);
    assert.ok(contrastRatio(muted, white) >= 4.5);
    assert.ok(contrastRatio(muted, cream) >= 4.5);
    assert.ok(contrastRatio(possible, "#e8faf6") >= 4.5);
    const tint = blendOver("#1f8a7a", 0.12, white);
    assert.ok(contrastRatio(possible, tint) >= 4.5, `navy on lock tint ${tint}`);
    const lightest = BACKGROUNDS.filter((sample) => sample.kind === "lightest");
    for (const sample of lightest) {
      const blended = blendOver(cream, 0.92, sample.hex);
      assert.ok(contrastRatio(possible, blended) >= 4.5, `${possible} on panel over ${sample.hex}`);
      assert.ok(contrastRatio(crossed, blended) >= 4.5, `${crossed} on panel over ${sample.hex}`);
      assert.ok(contrastRatio(possible, sample.hex) >= 4.7, `${possible} on ${sample.hex}`);
      assert.ok(contrastRatio(muted, sample.hex) >= 4.7, `${muted} on ${sample.hex}`);
    }
  });
});

function blendOver(top: string, alpha: number, bottom: string): string {
  const mix = (offset: number) =>
    Math.round(channel(top, offset) * alpha + channel(bottom, offset) * (1 - alpha));
  const hex = (value: number) => value.toString(16).padStart(2, "0");
  return `#${hex(mix(1))}${hex(mix(3))}${hex(mix(5))}`;
}

describe("muted text contrast", () => {
  test("clears 4.7:1 on the lightest gradient pixel behind each text", () => {
    const muted = mutedToken();
    const measured = BACKGROUNDS.map((background) => ({
      ...background,
      ratio: contrastRatio(muted, background.hex),
    }));
    for (const sample of measured) {
      console.log(`${sample.name} ${muted} on ${sample.hex} = ${sample.ratio.toFixed(3)}:1`);
      const floor = sample.kind === "lightest" ? 4.7 : 4.5;
      assert.ok(
        sample.ratio >= floor,
        `${sample.name} is ${sample.ratio.toFixed(3)}:1`,
      );
    }
    const lightest = measured.filter((sample) => sample.kind === "lightest");
    const lowestLightest = lightest.reduce((min, sample) => sample.ratio < min.ratio ? sample : min);
    assert.equal(lowestLightest.name, "tagline 390 lightest");
    assert.ok(lowestLightest.ratio >= 4.7);
  });
});
