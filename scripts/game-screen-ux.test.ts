import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { hebrew } from "../client/src/i18n/he.ts";
import { formatGuessResult } from "../client/src/guessResult.ts";
import {
  applySolvedLine,
  emptyNotes,
  parseNotes,
  resetNotes,
  toggleDigit,
  type NotesState,
  type SolvedLine,
} from "../client/src/notesBoard.ts";

function cellCrossed(notes: NotesState, r: number, c: number): number[] {
  return notes.crossed[r][c].flatMap((marked, index) => (marked ? [index + 1] : []));
}

function crossUntilLock(notes: NotesState, r: number, c: number, keep: number): NotesState {
  let next = notes;
  for (let digit = 1; digit <= 9; digit += 1) {
    if (digit === keep) continue;
    if (next.crossed[r][c][digit - 1]) continue;
    const result = toggleDigit(next, r, c, digit - 1);
    next = result.notes;
  }
  return next;
}

const row: SolvedLine = { id: "row-x", axis: "row", index: 0, values: [1, 2, 3] };

test("sole survivor locks immediately and cascades auto crosses", () => {
  let notes = emptyNotes();
  for (let digit = 1; digit <= 7; digit += 1) {
    const result = toggleDigit(notes, 0, 0, digit - 1);
    notes = result.notes;
    assert.equal(result.event?.type, "cross");
    assert.equal(notes.locked[0][0], null);
  }
  const locked = toggleDigit(notes, 0, 0, 7);
  assert.equal(locked.event?.type, "lock");
  assert.equal(locked.notes.locked[0][0], 9);
  assert.equal(locked.notes.auto[0][1][8], true);
  assert.equal(locked.notes.crossed[0][1][8], true);

  let board = emptyNotes();
  for (let digit = 1; digit <= 9; digit += 1) {
    if (digit === 5 || digit === 9) continue;
    board = toggleDigit(board, 0, 1, digit - 1).notes;
  }
  assert.equal(board.locked[0][1], null);
  board = crossUntilLock(board, 0, 0, 9);
  assert.equal(board.locked[0][0], 9);
  assert.equal(board.locked[0][1], 5);
  assert.equal(board.auto[0][2][4], true);
  assert.equal(board.crossed[0][2][8], true);
  assert.equal(board.auto[0][2][8], true);
});

test("a 3-gold line locks once, including after reload and reset", () => {
  const first = applySolvedLine(emptyNotes(), row);
  const second = applySolvedLine(first, row);
  assert.equal(second, first);
  assert.deepEqual(first.locked[0], [1, 2, 3]);
  assert.equal(first.appliedSolvedIds.includes("row-x"), true);

  const unlocked = toggleDigit(first, 0, 0, 1).notes;
  assert.equal(unlocked.locked[0][0], null);
  assert.equal(applySolvedLine(unlocked, row), unlocked);

  const restored = toggleDigit(first, 1, 0, 0);
  assert.equal(restored.notes.locked[1][0], null);
  assert.equal(restored.notes.crossed[1][0][0], false);
  const kept = parseNotes(JSON.parse(JSON.stringify(restored.notes)));
  assert.equal(kept.crossed[1][0][0], false);
  assert.deepEqual(kept.locked[0], [1, 2, 3]);

  const reloaded = parseNotes(JSON.parse(JSON.stringify(first)));
  assert.deepEqual(reloaded.locked[0], [1, 2, 3]);
  assert.deepEqual(reloaded.appliedSolvedIds, ["row-x"]);
  assert.equal(applySolvedLine(reloaded, row), reloaded);

  const reset = resetNotes([row]);
  assert.deepEqual(reset.locked[0], [1, 2, 3]);
  assert.deepEqual(reset.appliedSolvedIds, ["row-x"]);
  const manual = toggleDigit(reset, 1, 0, 6).notes;
  assert.equal(manual.crossed[1][0][6], true);
  const cleared = resetNotes([row]);
  assert.equal(cleared.crossed[1][0][6], false);
  assert.deepEqual(cleared.locked[0], [1, 2, 3]);
});

test("unlock restores only the auto crosses from that lock", () => {
  let notes = emptyNotes();
  notes = toggleDigit(notes, 0, 1, 2).notes;
  assert.equal(notes.crossed[0][1][2], true);
  assert.equal(notes.auto[0][1][2], false);
  notes = crossUntilLock(notes, 2, 2, 4);
  assert.equal(notes.locked[2][2], 4);
  notes = crossUntilLock(notes, 0, 0, 9);
  assert.equal(notes.locked[0][0], 9);
  assert.equal(notes.auto[0][1][8], true);
  assert.equal(notes.crossed[2][2][8], true);
  assert.equal(notes.auto[2][2][8], false);

  const noop = toggleDigit(notes, 0, 0, 8);
  assert.equal(noop.notes, notes);
  assert.equal(noop.event, null);

  const unlocked = toggleDigit(notes, 0, 0, 0);
  assert.equal(unlocked.event?.type, "unlock");
  assert.equal(unlocked.notes.locked[0][0], null);
  assert.equal(unlocked.notes.crossed[0][1][8], false);
  assert.equal(unlocked.notes.crossed[0][1][2], true);
  assert.equal(unlocked.notes.locked[2][2], 4);
  assert.equal(unlocked.notes.crossed[2][2][8], true);
  assert.equal(unlocked.notes.crossed[0][1][3], true);
});

test("result lines show Miss once and skip zero counts", () => {
  assert.equal(formatGuessResult(0, 0, "en"), "Miss");
  assert.equal(formatGuessResult(0, 0, "he"), "החטאה");
  assert.equal(formatGuessResult(1, 0, "en"), "1 gold");
  assert.equal(formatGuessResult(1, 0, "he"), "1 זהב");
  assert.equal(formatGuessResult(0, 2, "en"), "2 silver");
  assert.equal(formatGuessResult(0, 2, "he"), "2 כסף");
  assert.equal(formatGuessResult(2, 1, "en"), "2 gold · 1 silver");
  assert.equal(formatGuessResult(2, 1, "he"), "2 זהב · 1 כסף");
  for (const line of ["1 gold", "2 silver", "2 gold · 1 silver", "1 זהב", "2 כסף", "2 זהב · 1 כסף"]) {
    assert.equal(line.includes("0 gold"), false);
    assert.equal(line.includes("0 silver"), false);
    assert.equal(line.includes("0 זהב"), false);
    assert.equal(line.includes("0 כסף"), false);
  }
});

test("Hebrew player copy has no slash or bracket gender forms", () => {
  const slash = /[א-ת]\/[א-ת]/;
  const paren = /\(ה\)|\(ית\)/;
  for (const [key, value] of Object.entries(hebrew)) {
    assert.equal(slash.test(value), false, key);
    assert.equal(paren.test(value), false, key);
  }
});

test("the room code field uses the placeholder key", () => {
  assert.equal(hebrew.roomCodePlaceholder, "הזינו קוד בן 4 ספרות");
  const lobby = readFileSync(path.join(import.meta.dirname, "../client/src/screens/Lobby.tsx"), "utf8");
  assert.match(lobby, /placeholder=\{t\("roomCodePlaceholder"\)\}/);
  assert.match(lobby, /aria-label=\{t\("roomCode"\)\}/);
  assert.match(lobby, /dir=\{roomCode \? "ltr" : "auto"\}/);
  assert.doesNotMatch(lobby, /id="code-hint"/);
  assert.doesNotMatch(lobby, /htmlFor="code"/);
  assert.doesNotMatch(lobby, /placeholder="1234"/);
});

test("guess result cells stay the stored notes shape", () => {
  const notes = crossUntilLock(emptyNotes(), 0, 0, 9);
  const raw = JSON.parse(JSON.stringify(notes)) as NotesState;
  assert.equal(Array.isArray(raw.crossed), true);
  assert.equal(raw.crossed.length, 3);
  assert.equal(raw.crossed[0][0].length, 9);
  assert.equal(cellCrossed(notes, 0, 0).includes(9), false);
});
