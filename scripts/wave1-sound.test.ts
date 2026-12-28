import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, test } from "node:test";
import { SOUND_KEY, setSoundEnabled, soundEnabled, subscribeSound } from "../client/src/audio/soundPref.ts";
import {
  CUES,
  MASTER_GAIN,
  MAX_PEAK,
  installSoundUnlock,
  playGuessResult,
  playSound,
  resetSoundEngineForTest,
  type SoundCue,
} from "../client/src/audio/soundEngine.ts";
import {
  APPLIED_BUYS_CAP,
  applyConsumableSpend,
} from "../client/src/shop/consumableSpend.ts";
import { copy } from "../client/src/copy.ts";
import { hebrew } from "../client/src/i18n/he.ts";

/**
 * Wave 1 sound feedback: the nl_sound_enabled preference, the Web Audio cue
 * engine (never throws without Web Audio), plus the Tools tab spend guard and
 * the locked copy/tokens the client depends on.
 */

const root = path.resolve(import.meta.dirname, "..");
const css = readFileSync(path.join(root, "client/src/styles/global.css"), "utf8");

type Mode = "ok" | "access" | "set";

function memoryStorage(mode: () => Mode): Storage {
  const memory = new Map<string, string>();
  return {
    get length() {
      return memory.size;
    },
    clear: () => memory.clear(),
    getItem: (key) => (memory.has(key) ? memory.get(key)! : null),
    setItem: (key, value) => {
      if (mode() === "set") throw new DOMException("quota", "QuotaExceededError");
      memory.set(key, String(value));
    },
    removeItem: (key) => {
      memory.delete(key);
    },
    key: (index) => [...memory.keys()][index] ?? null,
  };
}

type FakeNode = { connected: unknown[]; connect: (to: unknown) => void; disconnect: () => void };

class FakeParam {
  value = 0;
  events: { kind: string; value: number; time: number }[] = [];
  setValueAtTime(value: number, time: number) {
    this.events.push({ kind: "set", value, time });
  }
  linearRampToValueAtTime(value: number, time: number) {
    this.events.push({ kind: "linear", value, time });
  }
  exponentialRampToValueAtTime(value: number, time: number) {
    this.events.push({ kind: "exp", value, time });
  }
}

function node(): FakeNode {
  const n: FakeNode = {
    connected: [],
    connect(to) {
      n.connected.push(to);
    },
    disconnect() {},
  };
  return n;
}

const created: FakeAudioContext[] = [];

class FakeAudioContext {
  state: "running" | "suspended" = "running";
  currentTime = 1;
  destination = node();
  gains: (FakeNode & { gain: FakeParam })[] = [];
  oscillators: (FakeNode & { type: string; frequency: FakeParam; start: () => void; stop: () => void })[] = [];
  constructor() {
    created.push(this);
  }
  createGain() {
    const g = Object.assign(node(), { gain: new FakeParam() });
    this.gains.push(g);
    return g;
  }
  createOscillator() {
    const o = Object.assign(node(), {
      type: "sine",
      frequency: new FakeParam(),
      onended: null as null | (() => void),
      start() {},
      stop() {},
    });
    this.oscillators.push(o);
    return o;
  }
  resume() {
    this.state = "running";
    return Promise.resolve();
  }
}

const previousWindow = (globalThis as { window?: unknown }).window;
let storageMode: Mode = "ok";

function installWindow(extra: Record<string, unknown> = {}) {
  const storage = memoryStorage(() => storageMode);
  const listeners: Record<string, ((e: unknown) => void)[]> = {};
  const win = {
    addEventListener(type: string, fn: (e: unknown) => void) {
      (listeners[type] ??= []).push(fn);
    },
    removeEventListener() {},
    ...extra,
  };
  Object.defineProperty(win, "localStorage", {
    configurable: true,
    get() {
      if (storageMode === "access") throw new DOMException("blocked", "SecurityError");
      return storage;
    },
  });
  (globalThis as { window?: unknown }).window = win;
  return { win, listeners };
}

afterEach(() => {
  storageMode = "ok";
  setSoundEnabled(true);
  resetSoundEngineForTest();
  created.length = 0;
  (globalThis as { window?: unknown }).window = previousWindow;
});

describe("sound preference (nl_sound_enabled)", () => {
  test("missing or any value other than \"0\" is on; \"0\" is off", () => {
    installWindow();
    const ls = (globalThis as unknown as { window: { localStorage: Storage } }).window.localStorage;
    assert.equal(SOUND_KEY, "nl_sound_enabled");
    assert.equal(soundEnabled(), true);
    ls.setItem(SOUND_KEY, "0");
    assert.equal(soundEnabled(), false);
    ls.setItem(SOUND_KEY, "yes");
    assert.equal(soundEnabled(), true);
    setSoundEnabled(false);
    assert.equal(ls.getItem(SOUND_KEY), "0");
    assert.equal(soundEnabled(), false);
    setSoundEnabled(true);
    assert.equal(ls.getItem(SOUND_KEY), "1");
  });

  test("a blocked write keeps the choice in memory for the session", () => {
    installWindow();
    storageMode = "set";
    setSoundEnabled(false);
    assert.equal(soundEnabled(), false);
    storageMode = "access";
    assert.equal(soundEnabled(), false);
    setSoundEnabled(true);
    assert.equal(soundEnabled(), true);
  });

  test("blocked storage defaults to on", () => {
    installWindow();
    storageMode = "access";
    assert.equal(soundEnabled(), true);
  });

  test("subscribers hear every change until they unsubscribe", () => {
    installWindow();
    const seen: boolean[] = [];
    const off = subscribeSound((on) => seen.push(on));
    setSoundEnabled(false);
    setSoundEnabled(true);
    off();
    setSoundEnabled(false);
    assert.deepEqual(seen, [false, true]);
  });
});

describe("sound engine", () => {
  const cues: SoundCue[] = ["tap", "guess_hit", "guess_miss", "solve_win", "coin_tick"];

  test("no throw and no-op when Web Audio is missing", () => {
    installWindow();
    assert.doesNotThrow(() => installSoundUnlock());
    for (const cue of cues) assert.doesNotThrow(() => playSound(cue));
    assert.doesNotThrow(() => playGuessResult(0, 0));
    delete (globalThis as { window?: unknown }).window;
    assert.doesNotThrow(() => installSoundUnlock());
    for (const cue of cues) assert.doesNotThrow(() => playSound(cue));
  });

  test("no throw when the AudioContext constructor throws", () => {
    installWindow({
      AudioContext: class {
        constructor() {
          throw new Error("NotAllowedError");
        }
      },
    });
    for (const cue of cues) assert.doesNotThrow(() => playSound(cue));
  });

  test("every cue peaks at or below 0.18 and the master gain is 0.9", () => {
    assert.equal(MAX_PEAK, 0.18);
    assert.equal(MASTER_GAIN, 0.9);
    for (const cue of cues) {
      assert.ok(CUES[cue].length > 0, cue);
      for (const tone of CUES[cue]) assert.ok(tone.peak > 0 && tone.peak <= MAX_PEAK, cue);
    }
  });

  test("cue shapes follow the spec", () => {
    assert.deepEqual(
      CUES.tap.map((x) => [x.wave, x.freq, x.to, x.dur, x.peak]),
      [["triangle", 1200, 900, 0.04, 0.06]],
    );
    assert.deepEqual(CUES.guess_hit.map((x) => x.freq), [880, 1318]);
    assert.deepEqual(CUES.guess_miss.map((x) => [x.wave, x.freq, x.to]), [["sine", 220, 160]]);
    assert.deepEqual(CUES.solve_win.map((x) => [x.wave, x.freq]), [
      ["triangle", 523],
      ["triangle", 659],
      ["triangle", 784],
    ]);
    const last = CUES.solve_win[CUES.solve_win.length - 1];
    assert.ok(Math.abs(last.at + last.dur - 0.52) < 0.03);
    assert.deepEqual(CUES.coin_tick.map((x) => x.freq), [1760, 2637]);
  });

  test("plays through a master gain of 0.9 with envelopes capped at the peak", () => {
    installWindow({ AudioContext: FakeAudioContext });
    playSound("solve_win");
    assert.equal(created.length, 1);
    const ctx = created[0];
    assert.equal(ctx.gains[0].gain.value, 0.9);
    assert.equal(ctx.oscillators.length, 3);
    for (const env of ctx.gains.slice(1)) {
      const peak = Math.max(...env.gain.events.map((e) => e.value));
      assert.ok(peak <= 0.18);
    }
  });

  test("muted plays nothing and creates no context", () => {
    installWindow({ AudioContext: FakeAudioContext });
    setSoundEnabled(false);
    playSound("tap");
    playGuessResult(3, 0);
    assert.equal(created.length, 0);
  });

  test("the context is created lazily on the first gesture", () => {
    const { listeners } = installWindow({ AudioContext: FakeAudioContext });
    installSoundUnlock();
    assert.equal(created.length, 0);
    assert.ok(listeners.pointerdown?.length);
    assert.ok(listeners.keydown?.length);
    listeners.pointerdown[0]({});
    assert.equal(created.length, 1);
    listeners.keydown[0]({});
    assert.equal(created.length, 1);
  });

  test("guess medals: any gold or silver is a hit, none is a miss", () => {
    installWindow({ AudioContext: FakeAudioContext });
    playGuessResult(0, 1);
    assert.deepEqual(created[0].oscillators.map((o) => o.frequency.events[0].value), [880, 1318]);
    playGuessResult(0, 0);
    assert.equal(created[0].oscillators[2].frequency.events[0].value, 220);
  });
});

describe("Tools tab spend guard", () => {
  const economy = {
    v: 1 as const,
    coins: 200,
    ownedItemIds: [],
    dailyVsComputerDate: null,
    dailyVsComputerEarned: 0,
    lastAwardedRoundId: null,
    lastAwardedCoins: null,
    lastAwardCapped: false,
  };

  test("deducts once per requestId", () => {
    const first = applyConsumableSpend(economy, [], "req-12345678", 120);
    assert.equal(first.charged, true);
    assert.equal(first.economy.coins, 80);
    const again = applyConsumableSpend(first.economy, first.applied, "req-12345678", 120);
    assert.equal(again.charged, false);
    assert.equal(again.economy.coins, 80);
  });

  test("never goes below zero and keeps only the last 50 ids", () => {
    let applied: string[] = [];
    let state = economy;
    for (let i = 0; i < 60; i++) {
      const res = applyConsumableSpend(state, applied, `req-${String(i).padStart(8, "0")}`, 40);
      state = res.economy;
      applied = res.applied;
    }
    assert.equal(state.coins, 0);
    assert.equal(applied.length, APPLIED_BUYS_CAP);
    assert.equal(APPLIED_BUYS_CAP, 50);
    assert.equal(applied[0], "req-00000010");
  });
});

describe("Wave 1 copy and tokens", () => {
  test("sound, tools and weekend keys exist in English and Hebrew", () => {
    const keys = [
      "settingsSound",
      "soundMute",
      "soundUnmute",
      "shopTabTools",
      "toolsInventory",
      "toolsBuy",
      "streakFreeze",
      "freezeUsedBanner",
      "freezeCountAria",
      "weekendTitle",
    ] as const;
    for (const key of keys) {
      assert.ok(copy[key], `en ${key}`);
      assert.ok(hebrew[key], `he ${key}`);
    }
    assert.equal(hebrew.settingsSound, "צלילי משחק");
    assert.equal(copy.freezeUsedBanner, "Streak Freeze used · your streak is safe!");
  });

  test(".tool-buy and .sound-quick-toggle never stretch to full width", () => {
    for (const sel of [".tool-buy", ".sound-quick-toggle"]) {
      const start = css.indexOf(`\n${sel} {`);
      assert.ok(start >= 0, `missing ${sel}`);
      const rule = css.slice(start, css.indexOf("}", start));
      assert.match(rule, /width:\s*auto/);
      assert.match(rule, /flex:\s*0 0 auto/);
    }
  });
});
