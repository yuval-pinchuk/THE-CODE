/**
 * Wave 1 — sound preference + engine no-ops without Web Audio.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { Window } from "happy-dom";

const repoRoot = path.join(import.meta.dirname, "..");

describe("wave1 sound pref + engine", () => {
  test("nl_sound_enabled defaults on; 0 is off; engine is a no-op without AudioContext", async () => {
    const window = new Window({ url: "https://nine.local/" });
    Object.defineProperty(globalThis, "window", { value: window, configurable: true });
    Object.defineProperty(globalThis, "document", {
      value: window.document,
      configurable: true,
    });
    Object.defineProperty(globalThis, "localStorage", {
      value: window.localStorage,
      configurable: true,
    });

    window.localStorage.clear();

    const { SOUND_KEY, soundEnabled, setSoundEnabled } = await import(
      "../client/src/audio/soundPref.ts"
    );
    const {
      playSound,
      resetSoundEngineForTest,
      installSoundUnlock,
      CUES,
      MASTER_GAIN,
      MAX_PEAK,
    } = await import("../client/src/audio/soundEngine.ts");

    resetSoundEngineForTest();
    assert.equal(SOUND_KEY, "nl_sound_enabled");
    assert.equal(soundEnabled(), true);

    setSoundEnabled(false);
    assert.equal(window.localStorage.getItem(SOUND_KEY), "0");
    assert.equal(soundEnabled(), false);

    setSoundEnabled(true);
    assert.notEqual(window.localStorage.getItem(SOUND_KEY), "0");
    assert.equal(soundEnabled(), true);

    assert.equal(typeof (window as unknown as { AudioContext?: unknown }).AudioContext, "undefined");
    assert.doesNotThrow(() => installSoundUnlock());
    assert.doesNotThrow(() => playSound("tap"));
    setSoundEnabled(false);
    assert.doesNotThrow(() => playSound("guess_hit"));

    assert.equal(MASTER_GAIN, 0.9);
    assert.equal(MAX_PEAK, 0.18);
    for (const [name, tones] of Object.entries(CUES)) {
      for (const tone of tones) {
        assert.ok(tone.peak <= MAX_PEAK, `${name} peak ${tone.peak}`);
      }
    }
  });

  test("SoundQuickToggle and Settings use safe storage key and 44px toggle class", () => {
    const toggle = readFileSync(
      path.join(repoRoot, "client/src/components/SoundQuickToggle.tsx"),
      "utf8",
    );
    const pref = readFileSync(path.join(repoRoot, "client/src/audio/soundPref.ts"), "utf8");
    const css = readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8");
    const settings = readFileSync(
      path.join(repoRoot, "client/src/components/SettingsScreen.tsx"),
      "utf8",
    );
    assert.match(pref, /nl_sound_enabled/);
    assert.match(pref, /safeLocalStorage/);
    assert.match(toggle, /sound-quick-toggle/);
    assert.match(toggle, /aria-pressed=\{muted\}/);
    assert.match(settings, /settingsSound/);
    assert.match(css, /\.sound-quick-toggle[\s\S]*inline-size:\s*44px/);
    assert.match(css, /\.sound-quick-toggle[\s\S]*min-inline-size:\s*44px/);
    assert.match(css, /\.sound-quick-toggle[\s\S]*min-block-size:\s*44px/);
    assert.match(css, /\.sound-quick-toggle[\s\S]*flex:\s*0\s+0\s+auto/);
    assert.doesNotMatch(
      css.match(/\.sound-quick-toggle\s*\{[^}]+\}/)?.[0] ?? "",
      /width:\s*auto/,
    );
  });
});
