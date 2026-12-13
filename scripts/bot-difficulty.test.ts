import assert from "node:assert/strict";
import { test } from "node:test";
import { chooseBotAction } from "../server/bot.ts";
import type { Grid, HistoryEntry } from "../shared/types.ts";

const grid: Grid = [
  [1, 2, 3],
  [4, 5, 6],
  [7, 8, 9],
];

function perfectRows(selfId: string): HistoryEntry[] {
  return [0, 1, 2].map((index) => ({
    kind: "guess" as const,
    id: `g${index}`,
    playerId: selfId,
    playerName: "Bot",
    axis: "row" as const,
    index,
    label: "X",
    values: grid[index],
    gold: 3,
    silver: 0,
  }));
}

test("hard solves when one or two codes remain (former medium)", () => {
  const action = chooseBotAction("hard", "bot", perfectRows("bot"));
  assert.equal(action.kind, "solve");
  if (action.kind === "solve") assert.deepEqual(action.grid, grid);
});

test("medium solves only when the lock is unique (former easy)", () => {
  const action = chooseBotAction("medium", "bot", perfectRows("bot"));
  assert.equal(action.kind, "solve");
});

test("easy with no history still guesses instead of solving", () => {
  const action = chooseBotAction("easy", "bot", []);
  assert.equal(action.kind, "guess");
});
