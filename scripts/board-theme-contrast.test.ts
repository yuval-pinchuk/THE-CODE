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
] as const;

/** New v74 state tokens required on :root and every dark theme. */
const STATE_TOKENS = [
  "bt-ghost-border",
  "bt-ghost-bg",
  "bt-disabled-fg",
  "bt-focus",
] as const;

/** Disabled secondary / focus ring: Classic navy on disabled gray. */
const DISABLED_BG = "#9bb4bb";
const CLASSIC_NAVY = "#0b3d4a";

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
    assert.match(globalCss, /\.wrong-solve-arm\s*\{[^}]*stroke:\s*#9e2f2a/m);
    assert.match(globalCss, /\.wrong-solve-label\s*\{[^}]*color:\s*var\(--ink\)/m);
  });

  test("Classic tagline, inactive tabs, wrong-solve arm/label clear WCAG", () => {
    // Tagline is 16px / weight 700 — not large text → 4.5:1.
    const muted = "#3a5862";
    const ink = "#12323c";
    // Same red as .hist-solve-wrong — clears ≥ 3.3:1 on settled header pink under the flash.
    const arm = "#9e2f2a";
    // Lightest/darkest pixels behind tagline & inactive tabs (text hidden), Classic cream gradient.
    const textSurfaces = [
      { name: "tagline 360 lightest", hex: "#c7e2d6" },
      { name: "tagline 390 lightest", hex: "#c4e2d7" },
      { name: "History tab 360 lightest", hex: "#e3e4da" },
      { name: "History tab 390 lightest", hex: "#e8e5df" },
      { name: "My code tab 360 lightest", hex: "#e1e5de" },
      { name: "My code tab 390 lightest", hex: "#e7e5df" },
      { name: "tagline 360 darkest", hex: "#dfd3c7" },
      { name: "History tab 360 darkest", hex: "#deded6" },
      { name: "My code tab 360 darkest", hex: "#dcdfd7" },
    ];
    for (const surface of textSurfaces) {
      const r = contrastRatio(muted, surface.hex);
      assert.ok(r >= 4.5, `Classic muted on ${surface.name} is ${r.toFixed(2)}:1 (need 4.5)`);
      console.log(`Classic muted on ${surface.name}: ${r.toFixed(2)}`);
    }
    // Settled header pink under coral flash (QA-sampled range) + older flash samples.
    // Spec: ≥ 3.3:1 vs the LIGHTEST settled bg adjacent to the arms; ≥ 3:1 elsewhere.
    const wrongSurfaces: Array<{ name: string; hex: string; armNeed: number }> = [
      { name: "settled lightest", hex: "#dcac9a", armNeed: 3.3 },
      { name: "settled mid", hex: "#d7a896", armNeed: 3 },
      { name: "settled darkest", hex: "#d3a491", armNeed: 3 },
      { name: "arm lightest", hex: "#f5c5b6", armNeed: 3 },
      { name: "arm darkest", hex: "#e0bbab", armNeed: 3 },
      { name: "label center", hex: "#f0c3b3", armNeed: 3 },
    ];
    for (const surface of wrongSurfaces) {
      const armRatio = contrastRatio(arm, surface.hex);
      const labelRatio = contrastRatio(ink, surface.hex);
      assert.ok(
        armRatio >= surface.armNeed,
        `Classic wrong-solve-arm on ${surface.name} is ${armRatio.toFixed(2)}:1 (need ${surface.armNeed})`,
      );
      assert.ok(
        labelRatio >= 4.5,
        `Classic wrong-solve-label on ${surface.name} is ${labelRatio.toFixed(2)}:1 (need 4.5)`,
      );
      console.log(
        `Classic wrong-solve ${surface.name}: arm ${armRatio.toFixed(2)} label ${labelRatio.toFixed(2)}`,
      );
    }
  });

  test("tokens.css wires ink/muted/wrong onto failing game-screen selectors", () => {
    for (const sel of INK_SELECTORS) {
      assertWired(tokensCss, sel, "color", "bt-ink");
    }
    assertWired(tokensCss, ".btn-secondary", "border-color", "bt-ink");
    for (const sel of MUTED_SELECTORS) {
      assertWired(tokensCss, sel, "color", "bt-muted");
    }
    assertWired(tokensCss, ".brand span", "color", "bt-wrong");
    assertWired(tokensCss, ".target-chip strong", "color", "bt-wrong");
    assertWired(tokensCss, ".wrong-solve-arm", "stroke", "bt-wrong");
    assertWired(tokensCss, ".wrong-solve-label", "color", "bt-ink");
  });

  test("v74 state tokens exist on :root and every dark theme", () => {
    const rootMatch = tokensCss.match(/:root\s*\{([\s\S]*?)\n\}/);
    assert.ok(rootMatch, ":root block exists");
    for (const name of STATE_TOKENS) {
      assert.match(rootMatch[1], new RegExp(`--${name}:`), `:root defines --${name}`);
    }
    for (const theme of DARK_THEMES) {
      const block = extractThemeBlock(tokensCss, theme);
      for (const name of STATE_TOKENS) {
        assert.match(block, new RegExp(`--${name}:`), `${theme} defines --${name}`);
      }
    }
  });

  test("v74 ghost / disabled / focus rules use state tokens after base", () => {
    assert.match(
      tokensCss,
      /\[data-board-theme\]\s*\.btn-ghost\s*\{[^}]*border:\s*2px solid var\(--bt-ghost-border\)/,
    );
    assert.match(
      tokensCss,
      /\[data-board-theme\]\s*\.btn-ghost\s*\{[^}]*background:\s*var\(--bt-ghost-bg\)/,
    );
    assert.match(
      tokensCss,
      /\[data-board-theme\]\s*\.btn-secondary:disabled[\s\S]*?color:\s*var\(--bt-disabled-fg\)/,
    );
    assert.match(
      tokensCss,
      /\[data-board-theme\]\s*\.btn-secondary\[aria-disabled="true"\][\s\S]*?color:\s*var\(--bt-disabled-fg\)/,
    );
    assert.match(
      tokensCss,
      /\[data-board-theme\]\s*\.deduction-reset\[aria-disabled="true"\][\s\S]*?color:\s*var\(--bt-disabled-fg\)/,
    );
    assert.match(
      tokensCss,
      /\[data-board-theme\]\s*:where\(button, a, \[role="switch"\], select\):focus-visible\s*\{[^}]*outline-color:\s*var\(--bt-focus\)/,
    );
    assert.match(
      tokensCss,
      /\[data-board-theme\]\s*\.modal\s*\.btn-ghost\s*\{[^}]*border:\s*none/,
    );
    assert.match(
      tokensCss,
      /\[data-board-theme\]\s*\.modal\s*:where\(button, a, select\):focus-visible\s*\{[^}]*outline-color:\s*#0b3d4a/,
    );
    // Guess cells stay Classic white — no theme remaps of .guess-slot.
    assert.doesNotMatch(tokensCss, /\[data-board-theme\][^{]*\.guess-slot/);
  });

  test("v74 theme lint: required --bt-* usage; no stray hardcoded navy under play selectors", () => {
    // Component rules under [data-board-theme] that set color/background/border
    // must prefer var(--bt-*) (cream .modal pins are the Classic exception).
    const playRules = [
      ...tokensCss.matchAll(
        /\[data-board-theme(?:="[^"]+")?\][^{]*\{[^}]+\}/g,
      ),
    ].map((m) => m[0]);
    assert.ok(playRules.length > 10, "expected themed play rules");

    const HARDCODED =
      /#0b3d4a|#12323c|rgba\(\s*11\s*,\s*61\s*,\s*74/i;
    const ALLOW_CLASSIC_PIN = /\.modal|bt-disabled-fg:\s*#0b3d4a|bt-focus:\s*#0b3d4a|--bt-disabled-fg|--bt-focus|background:\s*#9bb4bb/;

    for (const rule of playRules) {
      if (ALLOW_CLASSIC_PIN.test(rule)) continue;
      if (!/(?:color|background|border(?:-color)?|outline-color|stroke)\s*:/.test(rule)) {
        continue;
      }
      if (HARDCODED.test(rule) && !/var\(--bt-/.test(rule) && !/var\(--navy\)|var\(--ink\)|var\(--muted\)|var\(--cream\)/.test(rule)) {
        assert.fail(`hardcoded Classic color without token in: ${rule.slice(0, 120)}`);
      }
    }

    // Required state tokens must be referenced by play wiring.
    for (const name of ["bt-ghost-border", "bt-ghost-bg", "bt-disabled-fg", "bt-focus"]) {
      assert.match(tokensCss, new RegExp(`var\\(--${name}\\)`), `wiring uses var(--${name})`);
    }
  });

  for (const theme of DARK_THEMES) {
    test(`${theme}: ghost border ≥ 3:1, disabled text ≥ 4.5:1, focus ≥ 3:1`, () => {
      const t = loadThemeTokens(tokensCss, theme);
      const block = extractThemeBlock(tokensCss, theme);
      const ghostBorder = parseHex(readVar(block, "bt-ghost-border"))!;
      const focus = parseHex(readVar(block, "bt-focus"))!;
      const disabledFg = parseHex(readVar(block, "bt-disabled-fg"))!;

      const borderOnPanel = contrastRatio(ghostBorder, t.panel);
      const focusOnPanel = contrastRatio(focus, t.panel);
      const focusOnCanvas = contrastRatio(focus, t.canvas);
      const disabledOnGray = contrastRatio(disabledFg, DISABLED_BG);
      const navyOnGray = contrastRatio(CLASSIC_NAVY, DISABLED_BG);

      assert.ok(
        borderOnPanel >= 3,
        `${theme} ghost border on panel ${borderOnPanel.toFixed(2)}:1 (need 3)`,
      );
      assert.ok(
        focusOnPanel >= 3,
        `${theme} focus on panel ${focusOnPanel.toFixed(2)}:1 (need 3)`,
      );
      assert.ok(
        focusOnCanvas >= 3,
        `${theme} focus on canvas ${focusOnCanvas.toFixed(2)}:1 (need 3)`,
      );
      assert.ok(
        disabledOnGray >= 4.5,
        `${theme} disabled fg on ${DISABLED_BG} ${disabledOnGray.toFixed(2)}:1 (need 4.5)`,
      );
      assert.ok(navyOnGray >= 4.5, `Classic navy on disabled gray ${navyOnGray.toFixed(2)}`);
      assert.equal(disabledFg.toLowerCase(), CLASSIC_NAVY);
      assert.equal(focus.toLowerCase(), t.ink.toLowerCase());

      console.log(
        `${theme} v74 states: ghost-border ${borderOnPanel.toFixed(2)} focus-panel ${focusOnPanel.toFixed(2)} focus-canvas ${focusOnCanvas.toFixed(2)} disabled ${disabledOnGray.toFixed(2)}`,
      );
    });
  }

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
      // Wrong-solve label is body text on the coral flash → --bt-ink ≥ 4.5.
      // Arm stays --bt-wrong as a non-text graphic → ≥ 3:1.
      const flash = blendOver("#e24a2d", 0.28, t.canvas);
      const labelOnFlash = contrastRatio(t.ink, flash);
      const armOnFlash = contrastRatio(t.wrong, flash);
      assert.ok(
        labelOnFlash >= 4.5,
        `${theme} wrong-solve-label --bt-ink on flash ${flash} is ${labelOnFlash.toFixed(2)}:1 (need 4.5)`,
      );
      assert.ok(
        armOnFlash >= 3,
        `${theme} wrong-solve-arm --bt-wrong on flash ${flash} is ${armOnFlash.toFixed(2)}:1 (need 3)`,
      );
      console.log(
        `${theme} wrong-solve flash ${flash}: label(ink) ${labelOnFlash.toFixed(2)} arm(wrong) ${armOnFlash.toFixed(2)}`,
      );
    });
  }

  /** Cream `.modal` subclasses in TSX (all inherit `.modal { background: cream }`). */
  const CREAM_MODALS = [
    "celebration-modal",
    "confirm-modal",
    "solve-modal",
    "guess-result-modal",
    "assignment-modal",
    "settlement-modal",
    "social-handle-modal",
    "daily-intro",
    "daily-archive-modal",
    "daily-expired",
    "coin-marks-modal",
  ] as const;

  test("all cream .modal surfaces pin Classic navy/ink under [data-board-theme]", () => {
    assert.match(globalCss, /\.modal\s*\{[^}]*background:\s*var\(--cream\)/m);
    assert.match(tokensCss, /\[data-board-theme\]\s*\.modal\s*\{[^}]*color:\s*var\(--ink\)/);
    assert.match(
      tokensCss,
      /\[data-board-theme\]\s*\.modal h2[\s\S]*?color:\s*var\(--navy\)/,
    );
    assert.match(
      tokensCss,
      /\[data-board-theme\]\s*\.modal \.btn-ghost[\s\S]*?color:\s*var\(--navy\)/,
    );
    assert.match(
      tokensCss,
      /\[data-board-theme\]\s*\.modal \.grid-col-label[\s\S]*?color:\s*var\(--navy\)/,
    );
    assert.match(
      tokensCss,
      /\[data-board-theme\]\s*\.modal \.grid-row-label[\s\S]*?color:\s*var\(--navy\)/,
    );
    // Board labels outside .modal still use theme --bt-label.
    assert.match(
      tokensCss,
      /\[data-board-theme\]\s*\.grid-col-label,\s*\n\[data-board-theme\]\s*\.grid-row-label\s*\{\s*color:\s*var\(--bt-label\)/,
    );
    // Every known cream-modal class appears in client sources (markup or CSS).
    const clientTree = [
      globalCss,
      readFileSync(path.join(repoRoot, "client/src/components/ConfirmDialog.tsx"), "utf8"),
      readFileSync(path.join(repoRoot, "client/src/components/SolveCelebration.tsx"), "utf8"),
      readFileSync(path.join(repoRoot, "client/src/screens/Game.tsx"), "utf8"),
      readFileSync(path.join(repoRoot, "client/src/daily/DailyIntroDialog.tsx"), "utf8"),
      readFileSync(path.join(repoRoot, "client/src/daily/ArchiveModal.tsx"), "utf8"),
      readFileSync(path.join(repoRoot, "client/src/daily/DailyPlayScreen.tsx"), "utf8"),
      readFileSync(path.join(repoRoot, "client/src/social/HandleModal.tsx"), "utf8"),
      readFileSync(path.join(repoRoot, "client/src/components/AssignmentCircle.tsx"), "utf8"),
      readFileSync(path.join(repoRoot, "client/src/components/SettlementPopup.tsx"), "utf8"),
      readFileSync(path.join(repoRoot, "client/src/components/HistoryCoinMarksModal.tsx"), "utf8"),
    ].join("\n");
    for (const name of CREAM_MODALS) {
      assert.match(clientTree, new RegExp(name), `cream modal class ${name} exists in client`);
    }
  });

  test("selected line/coin-mark chips use toggle-active tokens (beats [data-board-theme] .chip)", () => {
    assert.match(
      tokensCss,
      /\[data-board-theme\]\s*\.line-picker\s*\.chip\.selected[\s\S]*?background:\s*var\(--bt-toggle-active-bg\)/,
    );
    assert.match(
      tokensCss,
      /\[data-board-theme\]\s*\.coin-marks-digits\s*\.chip\.selected[\s\S]*?background:\s*var\(--bt-toggle-active-bg\)/,
    );
    assert.match(
      tokensCss,
      /\[data-board-theme\]\s*\.line-picker\s*\.chip\.selected[\s\S]*?color:\s*var\(--bt-toggle-active-fg\)/,
    );
    assert.match(globalCss, /\.chip\.selected\s*\{[^}]*font-weight:\s*900/m);
    assert.match(globalCss, /\.chip\.selected\s*\{[^}]*box-shadow:\s*0 0 0 2px var\(--navy\)/m);
    const guess = readFileSync(path.join(repoRoot, "client/src/components/GuessPanel.tsx"), "utf8");
    assert.match(guess, /aria-pressed=\{selected\}/);
    const coin = readFileSync(
      path.join(repoRoot, "client/src/components/HistoryCoinMarksModal.tsx"),
      "utf8",
    );
    assert.match(coin, /aria-pressed=\{selected\}/);
  });

  test("Classic selected chip stays navy/white and is distinguishable from unselected", () => {
    const panel = "#fff8ef";
    const unselected = blendOver("#1f8a7a", 0.12, panel); // rgba(31,138,122,0.12)
    const selected = "#0b3d4a";
    const selectedFg = "#ffffff";
    const vsUnselected = contrastRatio(selected, unselected);
    const vsPanel = contrastRatio(selected, panel);
    const textOnSelected = contrastRatio(selectedFg, selected);
    assert.ok(vsUnselected >= 3, `Classic selected vs unselected ${vsUnselected.toFixed(2)}`);
    assert.ok(vsPanel >= 3, `Classic selected vs panel ${vsPanel.toFixed(2)}`);
    assert.ok(textOnSelected >= 4.5, `Classic text on selected ${textOnSelected.toFixed(2)}`);
    console.log(
      `Classic selected chip: vsUnsel ${vsUnselected.toFixed(2)} vsPanel ${vsPanel.toFixed(2)} text ${textOnSelected.toFixed(2)}`,
    );
  });

  for (const theme of DARK_THEMES) {
    test(`${theme}: selected chip (toggle-active) distinguishable from unselected + panel`, () => {
      const block = extractThemeBlock(tokensCss, theme);
      const canvas = parseHex(readVar(block, "bt-canvas"))!;
      const panel = resolveColor(readVar(block, "bt-panel"), canvas);
      const chipBg = parseHex(readVar(block, "bt-chip-bg"))!;
      const activeBg = parseHex(readVar(block, "bt-toggle-active-bg"))!;
      const activeFg = parseHex(readVar(block, "bt-toggle-active-fg"))!;
      const vsUnselected = contrastRatio(activeBg, chipBg);
      const vsPanel = contrastRatio(activeBg, panel);
      const textOnSelected = contrastRatio(activeFg, activeBg);
      assert.ok(
        vsUnselected >= 3,
        `${theme} selected vs unselected ${vsUnselected.toFixed(2)}:1 (need 3)`,
      );
      assert.ok(vsPanel >= 3, `${theme} selected vs panel ${vsPanel.toFixed(2)}:1 (need 3)`);
      assert.ok(
        textOnSelected >= 4.5,
        `${theme} text on selected ${textOnSelected.toFixed(2)}:1 (need 4.5)`,
      );
      // Must differ from the unselected chip fill (the v72 bug was ratio ≈ 1).
      assert.notEqual(activeBg.toLowerCase(), chipBg.toLowerCase());
      console.log(
        `${theme} selected chip: vsUnsel ${vsUnselected.toFixed(2)} vsPanel ${vsPanel.toFixed(2)} text ${textOnSelected.toFixed(2)}`,
      );
    });
  }

  for (const theme of DARK_THEMES) {
    test(`${theme}: every cream modal heading/body/button/grid-label ≥ 4.5:1`, () => {
      const t = loadThemeTokens(tokensCss, theme);
      const cream = "#fff8ef";
      const classicNavy = "#0b3d4a";
      const classicInk = "#12323c";
      const classicMuted = "#3a5862";
      const label = parseHex(readVar(extractThemeBlock(tokensCss, theme), "bt-label"))!;

      const beforeInk = contrastRatio(t.ink, cream);
      const beforeLabel = contrastRatio(label, cream);
      const afterNavy = contrastRatio(classicNavy, cream);
      const afterInk = contrastRatio(classicInk, cream);
      const afterMuted = contrastRatio(classicMuted, cream);

      assert.ok(beforeInk < 4.5, `${theme} bug: theme ink on cream ${beforeInk.toFixed(2)}:1`);
      assert.ok(
        beforeLabel < 4.5,
        `${theme} bug: theme label on cream ${beforeLabel.toFixed(2)}:1`,
      );
      assert.ok(afterNavy >= 4.5, `${theme} navy on cream ${afterNavy.toFixed(2)}:1`);
      assert.ok(afterInk >= 4.5, `${theme} ink on cream ${afterInk.toFixed(2)}:1`);
      assert.ok(afterMuted >= 4.5, `${theme} muted on cream ${afterMuted.toFixed(2)}:1`);

      // Board labels (outside modal) still pass on dark canvas with theme label.
      const boardLabel = contrastRatio(label, t.canvas);
      assert.ok(
        boardLabel >= 4.5,
        `${theme} board --bt-label on canvas ${boardLabel.toFixed(2)}:1 (must stay themed)`,
      );

      for (const modal of CREAM_MODALS) {
        console.log(
          `${theme} .${modal} cream: before ink ${beforeInk.toFixed(2)} / label ${beforeLabel.toFixed(2)} → after navy ${afterNavy.toFixed(2)} ink ${afterInk.toFixed(2)} muted ${afterMuted.toFixed(2)}`,
        );
      }
    });
  }
});
