import assert from "node:assert/strict";
import { test } from "node:test";
import {
  GUIDE_SAMPLE_GUESS,
  GUIDE_SECRET,
  GUIDE_STEPS,
  HOW_TO_LEGACY_KEY,
  HOW_TO_STORAGE_KEY,
  INTRO_FRAME_COLOR,
  INTRO_HOLD_LAST_MS,
  INTRO_PLACEHOLDER_MS,
  INTRO_PLAYBACK_RATE,
  INTRO_VIDEO_PATH,
  LAUNCH_FADE_MS,
  OPENING_BRAND_MS,
  clearHowToFinished,
  eliminationAdvice,
  eliminationFromGuess,
  guideHoleTarget,
  guidePlayingTab,
  hasFinishedHowTo,
  lineFromGrid,
  markHowToFinished,
  readGuideHash,
  scoreLine,
  shouldOfferHowTo,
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

test("sample How to play guess is 0 gold and 1 silver on the practice lock", () => {
  const { axis, index, values } = GUIDE_SAMPLE_GUESS;
  const truth = lineFromGrid(GUIDE_SECRET, axis, index);
  const coins = scoreLine(values, truth);
  assert.deepEqual(coins, { gold: 0, silver: 1 });
  assert.deepEqual(liveScoreLine(values, truth), coins);
});

test("one silver only crosses the guessed cells, not the whole line", () => {
  const { axis, index, values } = GUIDE_SAMPLE_GUESS;
  const coins = scoreLine(values, lineFromGrid(GUIDE_SECRET, axis, index));
  const crosses = eliminationFromGuess(axis, index, values, coins.gold, coins.silver);
  assert.deepEqual(crosses, [
    { row: 0, col: 0, digit: 5 },
    { row: 0, col: 1, digit: 4 },
    { row: 0, col: 2, digit: 8 },
  ]);
  const advice = eliminationAdvice(axis, index, values, coins.gold, coins.silver);
  assert.match(advice.body, /do not wipe/i);
});

test("a miss crosses those digits from every cell of the line", () => {
  const values: [number, number, number] = [1, 3, 6];
  const coins = scoreLine(values, lineFromGrid(GUIDE_SECRET, "row", 0));
  assert.deepEqual(coins, { gold: 0, silver: 0 });
  const crosses = eliminationFromGuess("row", 0, values, coins.gold, coins.silver);
  assert.equal(crosses.length, 9);
  assert.ok(crosses.every((c) => c.row === 0 && [1, 3, 6].includes(c.digit)));
});

test("legacy v1 how-to flag is treated as already asked", () => {
  const storage = memoryStorage({ [HOW_TO_LEGACY_KEY]: "1" });
  assert.equal(shouldOfferHowTo(storage), false);
  assert.equal(hasFinishedHowTo(storage), true);
  assert.equal(storage.getItem(HOW_TO_STORAGE_KEY), "1");
});

test("first launch still offers how to play until yes/no or finish", () => {
  const storage = memoryStorage();
  assert.equal(shouldOfferHowTo(storage), true);
  markHowToFinished(storage);
  assert.equal(shouldOfferHowTo(storage), false);
});

test("intro video slot is a public mp4 path and placeholder lasts about 4s", () => {
  assert.equal(INTRO_VIDEO_PATH, "/intro/botimon-intro.mp4");
  assert.equal(INTRO_PLACEHOLDER_MS, 4000);
  assert.equal(INTRO_FRAME_COLOR, "#000000");
  assert.equal(INTRO_PLAYBACK_RATE, 0.65);
  assert.equal(INTRO_HOLD_LAST_MS, 1400);
  assert.equal(OPENING_BRAND_MS, 2400);
  assert.equal(LAUNCH_FADE_MS, 600);
});

test("each How to play step highlights a target that lives on the matching tab", () => {
  assert.equal(GUIDE_STEPS.length, 11);
  const needNotes = new Set(["deduction-board", "elim-digit", "guess-panel", "guess-solve"]);
  for (const step of GUIDE_STEPS) {
    const tab = guidePlayingTab(step);
    const target = guideHoleTarget(step);
    if (step.startsWith("setup-")) {
      assert.equal(tab, null);
      continue;
    }
    if (step === "history-read") {
      assert.equal(tab, "history");
      assert.equal(target, "history-panel");
    } else if (step === "history-tab") {
      assert.equal(tab, "notes");
      assert.equal(target, "tab-history");
    } else if (step === "done") {
      assert.equal(tab, "notes");
      assert.equal(target, null);
    } else if (step === "elim-tap") {
      assert.equal(tab, "notes");
      assert.equal(target, "elim-digit");
    } else {
      assert.equal(tab, "notes");
      assert.ok(target);
      if (needNotes.has(target!)) assert.equal(tab, "notes");
    }
  }
  const sample = GUIDE_SAMPLE_GUESS;
  const crosses = eliminationFromGuess(
    sample.axis,
    sample.index,
    sample.values,
    0,
    1,
  );
  assert.ok(crosses[0]);
  assert.equal(crosses[0].row, 0);
  assert.equal(crosses[0].col, 0);
  assert.equal(crosses[0].digit, 5);
});

test("guide hashes open How to play", () => {
  assert.equal(readGuideHash("#howto"), "guide");
  assert.equal(readGuideHash("#demo"), "guide");
  assert.equal(readGuideHash("#room"), null);
});
