import assert from "node:assert/strict";
import { after, beforeEach, describe, test } from "node:test";
import type { Grid, PublicRoomState } from "../shared/types.ts";
import {
  clearRoomsForTests,
  getRoom,
  guessLine,
  handleDisconnect,
  joinRoom,
  leaveRoom,
  requestRestart,
  setCode,
  setResultsWaitForTests,
  solve,
  startGame,
  startVsComputer,
  toPublicState,
} from "../server/rooms.ts";

const grids: Grid[] = [
  [
    [1, 2, 3],
    [4, 5, 6],
    [7, 8, 9],
  ],
  [
    [9, 8, 7],
    [6, 5, 4],
    [3, 2, 1],
  ],
  [
    [2, 3, 4],
    [5, 6, 7],
    [8, 9, 1],
  ],
  [
    [1, 2, 4],
    [3, 5, 6],
    [7, 8, 9],
  ],
];

function view(code: string, playerId: string): PublicRoomState {
  const room = getRoom(code);
  assert.ok(room);
  return toPublicState(room, playerId);
}

function views(code: string): PublicRoomState[] {
  const room = getRoom(code);
  assert.ok(room);
  return room.players.map((player) => toPublicState(room, player.id));
}

function gridKey(grid: Grid): string {
  return JSON.stringify(grid);
}

/** Active secrets must not appear except as the viewer's own yourGrid or a revealed solved target. */
function assertCodes(state: PublicRoomState, secrets: Grid[]) {
  const raw = JSON.stringify(state);
  const own = state.yourGrid ? gridKey(state.yourGrid) : null;
  for (const secret of secrets) {
    const needle = gridKey(secret);
    if (needle === own) continue;
    const revealed = state.results?.entries.some(
      (entry) => entry.targetGrid != null && gridKey(entry.targetGrid) === needle,
    );
    if (revealed) continue;
    assert.equal(raw.includes(needle), false, `active code leaked: ${needle}`);
  }
}

function secretsOf(code: string): Grid[] {
  const room = getRoom(code);
  assert.ok(room);
  const gridsInPlay: Grid[] = [];
  for (const player of room.players) {
    if (player.secretGrid) gridsInPlay.push(player.secretGrid);
  }
  for (const orphan of room.orphans.values()) gridsInPlay.push(orphan.secretGrid);
  for (const grid of room.revealedTargets.values()) gridsInPlay.push(grid);
  return gridsInPlay;
}

function seat(code: string, name: string) {
  const room = getRoom(code);
  assert.ok(room);
  const player = room.players.find((item) => item.name === name);
  assert.ok(player, name);
  return player;
}

function openRoom(code: string, names: string[]) {
  const joined = names.map((name, index) => {
    const result = joinRoom(code, name, `sock-${code}-${index}`);
    assert.equal(result.ok, true, result.ok ? "" : result.error);
    if (!result.ok) throw new Error(result.error);
    return result;
  });
  const started = startGame(code, joined[0].playerId);
  assert.equal(started.ok, true, started.ok ? "" : started.error);
  names.forEach((name, index) => {
    const player = seat(code, name);
    const locked = setCode(code, player.id, grids[index]);
    assert.equal(locked.ok, true, locked.ok ? "" : locked.error);
  });
  return joined;
}

function passTo(code: string, playerId: string) {
  for (let step = 0; step < 16; step += 1) {
    const room = getRoom(code);
    assert.ok(room);
    if (room.turnPlayerId === playerId) return;
    const turn = room.turnPlayerId;
    assert.ok(turn, "no turn to pass");
    const guessed = guessLine(code, turn, "col", 1, [9, 8, 7]);
    assert.equal(guessed.ok, true, guessed.ok ? "" : guessed.error);
  }
  assert.fail(`turn never reached ${playerId}`);
}

function targetGrid(code: string, playerId: string): Grid {
  const room = getRoom(code);
  assert.ok(room);
  const targetId = room.assignments.get(playerId);
  assert.ok(targetId);
  const live = room.players.find((player) => player.id === targetId);
  const grid = live?.secretGrid ?? room.orphans.get(targetId)?.secretGrid;
  assert.ok(grid);
  return grid;
}

function wrongGrid(target: Grid): Grid {
  const flipped: Grid = [
    [target[0][2], target[0][1], target[0][0]],
    [target[1][2], target[1][1], target[1][0]],
    [target[2][2], target[2][1], target[2][0]],
  ];
  if (gridKey(flipped) === gridKey(target)) {
    return [
      [2, 1, 3],
      [5, 4, 6],
      [8, 7, 9],
    ];
  }
  return flipped;
}

function solveCurrent(code: string) {
  const room = getRoom(code);
  assert.ok(room);
  const id = room.turnPlayerId;
  assert.ok(id);
  const solved = solve(code, id, targetGrid(code, id));
  assert.equal(solved.ok, true, solved.ok ? "" : solved.error);
}

function playOut(code: string) {
  for (let step = 0; step < 16; step += 1) {
    const room = getRoom(code);
    assert.ok(room);
    if (room.players.every((player) => player.finished || player.hasSolved || player.wantsRestart || player.resultsForfeited)) return;
    if (!room.turnPlayerId) return;
    solveCurrent(code);
  }
  assert.fail("round did not finish");
}

function logEvents(run: () => void): { event?: string; roomCode?: string; playerCount?: number; roundId?: string }[] {
  const lines: string[] = [];
  const original = console.log;
  console.log = (...args: unknown[]) => {
    lines.push(args.map((arg) => String(arg)).join(" "));
  };
  try {
    run();
  } finally {
    console.log = original;
  }
  return lines.flatMap((line) => {
    try {
      return [JSON.parse(line) as { event?: string }];
    } catch {
      return [];
    }
  });
}

describe("end-of-round results", { concurrency: false }, () => {
  beforeEach(() => {
    clearRoomsForTests();
  });

  after(() => {
    clearRoomsForTests();
  });

  test("room:state hides every active code, including after a solve, until the round is over", () => {
    const joined = openRoom("6602", ["Ada", "Bea"]);
    const ada = seat("6602", "Ada");
    const bea = seat("6602", "Bea");
    for (const state of views("6602")) {
      assert.equal(state.results ?? null, null);
      assert.equal(state.phase, "playing");
      assertCodes(state, secretsOf("6602"));
    }

    solveCurrent("6602");
    for (const state of views("6602")) {
      assert.equal(state.results ?? null, null);
      assertCodes(state, [grids[0], grids[1]]);
    }

    const solverId = joined[1].playerId;
    const holder = view("6602", ada.id);
    const other = view("6602", bea.id);
    assert.ok(holder.yourGrid);
    assert.ok(other.yourGrid);
    assert.notEqual(gridKey(holder.yourGrid), gridKey(other.yourGrid));
    assert.equal(JSON.stringify(view("6602", solverId)).includes("finished"), false);
  });

  test("two players get solve order, guess counts, wrong solves, and only solved codes", () => {
    openRoom("6603", ["Ada", "Bea"]);
    const ada = seat("6603", "Ada");
    const bea = seat("6603", "Bea");
    const room = getRoom("6603");
    assert.ok(room);
    const firstId = room.turnPlayerId;
    assert.ok(firstId);
    const winner = firstId === ada.id ? ada : bea;
    const other = winner.id === ada.id ? bea : ada;

    for (let guess = 0; guess < 3; guess += 1) {
      passTo("6603", winner.id);
      const guessed = guessLine("6603", winner.id, "row", guess as 0 | 1 | 2, [1, 2, 4]);
      assert.equal(guessed.ok, true, guessed.ok ? "" : guessed.error);
    }
    passTo("6603", winner.id);
    const missed = solve("6603", winner.id, wrongGrid(targetGrid("6603", winner.id)));
    assert.equal(missed.ok, true, missed.ok ? "" : missed.error);
    passTo("6603", winner.id);
    const logs = logEvents(() => {
      const correct = solve("6603", winner.id, targetGrid("6603", winner.id));
      assert.equal(correct.ok, true, correct.ok ? "" : correct.error);
      assert.equal(view("6603", other.id).results ?? null, null);
      solveCurrent("6603");
    });

    const state = view("6603", ada.id);
    assert.ok(state.results);
    assert.equal(state.phase, "playing");
    assert.equal(state.results.winnerId, winner.id);
    assert.equal(state.results.entries.length, 2);
    assert.deepEqual(
      state.results.entries.map((entry) => entry.solveOrder),
      [1, 2],
    );
    const winnerEntry = state.results.entries.find((entry) => entry.playerId === winner.id);
    assert.ok(winnerEntry);
    assert.equal(winnerEntry.guessCount, 3);
    assert.equal(winnerEntry.wrongSolves, 1);
    assert.ok(winnerEntry.targetGrid);
    assert.equal(gridKey(winnerEntry.targetGrid), gridKey(targetGrid("6603", winner.id)));
    const otherEntry = state.results.entries.find((entry) => entry.playerId === other.id);
    assert.ok(otherEntry);
    assert.equal(otherEntry.solveOrder, 2);
    assert.ok(otherEntry.targetGrid);
    for (const seen of views("6603")) assertCodes(seen, secretsOf("6603"));
    const roundEnd = logs.filter((entry) => entry.event === "round_end");
    assert.equal(roundEnd.length, 1);
    assert.equal(roundEnd[0].roomCode, "6603");
    assert.equal(roundEnd[0].playerCount, 2);
    assert.equal(typeof roundEnd[0].roundId, "string");
    assert.equal(JSON.stringify(roundEnd[0]).includes("Ada"), false);
  });

  test("an unsolved code stays hidden when the other player restarts instead of solving", () => {
    openRoom("6604", ["Ada", "Bea"]);
    const room = getRoom("6604");
    assert.ok(room?.turnPlayerId);
    const winnerId = room.turnPlayerId;
    solveCurrent("6604");
    const other = room.players.find((player) => player.id !== winnerId);
    assert.ok(other);
    const restarted = requestRestart("6604", other.id);
    assert.equal(restarted.ok, true);
    const winnerView = view("6604", winnerId);
    assert.ok(winnerView.results);
    assert.equal(winnerView.results.entries.length, 2);
    const hidden = winnerView.results.entries.find((entry) => entry.playerId === other.id);
    assert.ok(hidden);
    assert.equal(Object.hasOwn(hidden, "targetGrid"), false);
    assert.equal(JSON.stringify(winnerView).includes(gridKey(grids[room.players[0].id === other.id ? 0 : 1])), true);
    const winnerSecret = room.players.find((player) => player.id === winnerId)?.secretGrid;
    assert.ok(winnerSecret);
    const otherView = view("6604", other.id);
    assert.equal(JSON.stringify(otherView).includes(gridKey(winnerSecret)), false);
  });

  test("four players are ranked in solve order with every solved code", () => {
    openRoom("6605", ["Ada", "Bea", "Cam", "Dee"]);
    playOut("6605");
    const state = view("6605", seat("6605", "Ada").id);
    assert.ok(state.results);
    assert.equal(state.results.entries.length, 4);
    assert.deepEqual(
      state.results.entries.map((entry) => entry.solveOrder),
      [1, 2, 3, 4],
    );
    assert.ok(state.results.entries.every((entry) => entry.targetGrid));
    const correct = state.history.filter((entry) => entry.kind === "solve" && entry.correct);
    assert.equal(state.results.winnerId, correct[0] && correct[0].kind === "solve" ? correct[0].playerId : "");
  });

  test("a player who leaves before being solved is omitted and their code stays hidden", () => {
    openRoom("6606", ["Ada", "Bea", "Cam"]);
    const cam = seat("6606", "Cam");
    const camSecret = cam.secretGrid;
    assert.ok(camSecret);
    const left = leaveRoom("6606", cam.id);
    assert.equal(left.ok, true);
    assert.equal(getRoom("6606")?.phase, "playing");
    for (const state of views("6606")) {
      assert.equal(state.results ?? null, null);
      assert.equal(JSON.stringify(state).includes(gridKey(camSecret)), false);
    }
    playOut("6606");
    const state = views("6606")[0];
    assert.ok(state.results);
    const ranked = state.results.entries.filter((entry) =>
      state.players.some((player) => player.id === entry.playerId),
    );
    assert.equal(ranked.length, 2);
    assert.equal(ranked.some((entry) => entry.playerId === cam.id), false);
    const hidden = state.results.entries.find((entry) => entry.targetId === cam.id || entry.playerId === cam.id);
    assert.ok(hidden);
    assert.equal(Object.hasOwn(hidden, "targetGrid"), false);
    assert.equal(JSON.stringify(hidden).includes("targetGrid"), false);
    for (const seen of views("6606")) {
      assert.equal(JSON.stringify(seen).includes(gridKey(camSecret)), false);
      assert.equal(
        seen.results?.entries.some(
          (entry) => entry.targetGrid != null && gridKey(entry.targetGrid) === gridKey(camSecret),
        ) ?? false,
        false,
      );
    }
  });

  test("a code solved before its owner leaves is revealed; early leaver is forfeited Left", () => {
    openRoom("6607", ["Ada", "Bea", "Cam"]);
    const cam = seat("6607", "Cam");
    const room = getRoom("6607");
    assert.ok(room);
    const solverId = [...room.assignments.entries()].find(([, targetId]) => targetId === cam.id)?.[0];
    assert.ok(solverId);
    passTo("6607", solverId);
    const solved = solve("6607", solverId, targetGrid("6607", solverId));
    assert.equal(solved.ok, true);
    const camSecret = cam.secretGrid;
    assert.ok(camSecret);
    assert.equal(leaveRoom("6607", cam.id).ok, true);
    for (const state of views("6607")) {
      assert.equal(JSON.stringify(state).includes(gridKey(camSecret)), false);
    }
    playOut("6607");
    const state = views("6607")[0];
    assert.ok(state.results);
    const solverEntry = state.results.entries.find((entry) => entry.playerId === solverId);
    assert.ok(solverEntry?.targetGrid);
    assert.equal(gridKey(solverEntry.targetGrid), gridKey(camSecret));
    const camEntry = state.results.entries.find((entry) => entry.playerId === cam.id);
    assert.ok(camEntry);
    assert.equal(camEntry.left, true);
    assert.equal(camEntry.forfeited, true);
    assert.equal(camEntry.solveOrder, null);
  });

  test("play again returns the same players to the lobby and logs once", () => {
    openRoom("6608", ["Ada", "Bea"]);
    playOut("6608");
    const ada = seat("6608", "Ada");
    const bea = seat("6608", "Bea");
    const ids = [ada.id, bea.id];
    const logs = logEvents(() => {
      const first = requestRestart("6608", ada.id);
      assert.equal(first.ok, true);
      assert.equal(getRoom("6608")?.phase, "playing");
      const again = requestRestart("6608", ada.id);
      assert.equal(again.ok, true);
      assert.equal(getRoom("6608")?.phase, "playing");
      const second = requestRestart("6608", bea.id);
      assert.equal(second.ok, true);
    });
    const room = getRoom("6608");
    assert.ok(room);
    assert.equal(room.phase, "lobby");
    assert.deepEqual(room.players.map((player) => player.id), ids);
    assert.equal(view("6608", ada.id).results ?? null, null);
    assert.equal(view("6608", ada.id).yourGrid, null);
    const playAgain = logs.filter((entry) => entry.event === "play_again");
    assert.equal(playAgain.length, 2);
    assert.equal(typeof playAgain[0].roundId, "string");
    assert.equal(JSON.stringify(playAgain[0]).includes("Ada"), false);
  });

  test("two players leaving the round with nobody solved does not publish results", () => {
    openRoom("6609", ["Ada", "Bea"]);
    const logs = logEvents(() => {
      assert.equal(requestRestart("6609", seat("6609", "Ada").id).ok, true);
      assert.equal(requestRestart("6609", seat("6609", "Bea").id).ok, true);
    });
    assert.equal(getRoom("6609")?.phase, "lobby");
    assert.equal(view("6609", seat("6609", "Ada").id).results ?? null, null);
    assert.equal(logs.some((entry) => entry.event === "round_end"), false);
  });

  test("the manager leaving a finished two-player round dissolves it without results", () => {
    openRoom("6610", ["Ada", "Bea"]);
    playOut("6610");
    const ada = seat("6610", "Ada");
    const bea = seat("6610", "Bea");
    const room = getRoom("6610");
    assert.ok(room);
    const managerId = room.managerId;
    const leaver = managerId === ada.id ? ada : bea;
    const stayer = leaver.id === ada.id ? bea : ada;
    const left = leaveRoom("6610", leaver.id);
    assert.equal(left.ok, true);
    const next = getRoom("6610");
    assert.ok(next);
    assert.equal(next.phase, "lobby");
    assert.equal(next.players.length, 1);
    assert.equal(next.revealedTargets.size, 0);
    assert.equal(next.history.length, 0);
    assert.equal(next.roundId, null);
    const state = view("6610", stayer.id);
    assert.equal(state.results ?? null, null);
    assert.equal(state.phase, "lobby");
    assert.equal(state.yourGrid, null);
    assert.equal(JSON.stringify(state).includes('"entries"'), false);
    const again = view("6610", stayer.id);
    assert.equal(again.results ?? null, null);
    assert.match(state.notices?.map((notice) => notice.text).join(" ") ?? "", /left the room/);
  });

  test("a solver who leaves after finishing stays ranked first with a Left flag", () => {
    openRoom("6611", ["Ada", "Bea", "Cam"]);
    const room = getRoom("6611");
    assert.ok(room?.turnPlayerId);
    const firstId = room.turnPlayerId;
    const first = room.players.find((player) => player.id === firstId);
    assert.ok(first?.secretGrid);
    const secret = first.secretGrid;
    solveCurrent("6611");
    assert.equal(leaveRoom("6611", firstId).ok, true);
    assert.equal(getRoom("6611")?.phase, "playing");
    playOut("6611");
    const state = views("6611")[0];
    assert.ok(state.results);
    assert.equal(state.results.winnerId, firstId);
    const firstEntry = state.results.entries.find((entry) => entry.playerId === firstId);
    assert.ok(firstEntry);
    assert.equal(firstEntry.solveOrder, 1);
    assert.equal(firstEntry.left, true);
    const seatedRanked = state.results.entries.filter(
      (entry) => entry.solveOrder != null && state.players.some((player) => player.id === entry.playerId),
    );
    assert.deepEqual(
      seatedRanked.map((entry) => entry.solveOrder),
      [2, 3],
    );
    assert.equal(JSON.stringify(state).includes(gridKey(secret)), false);
    const ownCode = state.results.entries.filter((entry) => entry.targetId === firstId);
    assert.ok(ownCode.length > 0);
    for (const entry of ownCode) {
      assert.equal(Object.hasOwn(entry, "targetGrid"), false);
    }
  });

  test("play again stays in the lobby until the manager starts", () => {
    openRoom("6612", ["Ada", "Bea"]);
    playOut("6612");
    const room = getRoom("6612");
    assert.ok(room);
    const managerId = room.managerId;
    const guest = room.players.find((player) => player.id !== managerId);
    assert.ok(guest);
    assert.equal(requestRestart("6612", room.players[0].id).ok, true);
    assert.equal(requestRestart("6612", room.players[1].id).ok, true);
    const lobby = getRoom("6612");
    assert.ok(lobby);
    assert.equal(lobby.phase, "lobby");
    assert.equal(lobby.revealedTargets.size, 0);
    assert.equal(lobby.unrevealedDepartures.length, 0);
    assert.equal(lobby.history.length, 0);
    assert.equal(view("6612", managerId).results ?? null, null);
    const guestStart = startGame("6612", guest.id);
    assert.equal(guestStart.ok, false);
    assert.equal(getRoom("6612")?.phase, "lobby");
    const hostStart = startGame("6612", managerId);
    assert.equal(hostStart.ok, true, hostStart.ok ? "" : hostStart.error);
    assert.equal(getRoom("6612")?.phase, "setup");
    assert.equal(view("6612", managerId).results ?? null, null);
  });

  test("VS Computer hides the bot code until both have solved, then play again returns to that lobby", () => {
    const started = startVsComputer("Ada", "easy", 0, "sock-vs");
    assert.equal(started.ok, true);
    if (!started.ok) return;
    const code = started.room.code;
    const bot = getRoom(code)?.players.find((player) => player.isBot);
    assert.ok(bot);
    bot.secretGrid = grids[1];
    assert.equal(started.state.results ?? null, null);
    assert.equal(JSON.stringify(toPublicState(getRoom(code)!, started.playerId)).includes(gridKey(grids[1])), false);

    const locked = setCode(code, started.playerId, grids[0]);
    assert.equal(locked.ok, true);
    for (const state of views(code)) {
      assert.equal(state.results ?? null, null);
      assertCodes(state, secretsOf(code));
    }
    const logs = logEvents(() => {
      playOut(code);
    });
    const done = view(code, started.playerId);
    assert.ok(done.results);
    assert.equal(done.results.entries.length, 2);
    assert.equal(done.players.some((player) => player.isBot && player.name === "Computer"), true);
    assert.equal(done.results.entries.some((entry) => entry.targetGrid), true);
    assert.equal(logs.filter((entry) => entry.event === "round_end").length, 1);

    const again = logEvents(() => {
      const restarted = requestRestart(code, started.playerId);
      assert.equal(restarted.ok, true);
    });
    const lobby = getRoom(code);
    assert.ok(lobby);
    assert.equal(lobby.phase, "lobby");
    assert.equal(lobby.vsComputer, true);
    assert.equal(lobby.players.length, 2);
    assert.equal(view(code, started.playerId).results ?? null, null);
    assert.equal(again.filter((entry) => entry.event === "play_again").length, 1);
  });

  test("results stay frozen after they are shown, and a later leave is tagged Left", () => {
    const joined = openRoom("6613", ["Ann", "Bea", "Cam"]);
    playOut("6613");
    const before = view("6613", joined[0].playerId);
    assert.ok(before.results);
    const winnerId = before.results.winnerId;
    const beforeOrders = before.results.entries.map((entry) => [entry.playerId, entry.solveOrder]);
    const winnerBefore = before.results.entries.find((entry) => entry.playerId === winnerId);
    assert.ok(winnerBefore?.targetGrid);
    const leaving = joined.find((player) => player.playerId === winnerId) ?? joined[2];
    const stayer = joined.find((player) => player.playerId !== leaving.playerId);
    assert.ok(stayer);
    assert.equal(leaveRoom("6613", leaving.playerId).ok, true);
    const room = getRoom("6613");
    assert.ok(room);
    assert.equal(room.phase, "playing");
    assert.equal(room.players.length, 2);
    const after = view("6613", stayer.playerId);
    assert.ok(after.results);
    assert.equal(after.results.winnerId, winnerId);
    assert.deepEqual(
      after.results.entries.map((entry) => [entry.playerId, entry.solveOrder]),
      beforeOrders,
    );
    const tagged = after.results.entries.find((entry) => entry.playerId === leaving.playerId);
    assert.equal(tagged?.left, true);
    assert.equal(tagged?.playerName, before.players.find((player) => player.id === leaving.playerId)?.name);
    assert.ok(tagged?.targetGrid);
    assert.equal(gridKey(tagged.targetGrid), gridKey(winnerBefore.targetGrid));
    assert.equal(after.results.entries.filter((entry) => entry.left).length, 1);
    assert.match(after.notices?.map((notice) => notice.text).join(" ") ?? "", /left the room/);
    const again = view("6613", stayer.playerId);
    assert.equal(again.results?.winnerId, winnerId);
  });

  test("a disconnected player who has not solved is forfeited after the results countdown", async () => {
    setResultsWaitForTests(40);
    const joined = openRoom("6615", ["Ann", "Bea", "Cam"]);
    const room = getRoom("6615");
    assert.ok(room);
    let unsolved = room.players.filter((player) => !player.hasSolved);
    for (let guard = 0; guard < 8 && unsolved.length > 1; guard += 1) {
      solveCurrent("6615");
      unsolved = room.players.filter((player) => !player.hasSolved);
    }
    assert.equal(unsolved.length, 1);
    const stuck = unsolved[0];
    const socketId = stuck.socketId;
    assert.ok(socketId);
    const stuckJoin = joined.find((player) => player.playerId === stuck.id);
    assert.ok(stuckJoin);
    const viewer = joined.find((player) => player.playerId !== stuck.id);
    assert.ok(viewer);
    handleDisconnect(socketId, () => {}, () => {});
    const waiting = view("6615", viewer.playerId);
    assert.equal(waiting.results ?? null, null);
    assert.equal(waiting.resultsWait?.name, stuck.name);
    assert.ok((waiting.resultsWait?.deadline ?? 0) > Date.now());
    assert.match(waiting.message ?? "", new RegExp(`Waiting for ${stuck.name} to reconnect… \\d+:\\d{2}`));
    assertCodes(waiting, secretsOf("6615"));

    await new Promise((resolve) => setTimeout(resolve, 60));
    const done = view("6615", viewer.playerId);
    assert.ok(done.results);
    assert.equal(done.resultsWait ?? null, null);
    const entry = done.results.entries.find((item) => item.playerId === stuck.id);
    assert.ok(entry);
    assert.equal(entry.solveOrder, null);
    assert.equal(Object.hasOwn(entry, "targetGrid"), false);
    assert.equal(entry.left ?? false, false);
    assert.equal(done.players.some((player) => player.id === stuck.id), true);
    assertCodes(done, secretsOf("6615"));
    const winnerId = done.results.winnerId;

    const back = joinRoom("6615", stuck.name, "sock-6615-back", stuckJoin.sessionToken);
    assert.equal(back.ok, true, back.ok ? "" : back.error);
    if (!back.ok) return;
    assert.equal(back.state.results?.winnerId, winnerId);
    const same = back.state.results?.entries.find((item) => item.playerId === stuck.id);
    assert.equal(same?.solveOrder, null);
    assert.equal(Object.hasOwn(same ?? {}, "targetGrid"), false);
    assert.equal(view("6615", viewer.playerId).results?.winnerId, winnerId);
  });

  test("reconnecting before the results countdown lets that player finish the round", () => {
    setResultsWaitForTests(60_000);
    const joined = openRoom("6616", ["Ann", "Bea", "Cam"]);
    const room = getRoom("6616");
    assert.ok(room);
    let unsolved = room.players.filter((player) => !player.hasSolved);
    for (let guard = 0; guard < 8 && unsolved.length > 1; guard += 1) {
      solveCurrent("6616");
      unsolved = room.players.filter((player) => !player.hasSolved);
    }
    assert.equal(unsolved.length, 1);
    const stuck = unsolved[0];
    const socketId = stuck.socketId;
    assert.ok(socketId);
    const stuckJoin = joined.find((player) => player.playerId === stuck.id);
    assert.ok(stuckJoin);
    const viewer = joined.find((player) => player.playerId !== stuck.id);
    assert.ok(viewer);
    handleDisconnect(socketId, () => {}, () => {});
    const waiting = view("6616", viewer.playerId);
    assert.equal(waiting.results ?? null, null);
    assert.equal(waiting.resultsWait?.name, stuck.name);

    const back = joinRoom("6616", stuck.name, "sock-6616-back", stuckJoin.sessionToken);
    assert.equal(back.ok, true, back.ok ? "" : back.error);
    const resumed = view("6616", viewer.playerId);
    assert.equal(resumed.results ?? null, null);
    assert.equal(resumed.resultsWait ?? null, null);
    passTo("6616", stuck.id);
    const solved = solve("6616", stuck.id, targetGrid("6616", stuck.id));
    assert.equal(solved.ok, true, solved.ok ? "" : solved.error);
    const done = view("6616", viewer.playerId);
    assert.ok(done.results);
    assert.notEqual(done.results.entries.find((entry) => entry.playerId === stuck.id)?.solveOrder, null);
    assert.equal(done.results.entries.find((entry) => entry.playerId === stuck.id)?.left ?? false, false);
  });
});
