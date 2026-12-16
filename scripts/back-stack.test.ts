import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  BackPriority,
  consumeBack,
  pushBackHandler,
  resetBackStack,
  runNativeBack,
} from "../client/src/backStack.ts";

beforeEach(() => {
  resetBackStack();
});

test("consumeBack does nothing when no overlay is open", () => {
  assert.equal(consumeBack(), false);
});

test("the highest priority handler runs and lower ones stay closed", () => {
  const ran: string[] = [];
  pushBackHandler(() => ran.push("solve"), BackPriority.solve);
  pushBackHandler(() => ran.push("celebration"), BackPriority.celebration);
  pushBackHandler(() => ran.push("guess"), BackPriority.guessResult);

  assert.equal(consumeBack(), true);
  assert.deepEqual(ran, ["celebration"]);
});

test("a later handler wins when priorities match", () => {
  const ran: string[] = [];
  pushBackHandler(() => ran.push("first"), BackPriority.solve);
  pushBackHandler(() => ran.push("second"), BackPriority.solve);

  consumeBack();
  assert.deepEqual(ran, ["second"]);
});

test("unregistering the top handler reveals the one below", () => {
  const ran: string[] = [];
  const closePeek = pushBackHandler(() => ran.push("peek"), BackPriority.assignmentPeek);
  pushBackHandler(() => ran.push("circle"), BackPriority.assignment);

  assert.equal(consumeBack(), true);
  closePeek();
  assert.equal(consumeBack(), true);
  assert.deepEqual(ran, ["peek", "circle"]);
});

test("a handler can remove itself so the next press reaches the screen", () => {
  const ran: string[] = [];
  let remove = () => {};
  remove = pushBackHandler(() => {
    ran.push("sheet");
    remove();
  }, BackPriority.solve);

  const exits: string[] = [];
  runNativeBack(() => {
    ran.push("screen");
    return false;
  }, () => exits.push("exit"));

  assert.deepEqual(ran, ["sheet"]);
  assert.equal(exits.length, 0);

  runNativeBack(() => {
    ran.push("screen");
    return false;
  }, () => exits.push("exit"));

  assert.deepEqual(ran, ["sheet", "screen"]);
  assert.deepEqual(exits, ["exit"]);
});

test("an open overlay blocks the screen handler and does not exit the app", () => {
  let screenRan = false;
  let exited = false;
  pushBackHandler(() => {}, BackPriority.guessResult);

  runNativeBack(() => {
    screenRan = true;
    return false;
  }, () => {
    exited = true;
  });

  assert.equal(screenRan, false);
  assert.equal(exited, false);
});

test("solve, guess result, coin marks, assignment and confirm close one at a time", () => {
  const ran: string[] = [];
  const open = (name: string, priority: number) => {
    const close = pushBackHandler(() => {
      ran.push(name);
      close();
    }, priority);
  };
  open("solve", BackPriority.solve);
  open("coins", BackPriority.coinMarks);
  open("guess", BackPriority.guessResult);
  open("circle", BackPriority.assignment);
  open("confirm", BackPriority.confirm);

  while (consumeBack()) {
    /* each press closes only the top overlay */
  }
  assert.deepEqual(ran, ["confirm", "circle", "guess", "coins", "solve"]);
});

test("the screen handler keeps the app open unless it returns false", () => {
  const exits: boolean[] = [];
  runNativeBack(() => true, () => exits.push(true));
  runNativeBack(() => undefined, () => exits.push(true));
  runNativeBack(() => false, () => exits.push(true));
  assert.deepEqual(exits, [true]);
});

test("a closed screen panel no longer swallows Back", () => {
  const ran: string[] = [];
  const closePanel = pushBackHandler(() => ran.push("panel"), BackPriority.screen);
  closePanel();

  runNativeBack(() => {
    ran.push("home");
    return false;
  }, () => ran.push("exit"));

  assert.deepEqual(ran, ["home", "exit"]);
});
