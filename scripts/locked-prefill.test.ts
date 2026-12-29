/**
 * Locked-digit guess prefill — pure applyLockedPrefill QA cases.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import {
  applyLockedPrefill,
  firstEmptySlot,
  lockedDigitsForLine,
} from "../shared/lockedPrefill.ts";
import type { LockedBoard } from "../shared/types.ts";
import { copy } from "../client/src/copy.ts";
import { hebrew } from "../client/src/i18n/he.ts";

const repoRoot = path.join(import.meta.dirname, "..");

function emptyLocked(): LockedBoard {
  return [
    [null, null, null],
    [null, null, null],
    [null, null, null],
  ];
}

describe("lockedDigitsForLine mapping", () => {
  test("row X → slots A,B,C; col A → slots X,Y,Z", () => {
    const locked = emptyLocked();
    locked[0][0] = 3; // XA
    locked[0][2] = 7; // XC
    locked[2][0] = 9; // ZA
    assert.deepEqual(lockedDigitsForLine(locked, { axis: "row", index: 0 }), [3, null, 7]);
    assert.deepEqual(lockedDigitsForLine(locked, { axis: "col", index: 0 }), [3, null, 9]);
  });
});

describe("applyLockedPrefill chooseLine", () => {
  test("(1) 3 locked at XA, choose X → slot1=3, first empty is slot2", () => {
    const locked = emptyLocked();
    locked[0][0] = 3;
    const r = applyLockedPrefill([null, null, null], new Set(), { axis: "row", index: 0 }, locked, "chooseLine");
    assert.deepEqual(r.values, [3, null, null]);
    assert.ok(r.prefilled.has(0));
    assert.equal(r.filledCount, 1);
    assert.equal(firstEmptySlot(r.values), 1);
  });

  test("(2) choose column A → slot1(X)=3", () => {
    const locked = emptyLocked();
    locked[0][0] = 3;
    const r = applyLockedPrefill([null, null, null], new Set(), { axis: "col", index: 0 }, locked, "chooseLine");
    assert.deepEqual(r.values, [3, null, null]);
    assert.ok(r.prefilled.has(0));
  });

  test("(3) XA=3 & XC=7 both fill; 3 locks → guess complete, no auto-submit responsibility", () => {
    const locked = emptyLocked();
    locked[0][0] = 3;
    locked[0][1] = 5;
    locked[0][2] = 7;
    const r = applyLockedPrefill([null, null, null], new Set(), { axis: "row", index: 0 }, locked, "chooseLine");
    assert.deepEqual(r.values, [3, 5, 7]);
    assert.equal(r.filledCount, 3);
    assert.equal(firstEmptySlot(r.values), null);
    assert.equal(r.prefilled.size, 3);
  });

  test("(4) column-B draft has 3 at Y; choose X with 3 at XA → 3 into A, duplicate cleared", () => {
    const locked = emptyLocked();
    locked[0][0] = 3;
    // Draft was for a previous line: 3 sitting in slot 1 (Y when guessing B).
    const r = applyLockedPrefill([null, 3, null], new Set(), { axis: "row", index: 0 }, locked, "chooseLine");
    assert.deepEqual(r.values, [3, null, null]);
    assert.ok(r.prefilled.has(0));
    assert.equal(r.prefilled.has(1), false);
  });

  test("invalid duplicate lock fills first only", () => {
    const locked = emptyLocked();
    locked[0][0] = 3;
    locked[0][2] = 3; // same digit twice on X
    const r = applyLockedPrefill([null, null, null], new Set(), { axis: "row", index: 0 }, locked, "chooseLine");
    assert.deepEqual(r.values, [3, null, null]);
    assert.equal(r.filledCount, 1);
  });

  test("blocked digit still fills from notes", () => {
    const locked = emptyLocked();
    locked[0][0] = 4;
    // Prefill ignores blocked set — caller still applies even if digit is crossed.
    const r = applyLockedPrefill([null, null, null], new Set(), { axis: "row", index: 0 }, locked, "chooseLine");
    assert.deepEqual(r.values, [4, null, null]);
  });

  test("null locked or null choice is a no-op", () => {
    const r = applyLockedPrefill([1, 2, null], new Set([0]), null, emptyLocked(), "chooseLine");
    assert.deepEqual(r.values, [1, 2, null]);
    assert.equal(r.filledCount, 0);
  });
});

describe("applyLockedPrefill sync (mid-guess lock changes)", () => {
  test("(6) unlock clears unedited prefilled slot; edited slot stays", () => {
    const locked = emptyLocked();
    locked[0][0] = 3;
    locked[0][1] = 5;
    let r = applyLockedPrefill([null, null, null], new Set(), { axis: "row", index: 0 }, locked, "chooseLine");
    // Player edits slot 1 (clears prefill marker, types 8).
    const edited = [...r.values] as (number | null)[];
    edited[1] = 8;
    const pref = new Set(r.prefilled);
    pref.delete(1);

    // Unlock XA (slot 0) and XB already overwritten by edit.
    const after = emptyLocked();
    r = applyLockedPrefill(edited, pref, { axis: "row", index: 0 }, after, "sync");
    assert.equal(r.values[0], null); // unedited prefilled cleared
    assert.equal(r.values[1], 8); // typed stays
    assert.equal(r.prefilled.has(0), false);
    assert.equal(r.prefilled.has(1), false);
  });

  test("new lock fills empty slot only; never overwrites typed digit", () => {
    const locked = emptyLocked();
    const draft = [2, null, null] as (number | null)[]; // typed 2 in A
    locked[0][0] = 9; // would want A
    locked[0][1] = 4; // empty B
    const r = applyLockedPrefill(draft, new Set(), { axis: "row", index: 0 }, locked, "sync");
    assert.equal(r.values[0], 2); // typed kept
    assert.equal(r.values[1], 4); // empty filled
    assert.ok(r.prefilled.has(1));
    assert.equal(r.prefilled.has(0), false);
  });

  test("change of locked digit updates still-prefilled slot", () => {
    const locked = emptyLocked();
    locked[0][0] = 3;
    let r = applyLockedPrefill([null, null, null], new Set(), { axis: "row", index: 0 }, locked, "chooseLine");
    locked[0][0] = 6;
    r = applyLockedPrefill(r.values, r.prefilled, { axis: "row", index: 0 }, locked, "sync");
    assert.equal(r.values[0], 6);
    assert.ok(r.prefilled.has(0));
  });
});

describe("wiring + copy", () => {
  test("GuessPanel accepts locked; Game/Daily/Weekend pass it; tour uses null", () => {
    const panel = readFileSync(path.join(repoRoot, "client/src/components/GuessPanel.tsx"), "utf8");
    const game = readFileSync(path.join(repoRoot, "client/src/screens/Game.tsx"), "utf8");
    const daily = readFileSync(path.join(repoRoot, "client/src/daily/DailyPlayScreen.tsx"), "utf8");
    const weekend = readFileSync(path.join(repoRoot, "client/src/weekend/WeekendPlayScreen.tsx"), "utf8");
    assert.match(panel, /locked\?: LockedBoard/);
    assert.match(panel, /applyLockedPrefill/);
    assert.match(panel, /guess-slot.*prefilled|prefilled.*guess-slot/);
    assert.match(game, /locked=\{tour \? null : lockedBoard\}/);
    assert.match(daily, /locked=\{lockedBoard\}/);
    assert.match(weekend, /locked=\{lockedBoard\}/);
    assert.match(daily, /onLockedChange=\{setLockedBoard\}/);
    assert.match(weekend, /onLockedChange=\{setLockedBoard\}/);
  });

  test("HE/EN a11y + empty-state copy keys", () => {
    assert.equal(copy.guessSlotPrefilled, "{digit}, filled from notes");
    assert.equal(hebrew.guessSlotPrefilled, "{digit}, מולא מההערות");
    assert.equal(copy.guessPrefillLiveOne, "1 digit filled from notes");
    assert.equal(hebrew.guessPrefillLiveOne, "ספרה אחת מולאה מההערות");
    assert.equal(copy.guessPrefillLiveMany, "{n} digits filled from notes");
    assert.equal(hebrew.guessPrefillLiveMany, "מולאו {n} ספרות מההערות");
  });

  test("android-emulator-smoke selectors unchanged by prefill", () => {
    const smoke = readFileSync(path.join(repoRoot, "scripts/android-emulator-smoke.mjs"), "utf8");
    assert.match(smoke, /social-handle-input/);
    assert.match(smoke, /confirm-yes/);
    assert.doesNotMatch(smoke, /guessSlotPrefilled|applyLockedPrefill|guess-slot\.prefilled/);
  });
});
