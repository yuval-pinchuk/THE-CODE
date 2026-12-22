import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  approvePending,
  clearRoomsForTests,
  getRoom,
  joinRoom,
  kickPlayer,
  setPlayerSocialIdentity,
  setRoomLocked,
} from "../server/rooms.ts";

const DEVICE_BAD = "device-bad-0001";
const DEVICE_NEW = "device-new-0002";
const DEVICE_MGR = "device-mgr-0003";
const DEVICE_OK = "device-ok-0004";

beforeEach(() => {
  clearRoomsForTests();
});

test("a kicked device cannot rejoin under a new name", () => {
  const manager = joinRoom("7201", "Mgr", "sock-mgr", undefined, undefined, "create", DEVICE_MGR);
  assert.equal(manager.ok, true);
  const bad = joinRoom("7201", "Bad", "sock-bad", undefined, undefined, "join", DEVICE_BAD);
  assert.equal(bad.ok, true);
  if (!manager.ok || !bad.ok || manager.pending || bad.pending) return;
  const kicked = kickPlayer("7201", manager.playerId, bad.playerId);
  assert.equal(kicked.ok, true);

  const sameToken = joinRoom("7201", "Bad3", "sock-bad", bad.sessionToken, undefined, "join", DEVICE_BAD);
  assert.equal(sameToken.ok, false);
  if (!sameToken.ok) assert.equal(sameToken.errorCode, "REMOVED_BY_MANAGER");

  const renamed = joinRoom("7201", "Bad3", "sock-bad-2", undefined, undefined, "join", DEVICE_BAD);
  assert.equal(renamed.ok, false);
  if (!renamed.ok) assert.equal(renamed.errorCode, "REMOVED_BY_MANAGER");

  const room = getRoom("7201");
  assert.ok(room);
  assert.equal(room?.players.some((player) => player.name === "Bad3"), false);
  assert.equal(room?.pending.length, 0);
});

test("kick → rejoin with new name and same sessionToken is blocked", () => {
  const manager = joinRoom("7210", "Mgr", "sock-mgr", undefined, undefined, "create", DEVICE_MGR);
  const bad = joinRoom("7210", "Bad", "sock-bad", undefined, undefined, "join", DEVICE_BAD);
  assert.equal(manager.ok && bad.ok, true);
  if (!manager.ok || !bad.ok || manager.pending || bad.pending) return;
  assert.equal(kickPlayer("7210", manager.playerId, bad.playerId).ok, true);

  const again = joinRoom(
    "7210",
    "BrandNew",
    "sock-bad-re",
    bad.sessionToken,
    undefined,
    "join",
  );
  assert.equal(again.ok, false);
  if (!again.ok) assert.equal(again.errorCode, "REMOVED_BY_MANAGER");
  assert.equal(getRoom("7210")?.players.some((p) => p.name === "BrandNew"), false);
});

test("kick → rejoin with new name and same accountId is blocked without sessionToken", () => {
  const accountId = "social-user-kicked-1";
  const manager = joinRoom("7211", "Mgr", "sock-mgr", undefined, undefined, "create", DEVICE_MGR);
  const bad = joinRoom("7211", "Bad", "sock-bad", undefined, undefined, "join", DEVICE_BAD);
  assert.equal(manager.ok && bad.ok, true);
  if (!manager.ok || !bad.ok || manager.pending || bad.pending) return;
  assert.equal(
    setPlayerSocialIdentity("7211", bad.playerId, { socialUserId: accountId, handle: "bad_handle" }),
    true,
  );
  assert.equal(kickPlayer("7211", manager.playerId, bad.playerId).ok, true);

  const fresh = joinRoom(
    "7211",
    "Alias",
    "sock-alias",
    undefined,
    undefined,
    "join",
    DEVICE_NEW,
    undefined,
    undefined,
    accountId,
  );
  assert.equal(fresh.ok, false);
  if (!fresh.ok) assert.equal(fresh.errorCode, "REMOVED_BY_MANAGER");

  const noToken = joinRoom(
    "7211",
    "Alias2",
    "sock-alias-2",
    undefined,
    undefined,
    "join",
    "device-other-account",
    undefined,
    undefined,
    accountId,
  );
  assert.equal(noToken.ok, false);
  if (!noToken.ok) assert.equal(noToken.errorCode, "REMOVED_BY_MANAGER");
});

test("kick → rejoin with same playerId is blocked", () => {
  const manager = joinRoom("7212", "Mgr", "sock-mgr", undefined, undefined, "create", DEVICE_MGR);
  const bad = joinRoom("7212", "Bad", "sock-bad", undefined, undefined, "join", DEVICE_BAD);
  assert.equal(manager.ok && bad.ok, true);
  if (!manager.ok || !bad.ok || manager.pending || bad.pending) return;
  assert.equal(kickPlayer("7212", manager.playerId, bad.playerId).ok, true);

  const spoof = joinRoom(
    "7212",
    "Other",
    "sock-spoof",
    undefined,
    bad.playerId,
    "join",
    DEVICE_NEW,
  );
  assert.equal(spoof.ok, false);
  if (!spoof.ok) assert.equal(spoof.errorCode, "REMOVED_BY_MANAGER");
});

test("non-kicked player join and rejoin still works cleanly", () => {
  const manager = joinRoom("7213", "Mgr", "sock-mgr", undefined, undefined, "create", DEVICE_MGR);
  const guest = joinRoom("7213", "Guest", "sock-guest", undefined, undefined, "join", DEVICE_OK);
  assert.equal(manager.ok && guest.ok, true);
  if (!manager.ok || !guest.ok || manager.pending || guest.pending) return;

  const bad = joinRoom("7213", "Bad", "sock-bad", undefined, undefined, "join", DEVICE_BAD);
  assert.equal(bad.ok, true);
  if (!bad.ok || bad.pending) return;
  assert.equal(kickPlayer("7213", manager.playerId, bad.playerId).ok, true);

  const resumed = joinRoom(
    "7213",
    "Guest",
    "sock-guest-2",
    guest.sessionToken,
    undefined,
    "join",
    DEVICE_OK,
  );
  assert.equal(resumed.ok, true);
  if (!resumed.ok || resumed.pending) return;
  assert.equal(resumed.playerId, guest.playerId);

  const stranger = joinRoom("7213", "Nova", "sock-nova", undefined, undefined, "join", DEVICE_NEW);
  assert.equal(stranger.ok, true);
  if (!stranger.ok || !stranger.pending) return;
  const approved = approvePending("7213", manager.playerId, stranger.pendingId);
  assert.equal(approved.ok, true);
  if (!approved.ok || !approved.approved) return;
  assert.equal(approved.state.players.some((p) => p.name === "Nova"), true);
});

test("a different device waits, and approving a kicked device still fails", () => {
  const manager = joinRoom("7202", "Mgr", "sock-mgr", undefined, undefined, "create", DEVICE_MGR);
  const bad = joinRoom("7202", "Bad", "sock-bad", undefined, undefined, "join", DEVICE_BAD);
  assert.equal(manager.ok && bad.ok, true);
  if (!manager.ok || !bad.ok || manager.pending || bad.pending) return;
  assert.equal(kickPlayer("7202", manager.playerId, bad.playerId).ok, true);

  const stranger = joinRoom("7202", "Nova", "sock-nova", undefined, undefined, "join", DEVICE_NEW);
  assert.equal(stranger.ok, true);
  if (!stranger.ok || !stranger.pending) return;
  assert.equal(stranger.pendingId.length > 0, true);
  assert.equal(getRoom("7202")?.players.some((player) => player.name === "Nova"), false);

  const room = getRoom("7202");
  assert.ok(room);
  room.pending[0].deviceId = DEVICE_BAD;
  const approved = approvePending("7202", manager.playerId, stranger.pendingId);
  assert.equal(approved.ok, false);
  if (!approved.ok) assert.equal(approved.errorCode, "REMOVED_BY_MANAGER");
  assert.equal(getRoom("7202")?.players.some((player) => player.name === "Nova"), false);
  assert.equal(getRoom("7202")?.pending.length, 0);
});

test("the manager can approve a different person after a kick", () => {
  const manager = joinRoom("7203", "Mgr", "sock-mgr", undefined, undefined, "create", DEVICE_MGR);
  const bad = joinRoom("7203", "Bad", "sock-bad", undefined, undefined, "join", DEVICE_BAD);
  if (!manager.ok || !bad.ok || manager.pending || bad.pending) return;
  kickPlayer("7203", manager.playerId, bad.playerId);
  const stranger = joinRoom("7203", "Nova", "sock-nova", undefined, undefined, "join", DEVICE_NEW);
  if (!stranger.ok || !stranger.pending) {
    assert.fail("expected a pending join");
    return;
  }
  const approved = approvePending("7203", manager.playerId, stranger.pendingId);
  assert.equal(approved.ok, true);
  if (!approved.ok || !approved.approved) return;
  assert.equal(approved.state.players.some((player) => player.name === "Nova"), true);
  assert.equal(JSON.stringify(approved.state).includes(approved.sessionToken), false);
});

test("a locked room rejects a tokenless join", () => {
  const manager = joinRoom("7204", "Mgr", "sock-mgr", undefined, undefined, "create", DEVICE_MGR);
  if (!manager.ok || manager.pending) return;
  assert.equal(setRoomLocked("7204", manager.playerId, true).ok, true);
  const guest = joinRoom("7204", "Guest", "sock-guest", undefined, undefined, "join", DEVICE_NEW);
  assert.equal(guest.ok, false);
  if (!guest.ok) assert.equal(guest.errorCode, "ROOM_LOCKED");
});

test("kick identity is not the public player id", () => {
  const manager = joinRoom("7205", "Mgr", "sock-mgr", undefined, undefined, "create", DEVICE_MGR);
  const bad = joinRoom("7205", "Bad", "sock-bad", undefined, undefined, "join", DEVICE_BAD);
  if (!manager.ok || !bad.ok || manager.pending || bad.pending) return;
  kickPlayer("7205", manager.playerId, bad.playerId);
  const spoof = joinRoom(
    "7205",
    "Other",
    "sock-spoof",
    undefined,
    bad.playerId,
    "join",
    "device-other-9",
  );
  assert.equal(spoof.ok, false);
  if (!spoof.ok) assert.equal(spoof.errorCode, "REMOVED_BY_MANAGER");
});
