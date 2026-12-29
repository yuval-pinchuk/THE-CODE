/**
 * Dark board themes (blueprint / obsidian / vault) must map game-screen chrome
 * text to --bt-ink / --bt-muted / --bt-wrong so Classic navy and muted never
 * sit on dark canvases. Pure-node: parse tokens.css, resolve hex, assert WCAG.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

const repoRoot = path.join(import.meta.dirname, "..");
const tokensPath = path.join(repoRoot, "client/src/styles/tokens.css");
const globalPath = path.join(repoRoot, "client/src/styles/global.css");

const DARK_THEMES = ["blueprint", "obsidian", "vault"] as const;
type DarkTheme = (typeof DARK_THEMES)[number];

/** Selectors that must consume theme text tokens (not Classic navy/muted). */
const INK_SELECTORS = [
  ".brand",
  ".target-chip",
  ".banner",
  ".panel h2",
  ".btn-ghost",
  ".btn-secondary",
] as const;

const MUTED_SELECTORS = [
  ".tagline",
  ".toggle button",
  ".notes-instruction",
  ".deduction-reset[aria-disabled=\"true\"]",
] as const;

function channel(hex: string, offset: number): number {
  return parseInt(hex.slice(offset, offset + 2), 16);
}

function linear(channel8: number): number {
  const s = channel8 / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function contrastRatio(foreground: string, background: string): number {
  const luminance = (hex: string) =>
    0.2126 * linear(channel(hex, 1)) +
    0.7152 * linear(channel(hex, 3)) +
    0.0722 * linear(channel(hex, 5));
  const lighter = Math.max(luminance(foreground), luminance(background));
  const darker = Math.min(luminance(foreground), luminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

function blendOver(top: string, alpha: number, bottom: string): string {
  const mix = (offset: number) =>
    Math.round(channel(top, offset) * alpha + channel(bottom, offset) * (1 - alpha));
  const hex = (value: number) => value.toString(16).padStart(2, "0");
  return `#${hex(mix(1))}${hex(mix(3))}${hex(mix(5))}`;
}

function parseHex(value: string): string | null {
  const m = value.trim().match(/^#([0-9a-fA-F]{6})\b/);
  return m ? `#${m[1].toLowerCase()}` : null;
}

function parseRgba(value: string): { hex: string; alpha: number } | null {
  const m = value.trim().match(
    /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/,
  );
  if (!m) return null;
  const hex = (n: string) => Number(n).toString(16).padStart(2, "0");
  return {
    hex: `#${hex(m[1])}${hex(m[2])}${hex(m[3])}`,
    alpha: m[4] === undefined ? 1 : Number(m[4]),
  };
}

/** Resolve a token value that is either #hex or rgba(...) over a solid canvas. */
function resolveColor(raw: string, canvas: string): string {
  const hex = parseHex(raw);
  if (hex) return hex;
  const rgba = parseRgba(raw);
  if (rgba) return blendOver(rgba.hex, rgba.alpha, canvas);
  throw new Error(`Unsupported color value: ${raw}`);
}

type ThemeTokens = {
  canvas: string;
  panel: string;
  ink: string;
  muted: string;
  wrong: string;
  toggleBg: string;
  chipBg: string;
};

function extractThemeBlock(css: string, theme: DarkTheme): string {
  const re = new RegExp(
    `\\[data-board-theme="${theme}"\\]\\s*\\{([\\s\\S]*?)\\n\\}`,
  );
  const match = css.match(re);
  assert.ok(match, `tokens.css defines [data-board-theme="${theme}"]`);
  return match[1];
}

function readVar(block: string, name: string): string {
  const re = new RegExp(`--${name}:\\s*([^;]+);`);
  const match = block.match(re);
  assert.ok(match, `theme block defines --${name}`);
  return match[1].trim();
}

function loadThemeTokens(css: string, theme: DarkTheme): ThemeTokens {
  const block = extractThemeBlock(css, theme);
  const canvasRaw = readVar(block, "bt-canvas");
  const canvas = parseHex(canvasRaw);
  assert.ok(canvas, `${theme} --bt-canvas is hex`);
  return {
    canvas,
    panel: resolveColor(readVar(block, "bt-panel"), canvas),
    ink: parseHex(readVar(block, "bt-ink"))!,
    muted: parseHex(readVar(block, "bt-muted"))!,
    wrong: parseHex(readVar(block, "bt-wrong"))!,
    toggleBg: resolveColor(readVar(block, "bt-toggle-bg"), canvas),
    chipBg: parseHex(readVar(block, "bt-chip-bg"))!,
  };
}

function assertWired(css: string, selector: string, prop: string, token: string) {
  // Allow the rule to span a short block; require the token var() on the property.
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(
    `\\[data-board-theme\\]\\s*${escaped}\\s*\\{[^}]*${prop}\\s*:\\s*var\\(--${token}\\)`,
    "m",
  );
  assert.match(
    css,
    re,
    `[data-board-theme] ${selector} must set ${prop}: var(--${token})`,
  );
}

describe("dark board-theme game-screen text contrast", () => {
  const tokensCss = readFileSync(tokensPath, "utf8");
  const globalCss = readFileSync(globalPath, "utf8");

  test("Classic game-screen rules stay on navy/muted/Lock coral (pixel-identical)", () => {
    assert.match(globalCss, /\.brand\s*\{[^}]*color:\s*var\(--navy\)/m);
    assert.match(globalCss, /\.brand span\s*\{[^}]*color:\s*#b3322e/m);
    assert.match(globalCss, /\.tagline\s*\{[^}]*color:\s*var\(--muted\)/m);
    assert.match(globalCss, /\.target-chip\s*\{[^}]*color:\s*var\(--navy\)/m);
    assert.match(globalCss, /\.banner\s*\{[^}]*color:\s*var\(--navy\)/m);
    assert.match(globalCss, /\.toggle button\s*\{[^}]*color:\s*var\(--muted\)/m);
    assert.match(globalCss, /\.panel h2\s*\{[^}]*color:\s*var\(--navy\)/m);
    assert.match(globalCss, /\.notes-instruction\s*\{[^}]*color:\s*var\(--muted\)/m);
    assert.match(globalCss, /\.btn-ghost\s*\{[^}]*color:\s*var\(--navy\)/m);
    assert.match(globalCss, /\.btn-secondary\s*\{[^}]*color:\s*var\(--navy\)/m);
    assert.match(globalCss, /\.btn-secondary\s*\{[^}]*border:\s*2px solid var\(--navy\)/m);
    assert.match(
      globalCss,
      /\.deduction-reset\[aria-disabled="true"\]\s*\{[^}]*color:\s*#3a5862/m,
    );
  });

  test("tokens.css wires ink/muted/wrong onto failing game-screen selectors", () => {
    for (const sel of INK_SELECTORS) {
      assertWired(tokensCss, sel, "color", "bt-ink");
    }
    assertWired(tokensCss, ".btn-secondary", "border-color", "bt-ink");
    for (const sel of MUTED_SELECTORS) {
      assertWired(tokensCss, sel, "color", "bt-muted");
    }
    assertWired(tokensCss, ".deduction-reset[aria-disabled=\"true\"]", "border-color", "bt-muted");
    assertWired(tokensCss, ".brand span", "color", "bt-wrong");
    assertWired(tokensCss, ".target-chip strong", "color", "bt-wrong");
  });

  for (const theme of DARK_THEMES) {
    test(`${theme}: ink/muted/wrong clear WCAG against canvas, panel, tab, chip`, () => {
      const t = loadThemeTokens(tokensCss, theme);
      const surfaces: Array<{ name: string; bg: string }> = [
        { name: "canvas", bg: t.canvas },
        { name: "panel", bg: t.panel },
        { name: "tab (toggle bg)", bg: t.toggleBg },
        { name: "chip bg", bg: t.chipBg },
      ];

      for (const surface of surfaces) {
        const inkRatio = contrastRatio(t.ink, surface.bg);
        const mutedRatio = contrastRatio(t.muted, surface.bg);
        const wrongRatio = contrastRatio(t.wrong, surface.bg);
        assert.ok(
          inkRatio >= 4.5,
          `${theme} --bt-ink on ${surface.name} is ${inkRatio.toFixed(2)}:1 (need 4.5)`,
        );
        assert.ok(
          mutedRatio >= 4.5,
          `${theme} --bt-muted on ${surface.name} is ${mutedRatio.toFixed(2)}:1 (need 4.5)`,
        );
        // Lock / brand accent is large text (≥ 24px or ≥ 18.66px bold) → 3:1.
        assert.ok(
          wrongRatio >= 3,
          `${theme} --bt-wrong (Lock) on ${surface.name} is ${wrongRatio.toFixed(2)}:1 (need 3)`,
        );
        // Brand / panel h2 also use ink as large text; 4.5 already covers 3:1.
        console.log(
          `${theme} ${surface.name}: ink ${inkRatio.toFixed(2)} muted ${mutedRatio.toFixed(2)} wrong ${wrongRatio.toFixed(2)} on ${surface.bg}`,
        );
      }
    });
  }

  test("victory celebration dialog pins Classic navy/ink/muted on cream under dark themes", () => {
    // Cream modal must NOT use dark-theme --bt-ink (≈1:1 on cream).
    assert.match(
      tokensCss,
      /\[data-board-theme\]\s*\.celebration-modal\s+\.btn-ghost\s*\{[^}]*color:\s*var\(--navy\)/,
    );
    assert.match(
      tokensCss,
      /\[data-board-theme\]\s*\.celebration-modal\s+\.celebration-title\s*\{[^}]*color:\s*var\(--navy\)/,
    );
    assert.match(
      tokensCss,
      /\[data-board-theme\]\s*\.celebration-modal\s+\.celebration-sub/,
    );
    assert.match(
      tokensCss,
      /\[data-board-theme\]\s*\.celebration-modal\s+\.results-coins\s*\{[^}]*color:\s*var\(--ink\)/,
    );
    assert.match(globalCss, /\.modal\s*\{[^}]*background:\s*var\(--cream\)/m);
    assert.match(globalCss, /\.celebration-title\s*\{[^}]*color:\s*var\(--navy\)/m);
    assert.match(globalCss, /\.btn-ghost\s*\{[^}]*color:\s*var\(--navy\)/m);
  });

  for (const theme of DARK_THEMES) {
    test(`${theme}: victory dialog text/buttons ≥ 4.5:1 on cream (not theme ink)`, () => {
      const t = loadThemeTokens(tokensCss, theme);
      const cream = "#fff8ef";
      const classicNavy = "#0b3d4a";
      const classicInk = "#12323c";
      const classicMuted = "#3a5862";

      const beforeBtn = contrastRatio(t.ink, cream);
      const afterBtn = contrastRatio(classicNavy, cream);
      const afterTitle = contrastRatio(classicNavy, cream);
      const afterSub = contrastRatio(classicMuted, cream);
      const afterCoins = contrastRatio(classicInk, cream);

      assert.ok(
        beforeBtn < 4.5,
        `${theme} documents the bug: theme ink on cream is ${beforeBtn.toFixed(2)}:1`,
      );
      assert.ok(
        afterBtn >= 4.5,
        `${theme} ghost button navy on cream is ${afterBtn.toFixed(2)}:1 (need 4.5)`,
      );
      assert.ok(afterTitle >= 4.5, `${theme} title ${afterTitle.toFixed(2)}:1`);
      assert.ok(afterSub >= 4.5, `${theme} subtitle ${afterSub.toFixed(2)}:1`);
      assert.ok(afterCoins >= 4.5, `${theme} coins ${afterCoins.toFixed(2)}:1`);
      console.log(
        `${theme} victory dialog cream: before ink ${beforeBtn.toFixed(2)} → after navy ${afterBtn.toFixed(2)} (title ${afterTitle.toFixed(2)} sub ${afterSub.toFixed(2)} coins ${afterCoins.toFixed(2)})`,
      );
    });
  }
});
