import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

/**
 * UX review C-01: the settings switch looked the same on and off (white track
 * in both states). These checks lock the approved colors for both states, the
 * plain white on-state thumb without a check mark, the same styling for every
 * switch including a disabled one, logical (RTL-safe) positioning, and the
 * switch semantics. The same SwitchRow renders in the full-screen settings and
 * in the mid-game bottom sheet.
 */

const root = path.resolve(import.meta.dirname, "..");
const css = readFileSync(path.join(root, "client/src/styles/global.css"), "utf8");
const tsx = readFileSync(path.join(root, "client/src/components/SettingsScreen.tsx"), "utf8");

function block(selector: string): string {
  const start = css.indexOf(`\n${selector} {`);
  assert.ok(start >= 0, `missing CSS rule ${selector}`);
  const end = css.indexOf("}", start);
  return css.slice(start, end);
}

function channel(hex: string, offset: number): number {
  return parseInt(hex.slice(offset, offset + 2), 16);
}

function luminance(hex: string): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(channel(hex, 1)) + 0.7152 * lin(channel(hex, 3)) + 0.0722 * lin(channel(hex, 5));
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe("settings switch on/off appearance (C-01)", () => {
  test("off: white track, #5f6b75 border and thumb, at the inline start", () => {
    const track = block(".settings-switch");
    assert.match(track, /border:\s*2px solid #5f6b75/);
    assert.match(track, /background:\s*#ffffff/);
    const thumb = block(".settings-switch::after");
    assert.match(thumb, /background:\s*#5f6b75/);
    assert.match(thumb, /inset-inline-start:\s*3px/);
    assert.doesNotMatch(thumb, /background-image/);
  });

  test("on: #1a7f6e track, #146357 border, plain white thumb with no check mark, at the inline end", () => {
    const track = block('.settings-switch[data-on="true"]');
    assert.match(track, /background:\s*#1a7f6e/);
    assert.match(track, /border-color:\s*#146357/);
    const thumb = block('.settings-switch[data-on="true"]::after');
    assert.match(thumb, /background:\s*#ffffff/);
    assert.match(thumb, /inset-inline-start:\s*auto/);
    assert.match(thumb, /inset-inline-end:\s*3px/);
    assert.doesNotMatch(thumb, /background-image/);
    assert.doesNotMatch(thumb, /content:\s*["'][^"']+["']/);
  });

  test("all switches share one style: no disabled or other override of the switch colors", () => {
    const selectors = [...css.matchAll(/([^{}]*\.settings-switch[^{}]*)\{/g)].map((m) => m[1].trim());
    const allowed = new Set([
      ".settings-switch",
      ".settings-switch::after",
      '.settings-switch[data-on="true"]',
      '.settings-switch[data-on="true"]::after',
      ".settings-row:focus-visible .settings-switch",
      ".settings-switch,\n  .settings-switch::after",
    ]);
    for (const sel of selectors) {
      for (const part of sel.split(",").map((x) => x.trim())) {
        if (!part.includes(".settings-switch")) continue;
        assert.ok(
          allowed.has(sel) || allowed.has(part),
          `unexpected switch style rule: ${part}`,
        );
      }
    }
    assert.doesNotMatch(css, /\[aria-disabled="true"\][^{]*\.settings-switch/);
    // Every settings switch is the same SwitchRow element.
    const switches = tsx.match(/className="settings-switch"/g) ?? [];
    assert.equal(switches.length, 1);
    // Notify + Vibration + Game sounds (Wave 1) + Hide presence (#109) + Stats privacy (#111).
    assert.equal((tsx.match(/<SwitchRow\b/g) ?? []).length, 5);
  });

  test("positioning uses logical properties only, so Hebrew RTL mirrors it", () => {
    for (const sel of [".settings-switch::after", '.settings-switch[data-on="true"]::after']) {
      assert.doesNotMatch(block(sel), /(^|\s)(left|right):/m);
    }
  });

  test("on and off tracks and the non-text parts meet 3:1", () => {
    assert.ok(contrast("#1a7f6e", "#ffffff") >= 3);
    assert.ok(contrast("#5f6b75", "#ffffff") >= 3);
    assert.ok(contrast("#5f6b75", "#fff8ef") >= 3);
    assert.ok(contrast("#146357", "#fff8ef") >= 3);
    assert.ok(contrast("#1a7f6e", "#fff8ef") >= 3);
  });

  test("keeps role=switch, aria-checked and data-on", () => {
    assert.match(tsx, /role="switch"/);
    assert.match(tsx, /aria-checked=\{checked\}/);
    assert.match(tsx, /className="settings-switch" data-on=\{checked \? "true" : "false"\}/);
    assert.match(tsx, /midGame \? "settings-sheet" : "settings-panel"/);
  });
});
