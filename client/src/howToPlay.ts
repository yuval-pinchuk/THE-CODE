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
/** Hold the last frame before cross-fading to the opening mark. */
export const INTRO_HOLD_LAST_MS = 1400;
/** Nine Lock mark after the clip (not including cross-fades). */
export const OPENING_BRAND_MS = 2400;
export const LAUNCH_FADE_MS = 600;
export const HOW_TO_PROMPT_DELAY_MS = 1000;
/** Session-only: intro already played in this tab. */
export const INTRO_SESSION_KEY = "ninelock_intro_shown";
export const GUIDE_PLAYER_ID = "guide-you";
export const GUIDE_BOT_ID = "guide-cpu";
export const GUIDE_ROOM = "0000";

export const GUIDE_STEPS = [
  "setup-intro",
  "setup-random",
  "setup-lock",
  "guess",
  "elim",
  "elim-tap",
  "history",
  "solve",
  "done",
] as const;

export type GuideStep = (typeof GUIDE_STEPS)[number];
export type GuidePlayTab = "notes" | "history" | "code";

/** Forced coins for every How to play guess, regardless of GUIDE_SECRET. */
export const GUIDE_DEMO_COINS = { gold: 0, silver: 1 } as const;

export function cellName(row: number, col: number): string {
  return `${COL_LABELS[col]}${ROW_LABELS[row]}`;
}

export function noteGuideId(row: number, col: number, digit: number): string {
  return `note-${ROW_LABELS[row]}${COL_LABELS[col]}-${digit}`;
}

/** Advance elim-tap only after the highlighted digit is marked crossed. */
export function shouldAdvanceElimTap(
  step: GuideStep,
  target: { row: number; col: number; digit: number } | null | undefined,
  crossed: boolean[][][],
): boolean {
  if (step !== "elim-tap" || !target) return false;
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
    case "elim-tap":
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
      return "deduction-board";
    case "guess":
      return "guess-panel";
    case "elim-tap":
      return "elim-digit";
    case "history":
      return "history-panel";
    case "solve":
      return "guess-solve";
    case "done":
      return null;
  }
}

export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function hasFinishedHowTo(storage: StorageLike): boolean {
  if (storage.getItem(HOW_TO_STORAGE_KEY) === "1") return true;
  if (storage.getItem(HOW_TO_LEGACY_KEY) === "1") {
    storage.setItem(HOW_TO_STORAGE_KEY, "1");
    return true;
  }
  return false;
}

export function shouldOfferHowTo(storage: StorageLike): boolean {
  return !hasFinishedHowTo(storage);
}

export function markHowToFinished(storage: StorageLike): void {
  storage.setItem(HOW_TO_STORAGE_KEY, "1");
}

export function clearHowToFinished(storage: StorageLike): void {
  storage.removeItem(HOW_TO_STORAGE_KEY);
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

/**
 * Crosses you can mark from one guess, using the same gold/silver rules as play.
 * 0 gold: that digit is not in the guessed cell.
 * 0 gold and 0 silver (a miss): those digits are not anywhere on the line.
 * 1 silver with 0 gold: exactly one guessed digit is on the line, but in another cell —
 * so you only cross each guessed digit from its own cell, not from the whole line.
 */
export function eliminationFromGuess(
  axis: Axis,
  index: number,
  values: LineValues,
  gold: number,
  silver: number,
): { row: number; col: number; digit: number }[] {
  const out: { row: number; col: number; digit: number }[] = [];
  const add = (row: number, col: number, digit: number) => {
    if (!out.some((x) => x.row === row && x.col === col && x.digit === digit)) {
      out.push({ row, col, digit });
    }
  };
  if (gold === 0) {
    for (let i = 0; i < 3; i++) {
      const cell = cellOfLine(axis, index, i);
      add(cell.row, cell.col, values[i]);
    }
  }
  if (gold === 0 && silver === 0) {
    for (let slot = 0; slot < 3; slot++) {
      const cell = cellOfLine(axis, index, slot);
      for (const digit of values) add(cell.row, cell.col, digit);
    }
  }
  return out;
}

export function eliminationAdvice(
  axis: Axis,
  index: number,
  values: LineValues,
  gold: number,
  silver: number,
): { title: string; body: string } {
  const line = lineLabel(axis, index);
  const digits = values.join(" · ");
  if (gold === 0 && silver === 0) {
    return {
      title: "Miss: wipe those digits from the line",
      body: `${digits} are not on ${line} at all. On the deduction board, cross each of them in all three cells of ${line}.`,
    };
  }
  if (gold === 0 && silver === 1) {
    const marks = [0, 1, 2].map((slot) => {
      const cell = cellOfLine(axis, index, slot);
      return { digit: values[slot], name: cellName(cell.row, cell.col) };
    });
    return {
      title: "One silver: cross the guessed cells",
      body: `You scored 0 gold and 1 silver on ${line}: ${digits}. Because you got one silver, the guessed numbers are in the wrong place, so you can cross each of them out of the cell where you placed it. ${marks[0].digit} is not in ${marks[0].name}, ${marks[1].digit} is not in ${marks[1].name}, and ${marks[2].digit} is not in ${marks[2].name}, so cross ${marks[0].digit} from ${marks[0].name}, ${marks[1].digit} from ${marks[1].name} and ${marks[2].digit} from ${marks[2].name}.`,
    };
  }
  if (gold === 0) {
    return {
      title: "No gold: those spots are wrong",
      body: `None of ${digits} sit in the cell you guessed. Cross each from that cell on the deduction board. ${silver} silver means that many of them still belong somewhere else on ${line}.`,
    };
  }
  return {
    title: "Mark the board from the coins",
    body: `${gold} gold ${silver} silver on ${line}. Gold digits stay in those cells. Silver digits are on the line, but not in the guessed cell — cross them only there.`,
  };
}

/** Hidden code used while How to play is running (local, no server). */
export const GUIDE_SECRET: Grid = [
  [4, 9, 2],
  [3, 5, 7],
  [8, 1, 6],
];

/** Suggested first guess; the demo still records 0 gold 1 silver for any line. */
export const GUIDE_SAMPLE_GUESS: { axis: Axis; index: number; values: LineValues } = {
  axis: "row",
  index: 0,
  values: [5, 4, 8],
};

export function demoElimination(
  axis: Axis,
  index: number,
  values: LineValues,
): { row: number; col: number; digit: number }[] {
  return eliminationFromGuess(
    axis,
    index,
    values,
    GUIDE_DEMO_COINS.gold,
    GUIDE_DEMO_COINS.silver,
  );
}

export const GUIDE_YOUR_CODE: Grid = [
  [1, 2, 3],
  [4, 5, 6],
  [7, 8, 9],
];
