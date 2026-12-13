import assert from "node:assert/strict";
import { test } from "node:test";
import {
  GUIDE_HISTORY_BODY,
  GUIDE_SAMPLE_GUESS,
  GUIDE_SECRET,
  GUIDE_STEPS,
  SILVER_MEDAL_COPY,
  HOW_TO_LEGACY_KEY,
  HOW_TO_STORAGE_KEY,
  INTRO_FRAME_COLOR,
  INTRO_HOLD_LAST_MS,
  INTRO_PLACEHOLDER_MS,
  INTRO_PLAYBACK_RATE,
  INTRO_SOURCE_MS,
  INTRO_STALL_MARGIN_MS,
  INTRO_STALL_MS,
  INTRO_VIDEO_PATH,
  LAUNCH_FADE_MS,
  OPENING_BRAND_MS,
  cellName,
  clearHowToFinished,
  demoElimination,
  eliminationAdvice,
  eliminationFromGuess,
  guideFeedback,
  guideForwardFinishes,
  guideHoleTarget,
  guidePlayingTab,
  guideSetupScreenGone,
  guideShowsBack,
  guideShowsNext,
  nextGuideStep,
  previousGuideStep,
  shouldAutoAdvanceElim,
  shouldAutoAdvanceSetupRandom,
  shouldBounceSetupLock,
  hasFinishedHowTo,
  lineFromGrid,
  markHowToFinished,
  marksFromTruth,
  noteGuideId,
  readGuideHash,
  elimTapShouldBlockToggle,
  shouldAdvanceElimTap,
  scoreLine,
  shouldOfferHowTo,
  type StorageLike,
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

test("How to play is 8 steps: table once on elim, then History, then Solve", () => {
  assert.deepEqual([...GUIDE_STEPS], [
    "setup-intro",
    "setup-random",
    "setup-lock",
    "guess",
    "elim",
    "history",
    "solve",
    "done",
  ]);
  assert.equal(GUIDE_STEPS.length, 8);
  const names: readonly string[] = GUIDE_STEPS;
  assert.ok(!names.includes("elim-tap"));
  assert.ok(!names.includes("history-tab"));
  assert.equal(guideHoleTarget("elim"), "elim-digit");
  assert.ok(GUIDE_STEPS.indexOf("history") > GUIDE_STEPS.indexOf("elim"));
  assert.ok(GUIDE_STEPS.indexOf("history") < GUIDE_STEPS.indexOf("solve"));
});

test("guide scores the guess the player made against the demo lock", () => {
  const row = guideFeedback("row", 0, [5, 4, 8]);
  assert.deepEqual({ gold: row.gold, silver: row.silver }, { gold: 0, silver: 1 });
  assert.match(row.body, /X: 5 · 4 · 8/);
  assert.match(row.body, /0 gold, 1 silver/);
  assert.match(row.body, /Tap 5 in AX/);
  assert.match(row.body, new RegExp(SILVER_MEDAL_COPY.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.doesNotMatch(row.body, /Wrong cells/);
  assert.equal(row.tap?.digit, 5);
  assert.equal(cellName(row.tap!.row, row.tap!.col), "AX");

  const col = guideFeedback("col", 0, [1, 2, 5]);
  assert.deepEqual({ gold: col.gold, silver: col.silver }, { gold: 0, silver: 0 });
  assert.match(col.body, /A: 1 · 2 · 5/);
  assert.match(col.body, /miss/);
  assert.match(col.body, /Tap 1 in AX/);
  assert.notEqual(row.body, col.body);
});

test("guide feedback covers gold, miss, and mixed coins", () => {
  const three = guideFeedback("row", 0, [4, 9, 2]);
  assert.deepEqual({ gold: three.gold, silver: three.silver }, { gold: 3, silver: 0 });
  assert.equal(three.crosses.length, 0);
  assert.equal(three.tap, null);
  assert.match(three.body, /3 gold/);
  assert.doesNotMatch(three.body, /Tap /);

  const miss = guideFeedback("row", 0, [1, 3, 6]);
  assert.deepEqual({ gold: miss.gold, silver: miss.silver }, { gold: 0, silver: 0 });
  assert.equal(miss.crosses.length, 9);

  const mixed = guideFeedback("col", 0, [4, 5, 6]);
  assert.equal(mixed.gold, 1);
  assert.ok(mixed.crosses.length >= 1);
  assert.match(mixed.body, /A: 4 · 5 · 6/);
  assert.match(mixed.body, /Gold stays/);
});

test("column and row guesses name the line and cells they used", () => {
  const col = guideFeedback("col", 1, [9, 1, 2]);
  assert.match(col.body, /^B: 9 · 1 · 2/);
  const row = guideFeedback("row", 2, [8, 1, 6]);
  assert.match(row.body, /^Z: 8 · 1 · 6/);
  assert.equal(row.gold, 3);
});

test("demo elimination matches truth-based marks", () => {
  const values: [number, number, number] = [5, 4, 8];
  const truth = lineFromGrid(GUIDE_SECRET, "row", 0);
  assert.deepEqual(demoElimination("row", 0, values), marksFromTruth("row", 0, values, truth));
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
  assert.equal(INTRO_SOURCE_MS, 4000);
  assert.equal(INTRO_HOLD_LAST_MS, 1400);
  assert.equal(OPENING_BRAND_MS, 2400);
  assert.equal(LAUNCH_FADE_MS, 600);
  const playMs = Math.ceil(INTRO_SOURCE_MS / INTRO_PLAYBACK_RATE);
  assert.equal(INTRO_STALL_MS, playMs + INTRO_HOLD_LAST_MS + INTRO_STALL_MARGIN_MS);
  assert.ok(INTRO_STALL_MS > playMs + INTRO_HOLD_LAST_MS);
  assert.ok(INTRO_STALL_MS <= 10_000);
});

test("how-to storage failures do not throw and do not block launch", () => {
  const denied: StorageLike = {
    getItem() {
      throw new Error("SecurityError");
    },
    setItem() {
      throw new Error("QuotaExceededError");
    },
    removeItem() {
      throw new Error("SecurityError");
    },
  };
  assert.doesNotThrow(() => hasFinishedHowTo(denied));
  assert.equal(hasFinishedHowTo(denied), false);
  assert.equal(shouldOfferHowTo(denied), true);
  assert.doesNotThrow(() => markHowToFinished(denied));
  assert.doesNotThrow(() => clearHowToFinished(denied));

  const legacyWriteFails: StorageLike = {
    getItem(key: string) {
      if (key === HOW_TO_LEGACY_KEY) return "1";
      return null;
    },
    setItem() {
      throw new Error("QuotaExceededError");
    },
    removeItem() {
      throw new Error("SecurityError");
    },
  };
  assert.equal(hasFinishedHowTo(legacyWriteFails), true);
  assert.equal(shouldOfferHowTo(legacyWriteFails), false);
});

test("each How to play step highlights a target that lives on the matching tab", () => {
  assert.equal(GUIDE_STEPS.length, 8);
  const expected: Record<
    (typeof GUIDE_STEPS)[number],
    { tab: ReturnType<typeof guidePlayingTab>; target: string | null }
  > = {
    "setup-intro": { tab: null, target: "setup-grid" },
    "setup-random": { tab: null, target: "setup-random" },
    "setup-lock": { tab: null, target: "setup-lock" },
    guess: { tab: "notes", target: "guess-panel" },
    elim: { tab: "notes", target: "elim-digit" },
    history: { tab: "history", target: "history-panel" },
    solve: { tab: "notes", target: "guess-solve" },
    done: { tab: "notes", target: null },
  };
  for (const step of GUIDE_STEPS) {
    assert.equal(guidePlayingTab(step), expected[step].tab, step);
    assert.equal(guideHoleTarget(step), expected[step].target, step);
  }
});

test("guide hashes open How to play", () => {
  assert.equal(readGuideHash("#howto"), "guide");
  assert.equal(readGuideHash("#demo"), "guide");
  assert.equal(readGuideHash("#room"), null);
});

test("elim advances only after the highlighted digit is crossed", () => {
  const empty = Array.from({ length: 3 }, () =>
    Array.from({ length: 3 }, () => Array.from({ length: 9 }, () => false)),
  );
  const target = { row: 0, col: 0, digit: 5 };
  assert.equal(shouldAdvanceElimTap("elim", target, empty), false);
  assert.equal(elimTapShouldBlockToggle("elim", target, empty), false);
  assert.equal(shouldAdvanceElimTap("elim", null, empty), false);
  const marked = empty.map((row) => row.map((cell) => [...cell]));
  marked[0][0][4] = true;
  assert.equal(shouldAdvanceElimTap("elim", target, marked), true);
  assert.equal(shouldAdvanceElimTap("history", target, marked), false);
  assert.equal(shouldAdvanceElimTap("guess", target, marked), false);
  const colTarget = { row: 1, col: 1, digit: 8 };
  assert.equal(shouldAdvanceElimTap("elim", colTarget, marked), false);
  marked[1][1][7] = true;
  assert.equal(shouldAdvanceElimTap("elim", colTarget, marked), true);
});

test("already-crossed elim digit stays crossed and a tap may advance", () => {
  const empty = Array.from({ length: 3 }, () =>
    Array.from({ length: 3 }, () => Array.from({ length: 9 }, () => false)),
  );
  const target = { row: 0, col: 0, digit: 5 };
  assert.equal(elimTapShouldBlockToggle("elim", target, empty), false);
  const marked = empty.map((row) => row.map((cell) => cell.map((v) => v)));
  marked[0][0][4] = true;
  assert.equal(elimTapShouldBlockToggle("elim", target, marked), true);
  assert.equal(shouldAdvanceElimTap("elim", target, marked), true);
  assert.equal(elimTapShouldBlockToggle("history", target, marked), false);
});

test("elim coach explains a silver medal and where to cross it out", () => {
  const row = guideFeedback("row", 0, [1, 2, 3]);
  assert.deepEqual({ gold: row.gold, silver: row.silver }, { gold: 0, silver: 1 });
  assert.equal(row.title, "One silver");
  assert.equal(
    row.body,
    `X: 1 · 2 · 3 — 0 gold, 1 silver. ${SILVER_MEDAL_COPY} Tap 1 in AX.`,
  );

  const two = guideFeedback("row", 0, [9, 2, 1]);
  assert.deepEqual({ gold: two.gold, silver: two.silver }, { gold: 0, silver: 2 });
  assert.match(two.body, /0 gold, 2 silver/);
  assert.ok(two.body.includes(SILVER_MEDAL_COPY));

  const both = guideFeedback("row", 1, [3, 7, 1]);
  assert.equal(both.gold, 1);
  assert.equal(both.silver, 1);
  assert.match(both.body, /Gold stays\. /);
  assert.ok(both.body.includes(SILVER_MEDAL_COPY));

  const miss = guideFeedback("row", 0, [1, 3, 6]);
  assert.equal(miss.gold, 0);
  assert.equal(miss.silver, 0);
  assert.doesNotMatch(miss.body, /silver medal/);
  const three = guideFeedback("row", 0, [4, 9, 2]);
  assert.doesNotMatch(three.body, /silver medal/);
});

test("history coach lets the player decide what to mark", () => {
  assert.equal(
    GUIDE_HISTORY_BODY,
    "Every guess and its coins live here. Tap a guess to mark or cross out what you decide from your other guesses.",
  );
  assert.doesNotMatch(GUIDE_HISTORY_BODY, /see which digits got gold or silver/);
  assert.doesNotMatch(GUIDE_HISTORY_BODY, /reveal which digit earned the medal/);
});

test("after the code is locked, back twice then next stays in the guide", () => {
  assert.equal(previousGuideStep("guess"), "setup-lock");
  assert.equal(previousGuideStep("setup-lock"), "setup-random");
  assert.equal(guideSetupScreenGone("setup-random", false), true);
  assert.equal(guideSetupScreenGone("setup-lock", false), true);
  assert.equal(guideSetupScreenGone("guess", false), false);
  assert.equal(guideSetupScreenGone("setup-random", true), false);

  assert.equal(
    guideShowsNext({
      step: "setup-random",
      hasElimTap: false,
      targetMissing: true,
      holdAuto: true,
      elimAlreadyCrossed: false,
      setupScreenGone: true,
    }),
    true,
  );
  assert.equal(
    guideForwardFinishes({
      step: "setup-random",
      targetMissing: true,
      holdAuto: false,
      phaseIsSetup: false,
    }),
    false,
  );
  assert.equal(nextGuideStep("setup-random"), "setup-lock");
  assert.equal(
    guideShowsNext({
      step: "setup-lock",
      hasElimTap: false,
      targetMissing: true,
      holdAuto: false,
      elimAlreadyCrossed: false,
      setupScreenGone: true,
    }),
    true,
  );
  assert.equal(
    guideForwardFinishes({
      step: "setup-lock",
      targetMissing: true,
      holdAuto: false,
      phaseIsSetup: false,
    }),
    false,
  );
  assert.equal(nextGuideStep("setup-lock"), "guess");
  assert.equal(
    guideForwardFinishes({
      step: "setup-random",
      targetMissing: true,
      holdAuto: false,
      phaseIsSetup: true,
    }),
    true,
  );
});

test("back from elim returns to guess, and forward returns to elim without auto-advancing", () => {
  assert.equal(guideShowsBack("setup-intro"), false);
  assert.equal(previousGuideStep("setup-intro"), null);
  assert.equal(nextGuideStep("setup-intro"), "setup-random");
  assert.equal(previousGuideStep("setup-random"), "setup-intro");
  assert.equal(previousGuideStep("setup-lock"), "setup-random");
  assert.equal(nextGuideStep("done"), null);

  for (const step of GUIDE_STEPS) {
    if (step === "setup-intro") continue;
    const prev = previousGuideStep(step);
    assert.ok(prev, step);
    assert.equal(nextGuideStep(prev), step, step);
    assert.equal(guideShowsBack(step), true, step);
  }

  assert.equal(previousGuideStep("elim"), "guess");
  assert.equal(nextGuideStep("guess"), "elim");
  assert.equal(nextGuideStep("elim"), "history");

  assert.equal(
    shouldAutoAdvanceElim({
      step: "elim",
      alreadyCrossedOnArrival: true,
      crossedNow: true,
    }),
    false,
  );
  assert.equal(
    shouldAutoAdvanceElim({
      step: "elim",
      alreadyCrossedOnArrival: false,
      crossedNow: true,
    }),
    true,
  );
  assert.equal(
    shouldAutoAdvanceElim({
      step: "elim",
      alreadyCrossedOnArrival: false,
      crossedNow: false,
    }),
    false,
  );
  assert.equal(
    shouldAutoAdvanceElim({
      step: "guess",
      alreadyCrossedOnArrival: false,
      crossedNow: true,
    }),
    false,
  );

  assert.equal(
    guideShowsNext({
      step: "guess",
      hasElimTap: true,
      targetMissing: false,
      holdAuto: true,
      elimAlreadyCrossed: false,
    }),
    true,
  );
  assert.equal(
    guideShowsNext({
      step: "elim",
      hasElimTap: true,
      targetMissing: false,
      holdAuto: true,
      elimAlreadyCrossed: true,
    }),
    true,
  );
  assert.equal(
    guideShowsNext({
      step: "elim",
      hasElimTap: true,
      targetMissing: false,
      holdAuto: false,
      elimAlreadyCrossed: false,
    }),
    false,
  );
  assert.equal(
    guideShowsNext({
      step: "elim",
      hasElimTap: true,
      targetMissing: false,
      holdAuto: false,
      elimAlreadyCrossed: true,
    }),
    true,
  );
  assert.equal(
    guideShowsNext({
      step: "setup-intro",
      hasElimTap: false,
      targetMissing: false,
      holdAuto: false,
      elimAlreadyCrossed: false,
    }),
    true,
  );

  assert.equal(
    shouldAutoAdvanceSetupRandom({
      step: "setup-random",
      lockReady: true,
      holdAuto: true,
      seenUnready: false,
    }),
    false,
  );
  assert.equal(
    shouldAutoAdvanceSetupRandom({
      step: "setup-random",
      lockReady: true,
      holdAuto: true,
      seenUnready: true,
    }),
    true,
  );
  assert.equal(
    shouldAutoAdvanceSetupRandom({
      step: "setup-random",
      lockReady: true,
      holdAuto: false,
      seenUnready: false,
    }),
    true,
  );
  assert.equal(
    shouldBounceSetupLock({
      step: "setup-lock",
      phaseIsSetup: false,
      lockReady: false,
      holdAuto: true,
    }),
    false,
  );
  assert.equal(
    shouldBounceSetupLock({
      step: "setup-lock",
      phaseIsSetup: true,
      lockReady: false,
      holdAuto: false,
    }),
    true,
  );
  assert.equal(
    shouldBounceSetupLock({
      step: "setup-lock",
      phaseIsSetup: true,
      lockReady: false,
      holdAuto: true,
    }),
    false,
  );
});

test("note ids still match AX-style cells", () => {
  assert.equal(noteGuideId(0, 0, 5), "note-XA-5");
  assert.equal(cellName(0, 0), "AX");
  const advice = eliminationAdvice("row", 0, [5, 4, 8], 0, 1);
  assert.match(advice.body, /X: 5 · 4 · 8/);
});
