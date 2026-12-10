import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEMO_SECRET,
  DEMO_STEPS,
  HOW_TO_STORAGE_KEY,
  TUTORIAL_STEPS,
  clearHowToFinished,
  demoBoard,
  demoCoins,
  hasFinishedHowTo,
  isDemoGuessCell,
  lineFromGrid,
  markHowToFinished,
  readGuideHash,
  scoreLine,
} from "../client/src/howToPlay.ts";
import { scoreLine as liveScoreLine } from "../server/game.ts";

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const data = { ...initial };
  return {
    get length() {
      return Object.keys(data).length;
    },
    clear() {
      for (const key of Object.keys(data)) delete data[key];
    },
    getItem(key: string) {
      return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null;
    },
    key() {
      return null;
    },
    removeItem(key: string) {
      delete data[key];
    },
    setItem(key: string, value: string) {
      data[key] = value;
    },
  };
}

test("tutorial stays skippable and does not return after finish", () => {
  const storage = memoryStorage();
  assert.equal(hasFinishedHowTo(storage), false);
  markHowToFinished(storage);
  assert.equal(storage.getItem(HOW_TO_STORAGE_KEY), "1");
  assert.equal(hasFinishedHowTo(storage), true);
  clearHowToFinished(storage);
  assert.equal(hasFinishedHowTo(storage), false);
});

test("tutorial explains the goal and the controls", () => {
  assert.ok(TUTORIAL_STEPS.length >= 5);
  const text = TUTORIAL_STEPS.map((s) => `${s.title} ${s.body}`).join(" ");
  assert.match(text, /3×3|3x3/i);
  assert.match(text, /Gold/i);
  assert.match(text, /Silver/i);
  assert.match(text, /Solve/i);
  assert.match(text, /X Y Z/);
  assert.match(text, /A B C/);
});

test("demo coins match live scoring on the secret grid", () => {
  const guessStep = DEMO_STEPS.find((s) => s.guess);
  assert.ok(guessStep?.guess);
  const coins = demoCoins(guessStep);
  assert.deepEqual(coins, { gold: 1, silver: 2 });
  const truth = lineFromGrid(DEMO_SECRET, guessStep.guess.axis, guessStep.guess.index);
  assert.deepEqual(scoreLine(guessStep.guess.values, truth), coins);
  assert.deepEqual(liveScoreLine(guessStep.guess.values, truth), coins);
});

test("demo guess steps paint the guessed line on the board", () => {
  const guessStep = DEMO_STEPS.find((s) => s.guess);
  assert.ok(guessStep?.guess);
  const board = demoBoard(guessStep);
  assert.deepEqual(board[0], [2, 9, 4]);
  assert.deepEqual(board[1], [null, null, null]);
  assert.equal(isDemoGuessCell(guessStep, 0, 0), true);
  assert.equal(isDemoGuessCell(guessStep, 0, 2), true);
  assert.equal(isDemoGuessCell(guessStep, 1, 0), false);
  const hidden = demoBoard(DEMO_STEPS[0]);
  assert.deepEqual(hidden, [
    [null, null, null],
    [null, null, null],
    [null, null, null],
  ]);
  const solved = demoBoard(DEMO_STEPS[DEMO_STEPS.length - 1]);
  assert.deepEqual(solved, DEMO_SECRET);
});

test("guide hashes open tutorial or demo", () => {
  assert.equal(readGuideHash("#demo"), "demo");
  assert.equal(readGuideHash("#howto"), "tutorial");
  assert.equal(readGuideHash("#tutorial"), "tutorial");
  assert.equal(readGuideHash("#room"), null);
});
