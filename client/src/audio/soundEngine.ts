import { soundEnabled } from "./soundPref";

export type SoundCue = "tap" | "guess_hit" | "guess_miss" | "solve_win" | "coin_tick";

type Tone = {
  wave: OscillatorType;
  /** Hz at the start of the tone. */
  freq: number;
  /** Optional glide target in Hz, reached at the end of the tone. */
  to?: number;
  /** Seconds after the cue starts. */
  at: number;
  /** Seconds, attack included. */
  dur: number;
  peak: number;
};

export const MASTER_GAIN = 0.9;
export const MAX_PEAK = 0.18;
export const ATTACK_S = 0.005;
const FLOOR = 0.0001;

export const CUES: Record<SoundCue, readonly Tone[]> = {
  tap: [{ wave: "triangle", freq: 1200, to: 900, at: 0, dur: 0.04, peak: 0.06 }],
  guess_hit: [
    { wave: "sine", freq: 880, at: 0, dur: 0.08, peak: 0.14 },
    { wave: "sine", freq: 1318, at: 0.08, dur: 0.08, peak: 0.14 },
  ],
  guess_miss: [{ wave: "sine", freq: 220, to: 160, at: 0, dur: 0.18, peak: 0.12 }],
  solve_win: [
    { wave: "triangle", freq: 523, at: 0, dur: 0.22, peak: 0.18 },
    { wave: "triangle", freq: 659, at: 0.15, dur: 0.22, peak: 0.18 },
    { wave: "triangle", freq: 784, at: 0.3, dur: 0.22, peak: 0.18 },
  ],
  coin_tick: [
    { wave: "sine", freq: 1760, at: 0, dur: 0.09, peak: 0.1 },
    { wave: "sine", freq: 2637, at: 0, dur: 0.09, peak: 0.04 },
  ],
};

type AudioCtor = typeof AudioContext;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let unlockInstalled = false;

function audioCtor(): AudioCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { AudioContext?: AudioCtor; webkitAudioContext?: AudioCtor };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

function ensureContext(): AudioContext | null {
  if (ctx) return ctx;
  const Ctor = audioCtor();
  if (!Ctor) return null;
  try {
    ctx = new Ctor();
    master = ctx.createGain();
    master.gain.value = MASTER_GAIN;
    master.connect(ctx.destination);
  } catch {
    ctx = null;
    master = null;
  }
  return ctx;
}

function resume(context: AudioContext): void {
  if (context.state !== "suspended") return;
  try {
    void context.resume().catch(() => {});
  } catch {
    /* resume unsupported */
  }
}

function onGesture(): void {
  if (!soundEnabled()) return;
  const context = ensureContext();
  if (context) resume(context);
}

/**
 * Browsers only start audio from a user gesture, so the context is created on the
 * first pointerdown/keydown and resumed on later ones (iOS suspends it in the background).
 */
export function installSoundUnlock(): void {
  if (unlockInstalled || typeof window === "undefined" || !audioCtor()) return;
  unlockInstalled = true;
  window.addEventListener("pointerdown", onGesture, { capture: true, passive: true });
  window.addEventListener("keydown", onGesture, { capture: true, passive: true });
}

function schedule(context: AudioContext, out: AudioNode, tone: Tone, start: number): void {
  const osc = context.createOscillator();
  const env = context.createGain();
  const t0 = start + tone.at;
  const end = t0 + Math.max(tone.dur, ATTACK_S * 2);
  const peak = Math.min(MAX_PEAK, Math.max(FLOOR, tone.peak));
  osc.type = tone.wave;
  osc.frequency.setValueAtTime(tone.freq, t0);
  if (tone.to) osc.frequency.exponentialRampToValueAtTime(tone.to, end);
  env.gain.setValueAtTime(FLOOR, t0);
  env.gain.linearRampToValueAtTime(peak, t0 + ATTACK_S);
  env.gain.exponentialRampToValueAtTime(FLOOR, end);
  osc.connect(env);
  env.connect(out);
  osc.start(t0);
  osc.stop(end + 0.02);
  osc.onended = () => {
    osc.disconnect();
    env.disconnect();
  };
}

export function playSound(cue: SoundCue): void {
  if (!soundEnabled()) return;
  if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
  const context = ensureContext();
  if (!context || !master) return;
  const out = master;
  const run = () => {
    try {
      const start = context.currentTime + 0.005;
      for (const tone of CUES[cue]) schedule(context, out, tone, start);
    } catch {
      /* a broken audio graph must never break the game */
    }
  };
  if (context.state === "running") {
    run();
    return;
  }
  if (context.state === "suspended") {
    try {
      void context.resume().then(run, () => {});
    } catch {
      /* resume unsupported */
    }
  }
}

/** Medal result of a line guess: any gold or silver is a hit. */
export function playGuessResult(gold: number, silver: number): void {
  playSound(gold > 0 || silver > 0 ? "guess_hit" : "guess_miss");
}

/** Test hook: drop the cached context so a fresh fake can be installed. */
export function resetSoundEngineForTest(): void {
  ctx = null;
  master = null;
  unlockInstalled = false;
}
