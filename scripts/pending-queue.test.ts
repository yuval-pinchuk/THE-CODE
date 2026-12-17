import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { after, beforeEach, describe, test } from "node:test";
import { presentError } from "../client/src/i18n/presentError.ts";
import {
  approvePending,
  clearRoomsForTests,
  getRoom,
  handleDisconnect,
  joinRoom,
  kickPlayer,
  leaveRoom,
  listPending,
  type JoinResult,
} from "../server/rooms.ts";

const repoRoot = path.join(import.meta.dirname, "..");

function seated(result: JoinResult) {
  if (!result.ok || result.pending) throw new Error("expected a seated player");
  return result;
}

function waiting(result: JoinResult) {
  if (!result.ok || !result.pending) throw new Error("expected a join request");
  return result;
}

function kickedRoom(code: string) {
  const manager = seated(
    joinRoom(code, "Mgr", `mgr-${code}`, undefined, undefined, "create", `device-mgr-${code}`),
  );
  const bad = seated(
    joinRoom(code, "Bad", `bad-${code}`, undefined, undefined, "join", `device-bad-${code}`),
  );
  assert.equal(kickPlayer(code, manager.playerId, bad.playerId).ok, true);
  return manager;
}

function approvalRoom(code: string) {
  const manager = seated(
    joinRoom(code, "Mgr", `mgr-${code}`, undefined, undefined, "create", `device-mgr-${code}`),
  );
  const host = seated(
    joinRoom(code, "Host", `host-${code}`, undefined, undefined, "join", `device-host-${code}`),
  );
  const keep = seated(
    joinRoom(code, "Keep", `keep-${code}`, undefined, undefined, "join", `device-keep-${code}`),
  );
  const bad = seated(
    joinRoom(code, "Bad", `bad-${code}`, undefined, undefined, "join", `device-bad-${code}`),
  );
  assert.equal(kickPlayer(code, manager.playerId, bad.playerId).ok, true);
  return { manager, host, keep };
}

function queue(code: string, name: string, socketId: string) {
  return waiting(
    joinRoom(code, name, socketId, undefined, undefined, "join", `device-${socketId}`),
  );
}

describe("join-request queue", { concurrency: false }, () => {
  beforeEach(() => {
    clearRoomsForTests();
  });

  after(() => {
    clearRoomsForTests();
  });

  test("the join queue caps at 10 and the next request is denied", () => {
    const manager = kickedRoom("7301");
    const names: string[] = [];
    for (let i = 0; i < 10; i++) {
      const name = `P${i}`;
      queue("7301", name, `sock-7301-${i}`);
      names.push(name);
    }
    const room = getRoom("7301");
    assert.ok(room);
    assert.deepEqual(listPending(room).map((entry) => entry.name), names);
    assert.equal(room.pending.length, 10);

    const extra = joinRoom("7301", "Over", "sock-7301-over", undefined, undefined, "join", "device-over-7301");
    assert.equal(extra.ok, false);
    if (!extra.ok) {
      assert.equal(extra.errorCode, "PENDING_FULL");
      assert.equal(extra.errorParams?.max, 10);
      assert.match(extra.error, /max 10/);
    }
    assert.equal(getRoom("7301")?.pending.length, 10);
    assert.equal(getRoom("7301")?.pending.some((entry) => entry.name === "Over"), false);
    assert.equal(
      presentError(
        {
          error: "Too many people are waiting to join (max 10). Try again in a moment.",
          errorCode: "PENDING_FULL",
          errorParams: { max: 10 },
        },
        "en",
      ),
      "Too many people are waiting to join (max 10). Try again in a moment.",
    );
    assert.equal(
      presentError(
        {
          error: "Too many people are waiting to join (max 10). Try again in a moment.",
          errorCode: "PENDING_FULL",
          errorParams: { max: 10 },
        },
        "he",
      ),
      "יותר מדי אנשים ממתינים להצטרפות (עד 10). נסו שוב בעוד רגע.",
    );

    const refreshed = queue("7301", "Pnew", "sock-7301-0");
    assert.equal(refreshed.pendingId.length > 0, true);
    const pending = listPending(getRoom("7301")!);
    assert.equal(pending.length, 10);
    assert.equal(pending.some((entry) => entry.name === "P0"), false);
    assert.equal(pending.some((entry) => entry.name === "Pnew"), true);
    assert.equal(getRoom("7301")?.managerId, manager.playerId);
  });

  test("a transferred or reconnected manager is due the full pending list", () => {
    const { manager, host, keep } = approvalRoom("7302");
    const ada = queue("7302", "Ada", "sock-ada-7302");
    const bea = queue("7302", "Bea", "sock-bea-7302");
    const before = listPending(getRoom("7302")!);
    assert.deepEqual(before.map((entry) => entry.name), ["Ada", "Bea"]);
    assert.deepEqual(before.map((entry) => entry.id), [ada.pendingId, bea.pendingId]);

    const restored = seated(joinRoom("7302", "Mgr", "mgr-7302-new", manager.sessionToken));
    assert.equal(restored.resendPending, true);
    assert.equal(restored.playerId, manager.playerId);
    assert.equal(getRoom("7302")?.managerId, manager.playerId);
    assert.deepEqual(listPending(getRoom("7302")!), before);

    const handed = leaveRoom("7302", manager.playerId);
    assert.equal(handed.ok, true);
    if (!handed.ok) return;
    assert.equal(handed.resendPending, true);
    assert.equal(handed.deleteRoom, undefined);
    assert.equal(getRoom("7302")?.managerId, host.playerId);
    assert.deepEqual(listPending(getRoom("7302")!), before);

    const staying = leaveRoom("7302", keep.playerId);
    assert.equal(staying.ok, true);
    if (!staying.ok) return;
    assert.equal(staying.resendPending, false);
    assert.equal(getRoom("7302")?.managerId, host.playerId);
    assert.deepEqual(listPending(getRoom("7302")!), before);

    const handedOff = approvalRoom("7303");
    queue("7303", "Ada", "sock-ada-7303");
    queue("7303", "Bea", "sock-bea-7303");
    const queued = listPending(getRoom("7303")!);
    let managerLeft = false;
    handleDisconnect("mgr-7303", (_room, _states, resendPending) => {
      managerLeft = resendPending === true;
    }, () => {});
    assert.equal(managerLeft, true);
    assert.equal(getRoom("7303")?.managerId, handedOff.host.playerId);
    assert.deepEqual(listPending(getRoom("7303")!), queued);

    const back = seated(joinRoom("7303", "Mgr", "mgr-7303-back", handedOff.manager.sessionToken));
    assert.equal(back.resendPending, false);
    assert.equal(back.playerId, handedOff.manager.playerId);
    assert.equal(getRoom("7303")?.managerId, handedOff.host.playerId);
    assert.deepEqual(listPending(getRoom("7303")!), queued);

    const quiet = approvalRoom("7306");
    queue("7306", "Ada", "sock-ada-7306");
    const stayingQueue = listPending(getRoom("7306")!);
    let hostLeft = false;
    handleDisconnect("host-7306", (_room, _states, resendPending) => {
      hostLeft = resendPending === true;
    }, () => {});
    assert.equal(hostLeft, false);
    assert.equal(getRoom("7306")?.managerId, quiet.manager.playerId);
    assert.deepEqual(listPending(getRoom("7306")!), stayingQueue);
  });

  test("a NAME_TAKEN denial drops the request and identifies the requester", () => {
    const named = approvalRoom("7304");
    const nova = queue("7304", "Nova", "sock-nova-7304");
    queue("7304", "Bea", "sock-bea-7304");
    const namedRoom = getRoom("7304");
    assert.ok(namedRoom);
    const hostPlayer = namedRoom.players.find((player) => player.id === named.host.playerId);
    assert.ok(hostPlayer);
    hostPlayer.name = "Nova";
    const taken = approvePending("7304", named.manager.playerId, nova.pendingId);
    assert.equal(taken.ok, false);
    if (!taken.ok) {
      assert.equal(taken.errorCode, "NAME_TAKEN");
      assert.equal(taken.error, "That name is already taken in this room.");
      assert.equal(taken.socketId, "sock-nova-7304");
      assert.equal(taken.room?.code, "7304");
    }
    assert.deepEqual(listPending(getRoom("7304")!).map((entry) => entry.name), ["Bea"]);
    assert.equal(
      getRoom("7304")?.players.some((player) => player.name === "Nova" && player.id !== named.host.playerId),
      false,
    );

    const seatedSocket = approvalRoom("7305");
    const quinn = queue("7305", "Quinn", "sock-quinn-7305");
    queue("7305", "Bea", "sock-bea-7305");
    const socketRoom = getRoom("7305");
    assert.ok(socketRoom);
    const other = socketRoom.players.find((player) => player.id === seatedSocket.host.playerId);
    assert.ok(other);
    other.socketId = "sock-quinn-7305";
    const collision = approvePending("7305", seatedSocket.manager.playerId, quinn.pendingId);
    assert.equal(collision.ok, false);
    if (!collision.ok) {
      assert.equal(collision.errorCode, "NAME_TAKEN");
      assert.equal(collision.socketId, "sock-quinn-7305");
      assert.equal(collision.room?.pending.length, 1);
    }
    assert.deepEqual(listPending(getRoom("7305")!).map((entry) => entry.name), ["Bea"]);
    assert.equal(getRoom("7305")?.players.some((player) => player.name === "Quinn"), false);

    const app = readFileSync(path.join(repoRoot, "client/src/App.tsx"), "utf8");
    const deniedAt = app.indexOf("onJoinDenied");
    const denied = app.slice(deniedAt, app.indexOf("PENDING_EXPIRED", deniedAt));
    assert.match(denied, /REMOVED_BY_MANAGER/);
    assert.match(denied, /NAME_TAKEN/);
    assert.match(denied, /REQUEST_DECLINED/);
  });

  test("a kicked client with no session token and no device id can still be approved", () => {
    const manager = seated(
      joinRoom("7308", "Mgr", "mgr-7308", undefined, undefined, "create", "device-mgr-7308"),
    );
    const bad = seated(joinRoom("7308", "Bad", "bad-7308", undefined, undefined, "join"));
    assert.equal(kickPlayer("7308", manager.playerId, bad.playerId).ok, true);

    const sameName = joinRoom("7308", "Bad", "bad-7308-b", undefined, undefined, "join");
    assert.equal(sameName.ok, false);
    if (!sameName.ok) assert.equal(sameName.errorCode, "REMOVED_BY_MANAGER");

    const again = waiting(joinRoom("7308", "Bad2", "bad-7308-c", undefined, undefined, "join"));
    const approved = approvePending("7308", manager.playerId, again.pendingId);
    assert.equal(approved.ok, true);
    if (!approved.ok || !approved.approved) return;
    assert.equal(approved.state.players.some((player) => player.name === "Bad2"), true);
    assert.equal(getRoom("7308")?.pending.length, 0);
  });
});
