import assert from "node:assert/strict";
import { after, beforeEach, describe, test } from "node:test";
import type { Grid } from "../shared/types.ts";
import {
  clearRoomsForTests,
  getRoom,
  handleDisconnect,
  joinRoom,
  leaveRoom,
  markSocketPresent,
  reconcileRoomPresence,
  setCode,
  setReconnectGraceForTests,
  startGame,
} from "../server/rooms.ts";

const grid: Grid = [
  [1, 2, 3],
  [4, 5, 6],
  [7, 8, 9],
];
const other: Grid = [
  [9, 8, 7],
  [6, 5, 4],
  [3, 2, 1],
];
const third: Grid = [
  [2, 3, 4],
  [5, 6, 7],
  [8, 9, 1],
];

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function seat(roomCode: string, name: string) {
  const room = getRoom(roomCode);
  assert.ok(room);
  const player = room.players.find((p) => p.name === name);
  assert.ok(player);
  return player;
}

describe("presence, reconnect, and leave notices", { concurrency: false }, () => {
  beforeEach(() => {
    clearRoomsForTests();
  });

  after(() => {
    clearRoomsForTests();
  });

  test("an older socket cannot mark the player away after a newer socket connects", () => {
    const first = joinRoom("4301", "Dana", "sock-a");
    const host = joinRoom("4301", "Eve", "sock-b");
    assert.equal(first.ok, true);
    assert.equal(host.ok, true);
    if (!first.ok) return;

    const again = joinRoom("4301", "Dana", "sock-c", first.sessionToken);
    assert.equal(again.ok, true);
    if (!again.ok) return;
    assert.equal(again.previousSocketId, "sock-a");

    let updates = 0;
    handleDisconnect("sock-a", () => {
      updates += 1;
    }, () => {});
    assert.equal(updates, 0);
    const dana = seat("4301", "Dana");
    assert.equal(dana.connected, true);
    assert.equal(dana.socketId, "sock-c");

    const stale = joinRoom("4301", "Dana", "sock-a", first.sessionToken);
    assert.equal(stale.ok, false);
    if (!stale.ok) assert.equal(stale.errorCode, "SESSION_REPLACED");
    assert.equal(seat("4301", "Dana").socketId, "sock-c");
    assert.equal(seat("4301", "Dana").connected, true);

    const reclaimed = joinRoom("4301", "Dana", "sock-d", first.sessionToken);
    assert.equal(reclaimed.ok, true);
    handleDisconnect("sock-c", () => {}, () => {});
    assert.equal(seat("4301", "Dana").connected, true);
    assert.equal(seat("4301", "Dana").socketId, "sock-d");
  });

  test("foreground reclaim and the host start check use current presence", () => {
    const dana = joinRoom("4302", "Dana", "sock-dana");
    const eve = joinRoom("4302", "Eve", "sock-eve");
    assert.equal(dana.ok && eve.ok, true);
    if (!dana.ok) return;

    handleDisconnect("sock-eve", () => {}, () => {});
    assert.equal(seat("4302", "Eve").connected, false);
    const blocked = startGame("4302", dana.playerId);
    assert.equal(blocked.ok, false);

    const room = getRoom("4302");
    assert.ok(room);
    room.players.find((p) => p.name === "Dana")!.connected = false;
    room.players.find((p) => p.name === "Dana")!.socketId = "sock-dana";
    assert.equal(reconcileRoomPresence(room, (id) => id === "sock-dana"), true);
    assert.equal(seat("4302", "Dana").connected, true);
    assert.equal(markSocketPresent("sock-a"), null);

    const back = joinRoom("4302", "Eve", "sock-eve-2", eve.ok ? eve.sessionToken : undefined);
    assert.equal(back.ok, true);
    assert.equal(seat("4302", "Eve").connected, true);
    const started = startGame("4302", dana.playerId);
    assert.equal(started.ok, true);
  });

  test("a heartbeat marks the current socket present and ignores a retired one", () => {
    const dana = joinRoom("4303", "Dana", "sock-a");
    assert.equal(dana.ok, true);
    if (!dana.ok) return;
    joinRoom("4303", "Dana", "sock-b", dana.sessionToken);
    seat("4303", "Dana").connected = false;
    assert.equal(markSocketPresent("sock-a"), null);
    assert.equal(seat("4303", "Dana").socketId, "sock-b");
    assert.equal(seat("4303", "Dana").connected, false);
    const room = markSocketPresent("sock-b");
    assert.ok(room);
    assert.equal(seat("4303", "Dana").connected, true);
  });

  test("temporary disconnect does not announce a leave; grace expiry does", async () => {
    setReconnectGraceForTests(30);
    const dana = joinRoom("4304", "Dana", "sock-a");
    const eve = joinRoom("4304", "Eve", "sock-b");
    assert.equal(dana.ok && eve.ok, true);
    const seen: string[] = [];
    handleDisconnect("sock-b", (_room, states) => {
      const view = [...states.values()][0];
      seen.push(view.notices?.map((notice) => notice.text).join("|") ?? "");
      seen.push(view.players.some((p) => p.name === "Eve") ? "eve-here" : "eve-gone");
    }, () => {});
    assert.deepEqual(seen, ["", "eve-here"]);
    assert.equal(seat("4304", "Eve").connected, false);
    await delay(80);
    assert.equal(seen.at(-1), "eve-gone");
    assert.match(seen.at(-2) ?? "", /^Eve left the room$/);
    assert.equal(getRoom("4304")?.players.some((p) => p.name === "Eve"), false);
  });

  test("a full leave tells the room, and the last opponent explains the return", () => {
    const dana = joinRoom("4305", "Dana", "sock-a");
    const eve = joinRoom("4305", "Eve", "sock-b");
    const noa = joinRoom("4305", "Noa", "sock-c");
    assert.equal(dana.ok && eve.ok && noa.ok, true);
    if (!dana.ok || !eve.ok || !noa.ok) return;
    assert.equal(startGame("4305", dana.playerId).ok, true);
    assert.equal(setCode("4305", dana.playerId, grid).ok, true);
    assert.equal(setCode("4305", eve.playerId, other).ok, true);
    assert.equal(setCode("4305", noa.playerId, third).ok, true);
    assert.equal(getRoom("4305")?.phase, "playing");

    const mid = leaveRoom("4305", eve.playerId);
    assert.equal(mid.ok, true);
    if (!mid.ok) return;
    const midView = mid.states.get(dana.playerId);
    assert.equal(midView?.phase, "playing");
    assert.equal(midView?.notices?.[0]?.text, "Eve left the room");

    const ended = leaveRoom("4305", noa.playerId);
    assert.equal(ended.ok, true);
    if (!ended.ok) return;
    const back = ended.states.get(dana.playerId);
    assert.equal(back?.phase, "lobby");
    assert.match(
      back?.notices?.map((notice) => notice.text).join(" ") ?? "",
      /Noa left the room\. You’re back in the room because there aren’t enough players left\./,
    );
  });
});
