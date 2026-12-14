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
