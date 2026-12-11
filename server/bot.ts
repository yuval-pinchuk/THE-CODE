import { randomInt } from "node:crypto";
import type { Axis, Difficulty, Grid, HistoryEntry, LineValues } from "../shared/types.js";
import { getLine, scoreLine } from "./game.js";

export type BotAction =
  | { kind: "guess"; axis: Axis; index: number; values: LineValues }
  | { kind: "solve"; grid: Grid };

const AXES: { axis: Axis; index: number }[] = [
  { axis: "row", index: 0 },
  { axis: "row", index: 1 },
  { axis: "row", index: 2 },
  { axis: "col", index: 0 },
  { axis: "col", index: 1 },
  { axis: "col", index: 2 },
];

let allCodesCache: Grid[] | null = null;

function allCodes(): Grid[] {
  if (allCodesCache) return allCodesCache;
  const digits = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  const out: Grid[] = [];
  function perm(i: number) {
    if (i === digits.length) {
      out.push([
        [digits[0], digits[1], digits[2]],
        [digits[3], digits[4], digits[5]],
        [digits[6], digits[7], digits[8]],
      ]);
      return;
    }
    for (let j = i; j < digits.length; j++) {
      [digits[i], digits[j]] = [digits[j], digits[i]];
      perm(i + 1);
      [digits[i], digits[j]] = [digits[j], digits[i]];
    }
  }
  perm(0);
  allCodesCache = out;
  return out;
}

function shuffle<T>(items: T[]): T[] {
  const next = [...items];
  for (let i = next.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [next[i], next[j]] = [next[j], next[i]];
  }
  return next;
}

function lineKey(axis: Axis, index: number, values: LineValues): string {
  return `${axis}:${index}:${values.join("")}`;
}

function consistentCodes(selfId: string, history: HistoryEntry[]): Grid[] {
  const guesses = history.filter(
    (entry): entry is HistoryEntry & { kind: "guess" } =>
      entry.kind === "guess" && entry.playerId === selfId,
  );
  return allCodes().filter((grid) =>
    guesses.every((guess) => {
      const truth = getLine(grid, guess.axis, guess.index);
      const score = scoreLine(guess.values, truth);
      return score.gold === guess.gold && score.silver === guess.silver;
    }),
  );
}

function randomLine(): LineValues {
  const digits = shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  return [digits[0], digits[1], digits[2]];
}

function knownPerfect(history: HistoryEntry[], selfId: string): Set<string> {
  const keys = new Set<string>();
  for (const entry of history) {
    if (entry.kind === "guess" && entry.playerId === selfId && entry.gold === 3) {
      keys.add(`${entry.axis}:${entry.index}`);
    }
  }
  return keys;
}

function alreadyGuessed(history: HistoryEntry[], selfId: string): Set<string> {
  const keys = new Set<string>();
  for (const entry of history) {
    if (entry.kind === "guess" && entry.playerId === selfId) {
      keys.add(lineKey(entry.axis, entry.index, entry.values));
    }
  }
  return keys;
}

function guessFromCode(grid: Grid, axis: Axis, index: number): LineValues {
  return getLine(grid, axis, index);
}

export function thinkDelayMs(difficulty: Difficulty, turnLimitSeconds: number): number {
  const range =
    difficulty === "easy" ? [3000, 5500] : difficulty === "hard" ? [1000, 2000] : [2000, 4000];
  let ms = range[0] + Math.random() * (range[1] - range[0]);
  if (turnLimitSeconds > 0) {
    ms = Math.min(ms, Math.max(350, turnLimitSeconds * 1000 - 700));
  }
  return Math.round(ms);
}

export function chooseBotAction(
  difficulty: Difficulty,
  selfId: string,
  history: HistoryEntry[],
): BotAction {
  const candidates = consistentCodes(selfId, history);
  const pool = candidates.length > 0 ? candidates : allCodes();

  // Former medium (solve at 1–2 leftover codes) is now hard.
  if (difficulty === "hard" && pool.length <= 2) {
    return { kind: "solve", grid: pool[randomInt(pool.length)] };
  }
  // Former easy unique-code solve is now medium.
  if (difficulty === "medium" && pool.length === 1) {
    return { kind: "solve", grid: pool[0] };
  }
  // Easy often keeps guessing even when the lock is unique.
  if (difficulty === "easy" && pool.length === 1 && randomInt(100) < 35) {
    return { kind: "solve", grid: pool[0] };
  }

  const seen = alreadyGuessed(history, selfId);
  const perfect = knownPerfect(history, selfId);
  const openLines = AXES.filter((line) => !perfect.has(`${line.axis}:${line.index}`));
  const lines = openLines.length > 0 ? openLines : AXES;

  function randomGuess(): BotAction {
    const line = shuffle(lines)[0];
    let values = randomLine();
    for (let n = 0; n < 24 && seen.has(lineKey(line.axis, line.index, values)); n++) {
      values = randomLine();
    }
    return { kind: "guess", axis: line.axis, index: line.index, values };
  }

  function guessFromPool(): BotAction | null {
    const source = pool[randomInt(pool.length)];
    const ordered = shuffle(lines);
    for (const line of ordered) {
      const values = guessFromCode(source, line.axis, line.index);
      if (!seen.has(lineKey(line.axis, line.index, values))) {
        return { kind: "guess", axis: line.axis, index: line.index, values };
      }
    }
    return null;
  }

  if (difficulty === "easy") {
    if (randomInt(10) < 8) return randomGuess();
    return guessFromPool() ?? randomGuess();
  }
  if (difficulty === "medium") {
    if (randomInt(10) < 4) return randomGuess();
    return guessFromPool() ?? randomGuess();
  }

  return guessFromPool() ?? randomGuess();
}
