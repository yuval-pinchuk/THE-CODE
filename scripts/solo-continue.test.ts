import assert from "node:assert/strict";
import { test } from "node:test";
import { canContinueAfterSolve, isSoloWinOverBots } from "../client/src/celebrationContinue.ts";

const player = (id: string, extra: Partial<{ hasSolved: boolean; wantsRestart: boolean; isBot: boolean }> = {}) => ({
  id,
  hasSolved: false,
  wantsRestart: false,
  isBot: false,
  ...extra,
});

test("solo vs computer: Continue is hidden once the player wins", () => {
  const players = [player("me", { hasSolved: true }), player("bot", { isBot: true })];
  assert.equal(canContinueAfterSolve(players, "me"), false);
  assert.equal(isSoloWinOverBots(players, "me"), true);
});

test("solo vs computer: Continue stays when the computer wins first", () => {
  const players = [player("me"), player("bot", { isBot: true, hasSolved: true })];
  assert.equal(canContinueAfterSolve(players, "me"), true);
  assert.equal(isSoloWinOverBots(players, "me"), false);
});

test("two people: Continue stays for the winner while the other still plays", () => {
  const players = [player("a", { hasSolved: true }), player("b")];
  assert.equal(canContinueAfterSolve(players, "a"), true);
  assert.equal(canContinueAfterSolve(players, "b"), true);
  assert.equal(isSoloWinOverBots(players, "a"), false);
});

test("people plus a bot: Continue stays while another person still plays", () => {
  const players = [player("a", { hasSolved: true }), player("b"), player("bot", { isBot: true })];
  assert.equal(canContinueAfterSolve(players, "a"), true);
});

test("people plus a bot: all people solved, only the bot left, behaves as before", () => {
  const players = [player("a", { hasSolved: true }), player("b", { hasSolved: true }), player("bot", { isBot: true })];
  assert.equal(isSoloWinOverBots(players, "a"), false);
  assert.equal(canContinueAfterSolve(players, "a"), true);
});

test("everyone solved or voted restart: Continue hidden as before", () => {
  const players = [player("a", { hasSolved: true }), player("b", { wantsRestart: true })];
  assert.equal(canContinueAfterSolve(players, "a"), false);
  assert.equal(isSoloWinOverBots(players, "a"), false);
});
