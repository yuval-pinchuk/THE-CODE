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

export const HOW_TO_STORAGE_KEY = "ninelock_howto_v1";

export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function hasFinishedHowTo(storage: StorageLike): boolean {
  return storage.getItem(HOW_TO_STORAGE_KEY) === "1";
}

export function markHowToFinished(storage: StorageLike): void {
  storage.setItem(HOW_TO_STORAGE_KEY, "1");
}

export function clearHowToFinished(storage: StorageLike): void {
  storage.removeItem(HOW_TO_STORAGE_KEY);
}

export function readGuideHash(hash: string): "tutorial" | "demo" | null {
  const id = hash.replace(/^#/, "").toLowerCase();
  if (id === "demo") return "demo";
  if (id === "howto" || id === "tutorial") return "tutorial";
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

export type TutorialVisual = "lines" | "coins";

export const TUTORIAL_STEPS: { title: string; body: string; visual?: TutorialVisual }[] = [
  {
    title: "Crack the 3×3 lock",
    body: "Each player hides a code: digits 1–9 used once. You win by solving someone else’s full grid.",
  },
  {
    title: "Hide your code",
    body: "At the start, tap cells and digits to place 1–9. That’s the lock others try to crack — they never see it.",
  },
  {
    title: "Guess a row or column",
    body: "On your turn pick a line: rows X Y Z or columns A B C, then three digits. You’ll get gold and silver coins back.",
    visual: "lines",
  },
  {
    title: "Gold and silver",
    body: "Gold: right digit in the right place. Silver: right digit in the wrong place on that line. Miss: none of those digits.",
    visual: "coins",
  },
  {
    title: "Notes, then Solve",
    body: "Mark clues on your board. When you know all nine digits, tap Solve. One wrong solve and the turn passes.",
  },
];

/** Fixed opponent code used by the on-device demo (no server). */
export const DEMO_SECRET: Grid = [
  [4, 9, 2],
  [3, 5, 7],
  [8, 1, 6],
];

export type DemoStep = {
  title: string;
  body: string;
  reveal: boolean;
  guess: { axis: Axis; index: number; values: LineValues } | null;
};

export const DEMO_STEPS: DemoStep[] = [
  {
    title: "Someone hid this lock",
    body: "Digits 1–9 once each. You only see blanks until you guess.",
    reveal: false,
    guess: null,
  },
  {
    title: "Guess row X: 2 · 9 · 4",
    body: "Same three digits as the top row, but shuffled.",
    reveal: false,
    guess: { axis: "row", index: 0, values: [2, 9, 4] },
  },
  {
    title: "Read the coins",
    body: "One gold (9 is in the middle). Two silver (2 and 4 are in the row, wrong cells).",
    reveal: false,
    guess: { axis: "row", index: 0, values: [2, 9, 4] },
  },
  {
    title: "Solve the whole grid",
    body: "When every cell is known, submit the 3×3. Correct solve — you win that lock.",
    reveal: true,
    guess: null,
  },
];

export function demoCoins(step: DemoStep): { gold: number; silver: number } | null {
  if (!step.guess) return null;
  const truth = lineFromGrid(DEMO_SECRET, step.guess.axis, step.guess.index);
  return scoreLine(step.guess.values, truth);
}

export function demoLineName(step: DemoStep): string | null {
  if (!step.guess) return null;
  return lineLabel(step.guess.axis, step.guess.index);
}

/** Board shown in the demo: full secret when revealed, else the guessed line only. */
export function demoBoard(step: DemoStep): (number | null)[][] {
  const board: (number | null)[][] = step.reveal
    ? DEMO_SECRET.map((row) => [...row])
    : [
        [null, null, null],
        [null, null, null],
        [null, null, null],
      ];
  if (step.guess && !step.reveal) {
    const { axis, index, values } = step.guess;
    for (let i = 0; i < 3; i++) {
      if (axis === "row") board[index][i] = values[i];
      else board[i][index] = values[i];
    }
  }
  return board;
}

export function isDemoGuessCell(step: DemoStep, row: number, col: number): boolean {
  if (!step.guess) return false;
  return step.guess.axis === "row" ? row === step.guess.index : col === step.guess.index;
}
