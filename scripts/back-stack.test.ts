import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, test } from "node:test";
import {
  BackPriority,
  consumeBack,
  pushBackHandler,
  resetBackStack,
  runNativeBack,
} from "../client/src/backStack.ts";

const repoRoot = path.join(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(path.join(repoRoot, rel), "utf8");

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

test("nested social sheets close inner-first (Report → Dm → Friends)", () => {
  const ran: string[] = [];
  const open = (name: string, priority: number) => {
    const close = pushBackHandler(() => {
      ran.push(name);
      close();
    }, priority);
  };
  open("friends", BackPriority.friends);
  open("dm", BackPriority.social);
  open("report", BackPriority.socialNested);

  while (consumeBack()) {
    /* each press closes only the top overlay */
  }
  assert.deepEqual(ran, ["report", "dm", "friends"]);
});

test("Profile over Friends closes Profile before Friends", () => {
  const ran: string[] = [];
  const open = (name: string, priority: number) => {
    const close = pushBackHandler(() => {
      ran.push(name);
      close();
    }, priority);
  };
  open("friends", BackPriority.friends);
  open("profile", BackPriority.social);

  assert.equal(consumeBack(), true);
  assert.deepEqual(ran, ["profile"]);
  assert.equal(consumeBack(), true);
  assert.deepEqual(ran, ["profile", "friends"]);
});

test("confirm dialog closes above social sheets without leaving the room", () => {
  const ran: string[] = [];
  pushBackHandler(() => ran.push("friends"), BackPriority.friends);
  pushBackHandler(() => ran.push("confirm"), BackPriority.confirm);

  runNativeBack(() => {
    ran.push("leave-room");
    return true;
  }, () => ran.push("exit"));

  assert.deepEqual(ran, ["confirm"]);
});

test("settlement popup sits above confirm and blocks Home exit", () => {
  const ran: string[] = [];
  pushBackHandler(() => ran.push("settlement"), BackPriority.settlement);

  runNativeBack(() => {
    ran.push("home");
    return false;
  }, () => ran.push("exit"));

  assert.deepEqual(ran, ["settlement"]);
});

test("with no overlay, Home screen exits cleanly", () => {
  const exits: string[] = [];
  runNativeBack(() => false, () => exits.push("exit"));
  assert.deepEqual(exits, ["exit"]);
});

test("with no overlay, an active-room screen handler can open leave confirm instead of exiting", () => {
  const ran: string[] = [];
  runNativeBack(() => {
    ran.push("leave-confirm");
    return true;
  }, () => ran.push("exit"));
  assert.deepEqual(ran, ["leave-confirm"]);
});

test("social Back priorities match paint nesting", () => {
  assert.ok(BackPriority.friends < BackPriority.social);
  assert.ok(BackPriority.social < BackPriority.socialNested);
  assert.ok(BackPriority.socialNested < BackPriority.confirm);
  assert.ok(BackPriority.confirm < BackPriority.settlement);
});

test("Phase 4 social surfaces and settlement register on the Back stack", () => {
  assert.match(read("client/src/social/FriendsSheet.tsx"), /BackPriority\.friends/);
  assert.match(read("client/src/social/DmSheet.tsx"), /BackPriority\.social/);
  assert.match(read("client/src/social/ProfileSheet.tsx"), /BackPriority\.social/);
  assert.match(read("client/src/social/HandleModal.tsx"), /BackPriority\.social/);
  assert.match(read("client/src/social/LobbyInvitePicker.tsx"), /BackPriority\.social/);
  assert.match(read("client/src/social/ReportModal.tsx"), /BackPriority\.socialNested/);
  assert.match(read("client/src/components/SettlementPopup.tsx"), /BackPriority\.settlement/);
  assert.match(read("client/src/components/ConfirmDialog.tsx"), /BackPriority\.confirm/);
});

test("active room Back uses in-app askConfirm, never window.confirm", () => {
  const app = read("client/src/App.tsx");
  const back = read("client/src/useBackButton.ts");
  assert.match(app, /askConfirm\(t\("leaveAsk"\)/);
  assert.match(app, /askConfirm\(t\("leaveAppAsk"\)/);
  assert.doesNotMatch(app, /window\.confirm\s*\(/);
  assert.doesNotMatch(back, /window\.confirm\s*\(/);
  assert.doesNotMatch(back, /window\.alert\s*\(/);
});
