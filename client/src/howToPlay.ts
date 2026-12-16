import type { Locale } from "./i18n/locale";
import { translate } from "./i18n/translate";

export type Axis = "row" | "col";
export type Grid = [
  [number, number, number],
  [number, number, number],
  [number, number, number],
];
export type LineValues = [number, number, number];

const ROW_LABELS = ["X", "Y", "Z"] as const;
const COL_LABELS = ["A", "B", "C"] as const;

export function lineLabel(axis: Axis, index: number): string {
  return axis === "row" ? ROW_LABELS[index] : COL_LABELS[index];
}

export const HOW_TO_STORAGE_KEY = "ninelock_howto_v2";
/** Older first-run flag; treated as already asked. */
export const HOW_TO_LEGACY_KEY = "ninelock_howto_v1";
/** Served from Vite public/. Drop the finished Botimon clip here. */
export const INTRO_VIDEO_PATH = "/intro/botimon-intro.mp4";
/** First decoded frame of the approved clip is black, then it fades up. */
export const INTRO_FRAME_COLOR = "#000000";
export const INTRO_PLACEHOLDER_MS = 4000;
/** Slow the 4s clip without re-encoding (~6.2s of motion). */
export const INTRO_PLAYBACK_RATE = 0.65;
/** Approved clip length. botimon-intro.mp4 is 4.0s; do not retune from the file. */
export const INTRO_SOURCE_MS = 4000;
/** Hold the last frame before cross-fading to the opening mark. */
export const INTRO_HOLD_LAST_MS = 1400;
/**
 * Slack after slowed playback and the last-frame hold.
 * Healthy path leaves the clip around 7s (4.0s / 0.65, then
 * INTRO_HOLD_LAST_MS - LAUNCH_FADE_MS). This keeps the watchdog under 10s.
 */
export const INTRO_STALL_MARGIN_MS = 2000;
/**
 * Leave the intro if `ended`, `error`, or canplay never arrives.
 * Budget is source / playbackRate + last-frame hold + margin (~9.6s).
 * The launch timer restarts once playback starts, so a slow fetch still
 * gets a full window; a hung request is capped by the same budget.
 */
export const INTRO_STALL_MS =
  Math.ceil(INTRO_SOURCE_MS / INTRO_PLAYBACK_RATE) + INTRO_HOLD_LAST_MS + INTRO_STALL_MARGIN_MS;
/** Nine Lock mark after the clip (not including cross-fades). */
export const OPENING_BRAND_MS = 2400;
export const LAUNCH_FADE_MS = 600;
export const HOW_TO_PROMPT_DELAY_MS = 1000;
/** Session-only: intro already played in this tab. */
export const INTRO_SESSION_KEY = "ninelock_intro_shown";
/** Survives new sessions. Cleared only when site or app data is cleared. */
export const INTRO_INSTALL_KEY = "ninelock_intro_seen";
/** Ceiling for the launch overlay, measured from navigation start (`performance.now()`). */
export const SPLASH_MAX_MS = 1500;
/**
 * How long the splash may remain after home can take a tap.
 * A slow download already spent the ceiling, so this hold is 0 then.
 */
export const SPLASH_HOLD_AFTER_READY_MS = 500;

/** Time since navigation start. Non-document realms (unit tests) report 0. */
export function launchElapsedMs(): number {
  try {
    const entries = performance.getEntriesByType("navigation");
    if (!entries || entries.length === 0) return 0;
  } catch {
    return 0;
  }
  const now = performance.now();
  return Number.isFinite(now) && now > 0 ? now : 0;
}

/** Splash time still allowed once the app is ready. Never past the ceiling, never over half a second. */
export function splashHoldAfterReady(elapsedMs: number): number {
  const elapsed = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  const untilCap = Math.max(0, SPLASH_MAX_MS - elapsed);
  return Math.min(SPLASH_HOLD_AFTER_READY_MS, untilCap);
}
/** Visible skip control on every splash. 48px matches a 48dp target. */
export const SKIP_TARGET_PX = 48;
export const GUIDE_PLAYER_ID = "guide-you";
export const GUIDE_BOT_ID = "guide-cpu";
export const GUIDE_ROOM = "0000";

export const GUIDE_STEPS = [
  "setup-intro",
  "setup-random",
  "setup-lock",
  "guess",
  "elim",
  "history",
  "solve",
  "done",
] as const;

/** Step 6 coach body. The player chooses the mark; the guide does not name a medal. */
export const GUIDE_HISTORY_BODY =
  "Every guess and its coins live here. Tap a guess to mark or cross out what you decide from your other guesses.";

/** Step 5 explanation appended whenever the guess earned silver. */
export const SILVER_MEDAL_COPY =
  "A silver medal means that digit is in the code but not in this position, so cross it out of that cell.";

export type GuideStep = (typeof GUIDE_STEPS)[number];
export type GuidePlayTab = "notes" | "history" | "code";
export type ElimMark = { row: number; col: number; digit: number };

export function cellName(row: number, col: number): string {
  return `${COL_LABELS[col]}${ROW_LABELS[row]}`;
}

export function noteGuideId(row: number, col: number, digit: number): string {
  return `note-${ROW_LABELS[row]}${COL_LABELS[col]}-${digit}`;
}

/** Advance the merged elim step only after the highlighted digit is marked crossed. */
export function shouldAdvanceElimTap(
  step: GuideStep,
  target: ElimMark | null | undefined,
  crossed: boolean[][][],
): boolean {
  if (step !== "elim" || !target) return false;
  return crossed[target.row]?.[target.col]?.[target.digit - 1] === true;
}

/** If the target is already out, the tap must not toggle it off. */
export function elimTapShouldBlockToggle(
  step: GuideStep,
  target: { row: number; col: number; digit: number } | null | undefined,
  crossed: boolean[][][],
): boolean {
  return shouldAdvanceElimTap(step, target, crossed);
}

/** Which Game tab must be open for this step’s highlight target to exist. */
export function guidePlayingTab(step: GuideStep): GuidePlayTab | null {
  switch (step) {
    case "setup-intro":
    case "setup-random":
    case "setup-lock":
      return null;
    case "guess":
    case "elim":
    case "solve":
    case "done":
      return "notes";
    case "history":
      return "history";
  }
}

export function guideHoleTarget(step: GuideStep): string | null {
  switch (step) {
    case "setup-intro":
      return "setup-grid";
    case "setup-random":
      return "setup-random";
    case "setup-lock":
      return "setup-lock";
    case "elim":
      return "elim-digit";
    case "guess":
      return "guess-panel";
    case "history":
      return "history-panel";
    case "solve":
      return "guess-solve";
    case "done":
      return null;
  }
}

export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** True when this install, or this tab, has already shown the launch splash. */
export function hasSeenIntro(install: StorageLike, session?: StorageLike | null): boolean {
  try {
    if (install.getItem(INTRO_INSTALL_KEY) === "1") return true;
  } catch {
    /* blocked install storage still consults the session flag */
  }
  if (!session) return false;
  try {
    return session.getItem(INTRO_SESSION_KEY) === "1";
  } catch {
    // Unreadable session storage must not trap the player on the splash.
    return true;
  }
}

export function markIntroSeen(install: StorageLike, session?: StorageLike | null): void {
  try {
    install.setItem(INTRO_INSTALL_KEY, "1");
  } catch {
    /* quota or blocked */
  }
  if (!session) return;
  try {
    session.setItem(INTRO_SESSION_KEY, "1");
  } catch {
    /* private mode */
  }
}

/**
 * Cold start always plays the intro. A saved seat, invite link, guide, or
 * `ninelock_intro_seen` does not skip it. Resume from the background does
 * not remount the app, so it does not replay.
 */
export function shouldSkipSplash(_opts: {
  roomCode: string | null;
  savedSession: boolean;
  guide: boolean;
  seenIntro: boolean;
}): boolean {
  return false;
}

export function hasFinishedHowTo(storage: StorageLike): boolean {
  let seen: string | null;
  try {
    seen = storage.getItem(HOW_TO_STORAGE_KEY);
  } catch {
    return false;
  }
  if (seen === "1") return true;
  let legacy: string | null;
  try {
    legacy = storage.getItem(HOW_TO_LEGACY_KEY);
  } catch {
    return false;
  }
  if (legacy !== "1") return false;
  try {
    storage.setItem(HOW_TO_STORAGE_KEY, "1");
  } catch {
    /* private mode / quota: the legacy flag still counts as finished */
  }
  return true;
}

export function shouldOfferHowTo(storage: StorageLike): boolean {
  return !hasFinishedHowTo(storage);
}

export function markHowToFinished(storage: StorageLike): void {
  try {
    storage.setItem(HOW_TO_STORAGE_KEY, "1");
  } catch {
    /* private mode / quota */
  }
}

export function clearHowToFinished(storage: StorageLike): void {
  try {
    storage.removeItem(HOW_TO_STORAGE_KEY);
  } catch {
    /* private mode / quota */
  }
}

export function readGuideHash(hash: string): "guide" | null {
  const id = hash.replace(/^#/, "").toLowerCase();
  if (id === "howto" || id === "tutorial" || id === "guide" || id === "demo") return "guide";
  return null;
}

/** Mastermind-style gold/silver on a 3-cell line (same rules as the live game). */
export function scoreLine(guess: LineValues, truth: LineValues): { gold: number; silver: number } {
  let gold = 0;
  const guessRest: number[] = [];
  const truthRest: number[] = [];
  for (let i = 0; i < 3; i++) {
    if (guess[i] === truth[i]) gold++;
    else {
      guessRest.push(guess[i]);
      truthRest.push(truth[i]);
    }
  }
  let silver = 0;
  for (const g of guessRest) {
    const idx = truthRest.indexOf(g);
    if (idx !== -1) {
      silver++;
      truthRest.splice(idx, 1);
    }
  }
  return { gold, silver };
}

export function lineFromGrid(grid: Grid, axis: Axis, index: number): LineValues {
  if (axis === "row") return [grid[index][0], grid[index][1], grid[index][2]];
  return [grid[0][index], grid[1][index], grid[2][index]];
}

export function cellOfLine(
  axis: Axis,
  index: number,
  slot: number,
): { row: number; col: number } {
  return axis === "row" ? { row: index, col: slot } : { row: slot, col: index };
}

function addMark(out: ElimMark[], row: number, col: number, digit: number) {
  if (!out.some((x) => x.row === row && x.col === col && x.digit === digit)) {
    out.push({ row, col, digit });
  }
}

/**
 * Crosses from coins only (no secret). Used for miss / 0-gold cases.
 * Gold outcomes need the secret — use marksFromTruth / guideFeedback.
 */
export function eliminationFromGuess(
  axis: Axis,
  index: number,
  values: LineValues,
  gold: number,
  silver: number,
): ElimMark[] {
  const out: ElimMark[] = [];
  if (gold === 0) {
    for (let i = 0; i < 3; i++) {
      const cell = cellOfLine(axis, index, i);
      addMark(out, cell.row, cell.col, values[i]);
    }
  }
  if (gold === 0 && silver === 0) {
    for (let slot = 0; slot < 3; slot++) {
      const cell = cellOfLine(axis, index, slot);
      for (const digit of values) addMark(out, cell.row, cell.col, digit);
    }
  }
  return out;
}

/** Cross each non-gold guessed digit from its cell; a miss wipes those digits from the line. */
export function marksFromTruth(
  axis: Axis,
  index: number,
  values: LineValues,
  truth: LineValues,
): ElimMark[] {
  const { gold, silver } = scoreLine(values, truth);
  if (gold === 3) return [];
  if (gold === 0 && silver === 0) {
    return eliminationFromGuess(axis, index, values, 0, 0);
  }
  const out: ElimMark[] = [];
  for (let slot = 0; slot < 3; slot++) {
    if (values[slot] === truth[slot]) continue;
    const cell = cellOfLine(axis, index, slot);
    addMark(out, cell.row, cell.col, values[slot]);
  }
  return out;
}

function elimCopy(
  axis: Axis,
  index: number,
  values: LineValues,
  gold: number,
  silver: number,
  tap: ElimMark | null,
): { title: string; body: string } {
  const line = lineLabel(axis, index);
  const digits = values.join(" · ");
  const tapBit = tap ? ` Tap ${tap.digit} in ${cellName(tap.row, tap.col)}.` : "";
  const head = `${line}: ${digits}`;
  if (gold === 3) {
    return { title: "Three gold", body: `${head} — 3 gold. Those stay.` };
  }
  if (gold === 0 && silver === 0) {
    return { title: "Miss", body: `${head} — miss. Wipe them from ${line}.${tapBit}` };
  }
  if (gold === 0 && silver === 1) {
    return {
      title: "One silver",
      body: `${head} — 0 gold, 1 silver. ${SILVER_MEDAL_COPY}${tapBit}`,
    };
  }
  if (gold === 0) {
    return {
      title: `${silver} silver`,
      body: `${head} — 0 gold, ${silver} silver. ${SILVER_MEDAL_COPY}${tapBit}`,
    };
  }
  return {
    title: gold === 1 && silver === 0 ? "One gold" : "Coins",
    body:
      silver > 0
        ? `${head} — ${gold} gold, ${silver} silver. Gold stays. ${SILVER_MEDAL_COPY}${tapBit}`
        : `${head} — ${gold} gold, ${silver} silver. Gold stays.${tapBit}`,
  };
}

function isolate(text: string): string {
  return `\u2066${text}\u2069`;
}

/** Hebrew coach copy. English elimCopy stays the source of the exact test strings. */
function elimCopyHe(
  axis: Axis,
  index: number,
  values: LineValues,
  gold: number,
  silver: number,
  tap: ElimMark | null,
): { title: string; body: string } {
  const line = isolate(lineLabel(axis, index));
  const head = isolate(`${lineLabel(axis, index)}: ${values.join(" · ")}`);
  const tapBit = tap
    ? ` ${translate("he", "elimTap", { digit: tap.digit, cell: cellName(tap.row, tap.col) })}`
    : "";
  const note = translate("he", "silverMedal");
  if (gold === 3) {
    return { title: translate("he", "guideElimThree"), body: `${translate("he", "elimThreeBody", { head })}${tapBit}` };
  }
  if (gold === 0 && silver === 0) {
    return {
      title: translate("he", "guideElimMiss"),
      body: `${translate("he", "elimMissBody", { head, line })}${tapBit}`,
    };
  }
  if (gold === 0) {
    return {
      title: silver === 1 ? translate("he", "guideElimOneSilver") : translate("he", "guideElimSilver", { n: silver }),
      body: `${translate("he", "elimSilverBody", { head, silver, note })}${tapBit}`,
    };
  }
  const title = gold === 1 && silver === 0 ? translate("he", "guideElimOneGold") : translate("he", "guideElimCoins");
  const body =
    silver > 0
      ? translate("he", "elimCoinsSilverBody", { head, gold, silver, note })
      : translate("he", "elimCoinsBody", { head, gold, silver });
  return { title, body: `${body}${tapBit}` };
}

export function eliminationAdvice(
  axis: Axis,
  index: number,
  values: LineValues,
  gold: number,
  silver: number,
  tap?: ElimMark | null,
): { title: string; body: string } {
  const crosses =
    tap === undefined
      ? eliminationFromGuess(axis, index, values, gold, silver)
      : tap
        ? [tap]
        : [];
  return elimCopy(axis, index, values, gold, silver, crosses[0] ?? null);
}

/** Hidden code used while How to play is running (local, no server). */
export const GUIDE_SECRET: Grid = [
  [4, 9, 2],
  [3, 5, 7],
  [8, 1, 6],
];

/** Practice first guess on row X vs GUIDE_SECRET (0 gold, 1 silver). */
export const GUIDE_SAMPLE_GUESS: { axis: Axis; index: number; values: LineValues } = {
  axis: "row",
  index: 0,
  values: [5, 4, 8],
};

export function guideFeedback(
  axis: Axis,
  index: number,
  values: LineValues,
  secret: Grid = GUIDE_SECRET,
  locale: Locale = "en",
): {
  gold: number;
  silver: number;
  crosses: ElimMark[];
  tap: ElimMark | null;
  title: string;
  body: string;
} {
  const truth = lineFromGrid(secret, axis, index);
  const coins = scoreLine(values, truth);
  const crosses = marksFromTruth(axis, index, values, truth);
  const tap = crosses[0] ?? null;
  const copy =
    locale === "he"
      ? elimCopyHe(axis, index, values, coins.gold, coins.silver, tap)
      : elimCopy(axis, index, values, coins.gold, coins.silver, tap);
  return { gold: coins.gold, silver: coins.silver, crosses, tap, ...copy };
}

export function demoElimination(
  axis: Axis,
  index: number,
  values: LineValues,
): ElimMark[] {
  return guideFeedback(axis, index, values).crosses;
}

export const GUIDE_YOUR_CODE: Grid = [
  [1, 2, 3],
  [4, 5, 6],
  [7, 8, 9],
];

export function previousGuideStep(step: GuideStep): GuideStep | null {
  const i = GUIDE_STEPS.indexOf(step);
  if (i <= 0) return null;
  return GUIDE_STEPS[i - 1];
}

export function nextGuideStep(step: GuideStep): GuideStep | null {
  const i = GUIDE_STEPS.indexOf(step);
  if (i < 0 || i >= GUIDE_STEPS.length - 1) return null;
  return GUIDE_STEPS[i + 1];
}

/** Step 1 has no previous step, so Back is hidden. */
export function guideShowsBack(step: GuideStep): boolean {
  return previousGuideStep(step) !== null;
}

/** These steps normally wait for a highlighted control instead of Next. */
export function guideStepWaitsForAction(step: GuideStep, hasElimTap: boolean): boolean {
  return (
    step === "setup-random" ||
    step === "setup-lock" ||
    step === "guess" ||
    (step === "elim" && hasElimTap)
  );
}

/** Setup coach steps whose controls are not on screen once the code is locked. */
export function guideSetupScreenGone(step: GuideStep, phaseIsSetup: boolean): boolean {
  return (
    !phaseIsSetup &&
    (step === "setup-intro" || step === "setup-random" || step === "setup-lock")
  );
}

/**
 * True when Next should leave the guide.
 * A missing setup control after the code is locked must not do that:
 * Next moves to the next coach step instead.
 */
export function guideForwardFinishes(opts: {
  step: GuideStep;
  targetMissing: boolean;
  holdAuto: boolean;
  phaseIsSetup: boolean;
}): boolean {
  if (
    opts.targetMissing &&
    !opts.holdAuto &&
    opts.phaseIsSetup &&
    (opts.step === "setup-random" || opts.step === "setup-lock" || opts.step === "guess")
  ) {
    return true;
  }
  return nextGuideStep(opts.step) === null;
}

export function guideShowsNext(opts: {
  step: GuideStep;
  hasElimTap: boolean;
  targetMissing: boolean;
  /** Arrived via Back. Next stays available so the player can move on. */
  holdAuto: boolean;
  /** Highlighted elim digit was already crossed when this visit started. */
  elimAlreadyCrossed: boolean;
  /** Setup controls are gone because the code is already locked. */
  setupScreenGone?: boolean;
}): boolean {
  if (opts.setupScreenGone) return true;
  if (!guideStepWaitsForAction(opts.step, opts.hasElimTap)) return true;
  return opts.targetMissing || opts.holdAuto || (opts.step === "elim" && opts.elimAlreadyCrossed);
}

/**
 * setup-random advances when Lock becomes ready during this visit.
 * Back landing here with Lock already ready must not bounce forward
 * until the grid goes incomplete and is filled again.
 */
export function shouldAutoAdvanceSetupRandom(opts: {
  step: GuideStep;
  lockReady: boolean;
  holdAuto: boolean;
  seenUnready: boolean;
}): boolean {
  if (opts.step !== "setup-random" || !opts.lockReady) return false;
  if (opts.holdAuto && !opts.seenUnready) return false;
  return true;
}

/**
 * An incomplete setup grid bounces from the lock step back to filling.
 * After the code is locked, or after Back, stay on this coach step.
 */
export function shouldBounceSetupLock(opts: {
  step: GuideStep;
  phaseIsSetup: boolean;
  lockReady: boolean;
  holdAuto: boolean;
}): boolean {
  if (opts.step !== "setup-lock") return false;
  if (!opts.phaseIsSetup || opts.holdAuto) return false;
  return !opts.lockReady;
}

/**
 * Elim advances when the highlighted digit becomes crossed on this visit.
 * A digit that was already crossed on arrival must not immediately advance.
 */
export function shouldAutoAdvanceElim(opts: {
  step: GuideStep;
  alreadyCrossedOnArrival: boolean;
  crossedNow: boolean;
}): boolean {
  if (opts.step !== "elim") return false;
  if (opts.alreadyCrossedOnArrival) return false;
  return opts.crossedNow;
}
