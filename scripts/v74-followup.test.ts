/**
 * v74 follow-up: guess counter, solve autofill persistence, upgrade-seen-on-display, LockSnap on daily/weekend.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { after, beforeEach, describe, test } from "node:test";
import { Window } from "happy-dom";
import { countMyGuesses } from "../client/src/myGuessCount.ts";
import {
  applySolutionGrid,
  emptyNotes,
  persistSolutionAutofill,
  type NotesState,
} from "../client/src/notesBoard.ts";
import {
  hasSeenFxUpgrade,
  markFxUpgradeSeen,
  pendingFxUpgrades,
} from "../client/src/fxUpgradeSeen.ts";
import type { Grid, HistoryEntry } from "../shared/types.ts";

const repoRoot = path.join(import.meta.dirname, "..");

function withDomStorage() {
  const win = new Window();
  const prev = globalThis.window;
  const prevDoc = globalThis.document;
  const prevLS = globalThis.localStorage;
  // @ts-expect-error happy-dom window
  globalThis.window = win;
  globalThis.document = win.document;
  globalThis.localStorage = win.localStorage;
  return () => {
    // @ts-expect-error restore
    globalThis.window = prev;
    globalThis.document = prevDoc;
    globalThis.localStorage = prevLS;
    win.happyDOM.close();
  };
}

describe("v74 guess counter (option C)", () => {
  test("counts only my line guesses and solve attempts", () => {
    const history: HistoryEntry[] = [
      {
        kind: "guess",
        id: "1",
        playerId: "me",
        playerName: "Me",
        axis: "row",
        index: 0,
        label: "X",
        values: [1, 2, 3],
        gold: 1,
        silver: 0,
      },
      {
        kind: "guess",
        id: "2",
        playerId: "other",
        playerName: "Other",
        axis: "row",
        index: 1,
        label: "Y",
        values: [4, 5, 6],
        gold: 0,
        silver: 1,
      },
      {
        kind: "solve",
        id: "3",
        playerId: "me",
        playerName: "Me",
        correct: false,
        grid: [
          [1, 2, 3],
          [4, 5, 6],
          [7, 8, 9],
        ],
      },
      {
        kind: "solve",
        id: "4",
        playerId: "me",
        playerName: "Me",
        correct: true,
      },
    ];
    assert.equal(countMyGuesses(history, "me"), 3);
    assert.equal(countMyGuesses(history, "other"), 1);
    assert.equal(countMyGuesses([], "me"), 0);
  });

  test("Game history header wires the chip for n>=1", () => {
    const src = readFileSync(path.join(repoRoot, "client/src/screens/Game.tsx"), "utf8");
    assert.match(src, /countMyGuesses/);
    assert.match(src, /my-guesses-chip/);
    assert.match(src, /myGuessesCount/);
    assert.match(src, /myGuessCount >= 1/);
  });

  test("Hebrew chip copy keeps one space after the colon", () => {
    const he = readFileSync(path.join(repoRoot, "client/src/i18n/he.ts"), "utf8");
    const css = readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8");
    // Regular space or NBSP — both read as "הניחושים שלי: 5".
    assert.match(he, /myGuessesCount:\s*"הניחושים שלי:(?: |\u00A0|\\u00A0)\{n}"/);
    assert.match(css, /\.my-guesses-chip\s*\{[^}]*white-space:\s*nowrap/s);
  });
});

describe("v74 solve autofill persistence", () => {
  test("applySolutionGrid fills empties, keeps correct, replaces wrong", () => {
    let notes: NotesState = emptyNotes();
    notes = {
      ...notes,
      locked: [
        [1, null, null],
        [null, 5, null],
        [null, null, 9],
      ],
    };
    // Wrong digit in B-X (was 8, should be 2)
    notes.locked[1][0] = 8;
    const grid = [
      [1, 2, 3],
      [4, 5, 6],
      [7, 8, 9],
    ] as Grid;
    const next = applySolutionGrid(notes, grid);
    assert.deepEqual(next.locked, [
      [1, 2, 3],
      [4, 5, 6],
      [7, 8, 9],
    ]);
  });

  test("persistSolutionAutofill writes notes.locked (Test 5 inverted)", () => {
    const cleanup = withDomStorage();
    try {
      const key = "ofiny_notes_test_autofill";
      const grid = [
        [1, 2, 3],
        [4, 5, 6],
        [7, 8, 9],
      ] as Grid;
      const notes = persistSolutionAutofill(key, grid);
      assert.deepEqual(notes.locked, grid);
      const raw = localStorage.getItem(key);
      assert.ok(raw);
      const parsed = JSON.parse(raw!) as NotesState;
      assert.deepEqual(parsed.locked, grid);
    } finally {
      cleanup();
    }
  });

  test("Game applies autofill + updateLockedBoard for solver", () => {
    const src = readFileSync(path.join(repoRoot, "client/src/screens/Game.tsx"), "utf8");
    assert.match(src, /persistSolutionAutofill/);
    assert.match(src, /updateLockedBoard\(\{ locked \}\)/);
    assert.match(src, /pendingSolveGridRef/);
    assert.match(src, /autofillNonce/);
  });

  test("SolveCelebration holds ~300ms without Lock Snap for solver", () => {
    const src = readFileSync(path.join(repoRoot, "client/src/components/SolveCelebration.tsx"), "utf8");
    assert.match(src, /AUTOFILL_DIALOG_HOLD_MS/);
    assert.match(src, /holdMs/);
  });
});

describe("v74 QA follow-ups", () => {
  let cleanup: (() => void) | undefined;
  beforeEach(() => {
    cleanup?.();
    cleanup = withDomStorage();
  });
  after(() => cleanup?.());

  test("upgrade notice marks seen on first display helpers", () => {
    localStorage.clear();
    assert.deepEqual(pendingFxUpgrades(["fx_gold_confetti", "fx_lightning"]), [
      "fx_gold_confetti",
      "fx_lightning",
    ]);
    markFxUpgradeSeen("fx_gold_confetti");
    assert.equal(hasSeenFxUpgrade("fx_gold_confetti"), true);
    assert.deepEqual(pendingFxUpgrades(["fx_gold_confetti", "fx_lightning"]), ["fx_lightning"]);
  });

  test("AvatarShop marks upgrade seen when effects tab shows the banner", () => {
    const src = readFileSync(path.join(repoRoot, "client/src/screens/AvatarShop.tsx"), "utf8");
    assert.match(src, /Mark as seen on first display/);
    assert.match(src, /tab !== "effects"/);
    assert.match(src, /markFxUpgradeSeen\(id\)/);
  });

  test("Daily and Weekend result screens mount LockSnapFx for fx_lock_open", () => {
    const daily = readFileSync(path.join(repoRoot, "client/src/daily/DailyResultScreen.tsx"), "utf8");
    const weekend = readFileSync(
      path.join(repoRoot, "client/src/weekend/WeekendResultScreen.tsx"),
      "utf8",
    );
    assert.match(daily, /LockSnapFx/);
    assert.match(daily, /fx_lock_open/);
    assert.match(weekend, /LockSnapFx/);
    assert.match(weekend, /fx_lock_open/);
  });
});
