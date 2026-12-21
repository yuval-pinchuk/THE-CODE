/**
 * Multiplayer pending coin settlements after leave/restart (Milestone 2).
 */
import assert from "node:assert/strict";
import { after, beforeEach, describe, test } from "node:test";
import type { Grid } from "../shared/types.ts";
import {
  clearRoomsForTests,
  getRoom,
  guessLine,
  joinRoom,
  leaveRoom,
  requestRestart,
  setCode,
  solve,
  startGame,
  toPublicState,
} from "../server/rooms.ts";
import {
  ackPendingSettlements,
  clearSettlementsForTests,
  listPendingSettlements,
} from "../server/settlements.ts";
import { applySettlementCoins, defaultEconomy } from "../client/src/avatar/economy.ts";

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
];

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

function solveAs(code: string, playerId: string) {
  passTo(code, playerId);
  const result = solve(code, playerId, targetGrid(code, playerId));
  assert.equal(result.ok, true, result.ok ? "" : result.error);
}

describe("pending multiplayer settlements", { concurrency: false }, () => {
  beforeEach(() => {
    clearRoomsForTests();
    clearSettlementsForTests();
  });

  after(() => {
    clearRoomsForTests();
    clearSettlementsForTests();
  });

  test("3-player: first solver leaves → 30-coin pending + Left podium, idempotent", () => {
    openRoom("7701", ["Ada", "Bea", "Cam"]);
    const ada = seat("7701", "Ada");
    const bea = seat("7701", "Bea");
    const cam = seat("7701", "Cam");
    solveAs("7701", ada.id);
    assert.equal(leaveRoom("7701", ada.id).ok, true);
    assert.equal(listPendingSettlements(ada.id).length, 0);

    solveAs("7701", bea.id);
    solveAs("7701", cam.id);

    const beaView = toPublicState(getRoom("7701")!, bea.id);
    assert.ok(beaView.results);
    const adaEntry = beaView.results.entries.find((entry) => entry.playerId === ada.id);
    assert.ok(adaEntry);
    assert.equal(adaEntry.solveOrder, 1);
    assert.equal(adaEntry.left, true);
    assert.equal(adaEntry.forfeited, undefined);

    const pending = listPendingSettlements(ada.id);
    assert.equal(pending.length, 1);
    assert.equal(pending[0].coins, 30);
    assert.equal(pending[0].roundId, beaView.results.roundId);
    assert.equal(
      pending[0].results.entries.find((entry) => entry.playerId === ada.id)?.left,
      true,
    );

    // Freeze/settle again must not double-store.
    toPublicState(getRoom("7701")!, bea.id);
    assert.equal(listPendingSettlements(ada.id).length, 1);

    let economy = defaultEconomy();
    economy = applySettlementCoins(economy, pending[0].roundId, pending[0].coins);
    assert.equal(economy.coins, 30);
    economy = applySettlementCoins(economy, pending[0].roundId, pending[0].coins);
    assert.equal(economy.coins, 30);
  });

  test("solver restarts then others leave → room settles finished players once", () => {
    openRoom("7702", ["Ada", "Bea", "Cam"]);
    const ada = seat("7702", "Ada");
    const bea = seat("7702", "Bea");
    const cam = seat("7702", "Cam");
    solveAs("7702", ada.id);
    assert.equal(requestRestart("7702", ada.id).ok, true);
    assert.equal(leaveRoom("7702", bea.id).ok, true);
    assert.equal(leaveRoom("7702", cam.id).ok, true);

    const pendingAda = listPendingSettlements(ada.id);
    assert.equal(pendingAda.length, 1);
    assert.equal(pendingAda[0].coins, 30);
    assert.equal(listPendingSettlements(bea.id).length, 0);
    assert.equal(listPendingSettlements(cam.id).length, 0);
  });

  test("finish without solving then leave → 10-coin pending; ack clears it", () => {
    openRoom("7703", ["Ada", "Bea", "Cam"]);
    const ada = seat("7703", "Ada");
    const bea = seat("7703", "Bea");
    const cam = seat("7703", "Cam");
    assert.equal(requestRestart("7703", ada.id).ok, true);
    assert.equal(leaveRoom("7703", ada.id).ok, true);
    solveAs("7703", bea.id);
    assert.equal(requestRestart("7703", cam.id).ok, true);

    const beaView = toPublicState(getRoom("7703")!, bea.id);
    assert.ok(beaView.results);
    const adaEntry = beaView.results.entries.find((entry) => entry.playerId === ada.id);
    assert.ok(adaEntry);
    assert.equal(adaEntry.solveOrder, null);
    assert.equal(adaEntry.left, true);

    const pending = listPendingSettlements(ada.id);
    assert.equal(pending.length, 1);
    assert.equal(pending[0].coins, 10);

    assert.equal(ackPendingSettlements(ada.id, [pending[0].roundId]), 1);
    assert.equal(listPendingSettlements(ada.id).length, 0);
  });

  test("leave mid-game before personal finish → 0 coins and no pending", () => {
    openRoom("7704", ["Ada", "Bea", "Cam"]);
    const ada = seat("7704", "Ada");
    const bea = seat("7704", "Bea");
    const cam = seat("7704", "Cam");
    assert.equal(leaveRoom("7704", ada.id).ok, true);
    solveAs("7704", bea.id);
    solveAs("7704", cam.id);

    const view = toPublicState(getRoom("7704")!, bea.id);
    assert.ok(view.results);
    const adaEntry = view.results.entries.find((entry) => entry.playerId === ada.id);
    assert.ok(adaEntry);
    assert.equal(adaEntry.left, true);
    assert.equal(adaEntry.forfeited, true);
    assert.equal(adaEntry.solveOrder, null);
    assert.equal(listPendingSettlements(ada.id).length, 0);
  });
});
