import assert from "node:assert/strict";
import { test } from "node:test";
import {
  GUIDE_DEMO_COINS,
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
  cellName,
  clearHowToFinished,
  demoElimination,
  eliminationAdvice,
  eliminationFromGuess,
  guideHoleTarget,
  guidePlayingTab,
  hasFinishedHowTo,
  lineFromGrid,
  markHowToFinished,
  noteGuideId,
  readGuideHash,
  elimTapShouldBlockToggle,
  shouldAdvanceElimTap,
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

test("live scoring still matches the server on the practice lock", () => {
  const { axis, index, values } = GUIDE_SAMPLE_GUESS;
  const truth = lineFromGrid(GUIDE_SECRET, axis, index);
  assert.deepEqual(scoreLine(values, truth), liveScoreLine(values, truth));
});

test("How to play explains the table once then History, before Solve", () => {
  assert.deepEqual([...GUIDE_STEPS], [
    "setup-intro",
    "setup-random",
    "setup-lock",
    "guess",
    "elim",
    "elim-tap",
    "history",
    "solve",
    "done",
  ]);
  const names: readonly string[] = GUIDE_STEPS;
  assert.ok(!names.includes("history-tab"));
  assert.ok(!names.includes("history-read"));
  assert.ok(!names.includes("notes"));
  const tableSteps = GUIDE_STEPS.filter((step) => guideHoleTarget(step) === "deduction-board");
  assert.deepEqual(tableSteps, ["elim"]);
  assert.ok(GUIDE_STEPS.indexOf("history") > GUIDE_STEPS.indexOf("elim-tap"));
  assert.ok(GUIDE_STEPS.indexOf("history") < GUIDE_STEPS.indexOf("solve"));
});

test("demo coins are always 0 gold and 1 silver", () => {
  assert.deepEqual({ ...GUIDE_DEMO_COINS }, { gold: 0, silver: 1 });
});

test("forced demo result and elimination cells for every row and column", () => {
  const lines: { axis: "row" | "col"; index: number; values: [number, number, number] }[] = [
    { axis: "row", index: 0, values: [5, 4, 8] },
    { axis: "row", index: 1, values: [9, 1, 2] },
    { axis: "row", index: 2, values: [6, 7, 3] },
    { axis: "col", index: 0, values: [1, 2, 3] },
    { axis: "col", index: 1, values: [4, 5, 6] },
    { axis: "col", index: 2, values: [7, 8, 9] },
  ];
  for (const line of lines) {
    const crosses = demoElimination(line.axis, line.index, line.values);
    assert.equal(crosses.length, 3, `${line.axis}${line.index}`);
    for (let slot = 0; slot < 3; slot++) {
      const row = line.axis === "row" ? line.index : slot;
      const col = line.axis === "col" ? line.index : slot;
      assert.deepEqual(crosses[slot], { row, col, digit: line.values[slot] });
      assert.match(noteGuideId(row, col, line.values[slot]), /^note-[XYZ][ABC]-[1-9]$/);
    }
    const advice = eliminationAdvice(
      line.axis,
      line.index,
      line.values,
      GUIDE_DEMO_COINS.gold,
      GUIDE_DEMO_COINS.silver,
    );
    assert.match(advice.body, /0 gold, 1 silver/);
    assert.match(advice.body, new RegExp(String(line.values[0])));
  }
});

test("column A 1 2 3 names AX AY AZ and crosses those cells", () => {
  const values: [number, number, number] = [1, 2, 3];
  const crosses = demoElimination("col", 0, values);
  assert.deepEqual(crosses, [
    { row: 0, col: 0, digit: 1 },
    { row: 1, col: 0, digit: 2 },
    { row: 2, col: 0, digit: 3 },
  ]);
  assert.equal(cellName(0, 0), "AX");
  assert.equal(cellName(1, 0), "AY");
  assert.equal(cellName(2, 0), "AZ");
  const advice = eliminationAdvice("col", 0, values, 0, 1);
  assert.match(advice.body, /0 gold, 1 silver on A: 1 · 2 · 3/);
  assert.match(advice.body, /Cross 1 from AX, 2 from AY and 3 from AZ/);
});

test("row X 5 4 8 names AX BX CX", () => {
  const values: [number, number, number] = [5, 4, 8];
  const crosses = demoElimination("row", 0, values);
  assert.deepEqual(crosses, [
    { row: 0, col: 0, digit: 5 },
    { row: 0, col: 1, digit: 4 },
    { row: 0, col: 2, digit: 8 },
  ]);
  const advice = eliminationAdvice("row", 0, values, 0, 1);
  assert.match(advice.body, /0 gold, 1 silver on X: 5 · 4 · 8/);
  assert.match(advice.body, /Cross 5 from AX, 4 from BX and 8 from CX/);
});

test("a miss still crosses those digits from every cell of the line", () => {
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

test("How to play prompt stays off after skip and after a simulated reopen", () => {
  const storage = memoryStorage();
  assert.equal(shouldOfferHowTo(storage), true);
  markHowToFinished(storage);
  const reopened = memoryStorage({ [HOW_TO_STORAGE_KEY]: storage.getItem(HOW_TO_STORAGE_KEY)! });
  assert.equal(shouldOfferHowTo(reopened), false);
  assert.equal(hasFinishedHowTo(reopened), true);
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
  assert.equal(GUIDE_STEPS.length, 9);
  const expected: Record<
    (typeof GUIDE_STEPS)[number],
    { tab: ReturnType<typeof guidePlayingTab>; target: string | null }
  > = {
    "setup-intro": { tab: null, target: "setup-grid" },
    "setup-random": { tab: null, target: "setup-random" },
    "setup-lock": { tab: null, target: "setup-lock" },
    guess: { tab: "notes", target: "guess-panel" },
    elim: { tab: "notes", target: "deduction-board" },
    "elim-tap": { tab: "notes", target: "elim-digit" },
    history: { tab: "history", target: "history-panel" },
    solve: { tab: "notes", target: "guess-solve" },
    done: { tab: "notes", target: null },
  };
  for (const step of GUIDE_STEPS) {
    assert.equal(guidePlayingTab(step), expected[step].tab, step);
    assert.equal(guideHoleTarget(step), expected[step].target, step);
    if (expected[step].target && expected[step].tab === null) {
      assert.ok(step.startsWith("setup-"));
    }
    if (expected[step].target === "deduction-board" || expected[step].target === "elim-digit") {
      assert.equal(guidePlayingTab(step), "notes");
    }
  }
});

test("guide hashes open How to play", () => {
  assert.equal(readGuideHash("#howto"), "guide");
  assert.equal(readGuideHash("#demo"), "guide");
  assert.equal(readGuideHash("#room"), null);
});

test("elim-tap advances only after the highlighted digit is crossed", () => {
  const empty = Array.from({ length: 3 }, () =>
    Array.from({ length: 3 }, () => Array.from({ length: 9 }, () => false)),
  );
  const target = { row: 0, col: 0, digit: 5 };
  assert.equal(shouldAdvanceElimTap("elim-tap", target, empty), false);
  assert.equal(elimTapShouldBlockToggle("elim-tap", target, empty), false);
  assert.equal(shouldAdvanceElimTap("elim-tap", null, empty), false);
  const marked = empty.map((row) => row.map((cell) => [...cell]));
  marked[0][0][4] = true;
  assert.equal(shouldAdvanceElimTap("elim-tap", target, marked), true);
  assert.equal(shouldAdvanceElimTap("history", target, marked), false);
  assert.equal(shouldAdvanceElimTap("elim", target, marked), false);
  const colTarget = { row: 1, col: 1, digit: 8 };
  assert.equal(shouldAdvanceElimTap("elim-tap", colTarget, marked), false);
  marked[1][1][7] = true;
  assert.equal(shouldAdvanceElimTap("elim-tap", colTarget, marked), true);
});

test("already-crossed elim-tap digit stays crossed and a tap may advance", () => {
  const empty = Array.from({ length: 3 }, () =>
    Array.from({ length: 3 }, () => Array.from({ length: 9 }, () => false)),
  );
  const target = { row: 0, col: 0, digit: 5 };
  assert.equal(elimTapShouldBlockToggle("elim-tap", target, empty), false);
  const marked = empty.map((row) => row.map((cell) => cell.map((v) => v)));
  marked[0][0][4] = true;
  assert.equal(elimTapShouldBlockToggle("elim-tap", target, marked), true);
  assert.equal(shouldAdvanceElimTap("elim-tap", target, marked), true);
  assert.equal(elimTapShouldBlockToggle("elim", target, marked), false);
});
