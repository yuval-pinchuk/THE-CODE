import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { io } from "socket.io-client";

const origin = "https://the-code-fs7y.onrender.com";
let server, url;
const clients = [];
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

before(async () => {
  const portProbe = createServer();
  portProbe.listen(0, "127.0.0.1");
  await once(portProbe, "listening");
  const { port } = portProbe.address();
  await new Promise((resolve) => portProbe.close(resolve));
  url = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ["dist/server/index.js"], {
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: "production",
      WEB_ORIGIN: "",
      RENDER_EXTERNAL_URL: origin,
      ALLOW_LOCALHOST_ORIGINS: "",
      ANDROID_EMULATOR_SMOKE: "",
      CAPACITOR_ANDROID_SCHEME: "",
    },
    stdio: ["ignore", "ignore", "inherit"],
  });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(url + "/health")).ok) return; } catch {}
    if (server.exitCode !== null) throw new Error("Test server exited");
    await delay(50);
  }
  throw new Error("Test server did not start");
});

after(async () => {
  for (const client of clients) client.disconnect();
  if (server && server.exitCode === null) {
    const exited = once(server, "exit");
    server.kill();
    await exited;
  }
});

function connect(transport = "websocket", requestOrigin) {
  const client = io(url, {
    transports: [transport], reconnection: false, timeout: 2000,
    extraHeaders: requestOrigin ? { Origin: requestOrigin } : {},
  });
  clients.push(client);
  return new Promise((resolve, reject) => {
    client.once("connect", () => resolve(client));
    client.once("connect_error", reject);
  });
}
function emit(client, event, payload = {}) {
  return client.timeout(3000).emitWithAck(event, payload);
}
async function join(client, roomCode, name, credentials = {}) {
  const result = await emit(client, "room:join", { roomCode, name, ...credentials });
  assert.equal(result.ok, true, result.error);
  assert.match(result.sessionToken, /^[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify(result.state).includes(result.sessionToken));
  return result;
}
async function event(client, name, predicate = () => true) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { client.off(name, listener); reject(new Error(name + " timeout")); }, 3000);
    function listener(value) {
      if (!predicate(value)) return;
      clearTimeout(timer); client.off(name, listener); resolve(value);
    }
    client.on(name, listener);
  });
}

test("production CORS allows deployed web and native; rejects untrusted origins", async () => {
  for (const transport of ["polling", "websocket"]) {
    for (const allowed of [origin, "https://localhost"]) {
      const client = await connect(transport, allowed);
      client.disconnect();
    }
    for (const denied of ["https://evil.example", "http://localhost:5173"]) {
      await assert.rejects(connect(transport, denied));
    }
  }
});

test("public ID cannot take over; token reconnects connected and disconnected seats", async () => {
  const a = await connect(), b = await connect(), attacker = await connect();
  const alice = await join(a, "7101", "Alice");
  const bob = await join(b, "7101", "Bob");
  assert.notEqual(alice.sessionToken, bob.sessionToken);
  assert.equal((await join(a, "7101", "Alice", { sessionToken: alice.sessionToken })).playerId, alice.playerId);
  assert.equal(bob.state.players.find(p => p.name === "Alice").id, alice.playerId);
  assert.ok(!JSON.stringify(bob.state).includes(alice.sessionToken));
  assert.equal((await emit(a, "game:start")).ok, true);
  const grid = [[1,2,3],[4,5,6],[7,8,9]];
  assert.equal((await emit(a, "game:setCode", { grid })).ok, true);
  assert.equal((await emit(b, "game:setCode", { grid: [[9,8,7],[6,5,4],[3,2,1]] })).ok, true);
  assert.equal((await join(a, "7101", "Alice", { sessionToken: alice.sessionToken })).state.phase, "playing");
  for (const credentials of [{ playerId: alice.playerId }, { sessionToken: alice.playerId }, { sessionToken: "a".repeat(64) }]) {
    const denied = await emit(attacker, "room:join", { roomCode: "7101", name: "Alice", ...credentials });
    assert.equal(denied.ok, false);
    assert.equal(denied.errorCode, "INVALID_SESSION");
  }
  const replacement = await connect();
  const replaced = event(a, "room:sessionReplaced");
  const recovered = await join(replacement, "7101", "Alice", { sessionToken: alice.sessionToken });
  await replaced;
  assert.equal(recovered.playerId, alice.playerId);
  assert.deepEqual(recovered.state.yourGrid, grid);
  assert.equal((await emit(a, "room:leave")).ok, false);
  const disconnected = event(b, "room:state", state => !state.players.find(p => p.id === alice.playerId)?.connected);
  replacement.disconnect();
  await disconnected;
  assert.equal((await emit(attacker, "room:join", { roomCode: "7101", name: "Mallory", playerId: alice.playerId })).ok, false);
  assert.equal((await emit(attacker, "room:join", { roomCode: "7101", name: "Alice" })).ok, false);
  const again = await join(attacker, "7101", "Alice", { sessionToken: alice.sessionToken });
  assert.deepEqual(again.state.yourGrid, grid);
  assert.equal(again.playerId, alice.playerId);
});

test("kicked session cannot rejoin and cannot act on old seat", async () => {
  const manager = await connect(), guest = await connect();
  await join(manager, "7102", "Manager");
  const g = await join(guest, "7102", "Guest");
  assert.equal((await emit(manager, "room:kick", { playerId: g.playerId })).ok, true);
  const denied = await emit(guest, "room:join", { roomCode: "7102", name: "New name", sessionToken: g.sessionToken });
  assert.equal(denied.errorCode, "REMOVED_BY_MANAGER");
  assert.equal((await emit(guest, "room:leave")).ok, false);
});

test("kicked device cannot rejoin under a new name, and approval cannot seat that device", async () => {
  const manager = await connect(), guest = await connect(), stranger = await connect();
  await join(manager, "7108", "Manager", { deviceId: "device-mgr-7108" });
  const g = await join(guest, "7108", "Bad", { deviceId: "device-bad-7108" });
  assert.equal((await emit(manager, "room:kick", { playerId: g.playerId })).ok, true);
  const renamed = await emit(guest, "room:join", {
    roomCode: "7108",
    name: "Bad3",
    intent: "join",
    deviceId: "device-bad-7108",
  });
  assert.equal(renamed.ok, false);
  assert.equal(renamed.errorCode, "REMOVED_BY_MANAGER");
  const listed = event(manager, "room:pending", (payload) => payload.pending?.length === 1);
  const queued = await emit(stranger, "room:join", {
    roomCode: "7108",
    name: "Nova",
    intent: "join",
    deviceId: "device-nova-7108",
  });
  assert.equal(queued.ok, true);
  assert.equal(queued.pending, true);
  assert.equal(queued.sessionToken, undefined);
  const list = await listed;
  const approved = event(stranger, "room:approved");
  assert.equal((await emit(manager, "room:approve", { pendingId: list.pending[0].id })).ok, true);
  const seat = await approved;
  assert.equal(seat.state.players.some((player) => player.name === "Nova"), true);
  assert.ok(!JSON.stringify(seat.state).includes(seat.sessionToken));
  const locked = await emit(manager, "room:setLocked", { locked: true });
  assert.equal(locked.ok, true);
  const outsider = await connect();
  const blocked = await emit(outsider, "room:join", {
    roomCode: "7108",
    name: "Late",
    intent: "join",
    deviceId: "device-late-7108",
  });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.errorCode, "ROOM_LOCKED");
});

test("same socket cannot create duplicate seats and switching removes old seat", async () => {
  const a = await connect(), b = await connect();
  const first = await join(a, "7103", "One");
  await join(b, "7103", "Two");
  assert.equal((await emit(a, "room:join", { roomCode: "7103", name: "Other" })).ok, false);
  const updated = event(b, "room:state", s => !s.players.some(p => p.id === first.playerId));
  await join(a, "7104", "One");
  await updated;
  const computer = await emit(a, "game:vsComputer", { name: "One", difficulty: "easy", turnSeconds: 0 });
  assert.equal(computer.ok, true);
  assert.match(computer.sessionToken, /^[a-f0-9]{64}$/);
  const resumed = await join(a, computer.state.code, "One", { sessionToken: computer.sessionToken });
  assert.equal(resumed.playerId, computer.playerId);
  const match = await emit(a, "match:find", { name: "One", players: 2, timeChoice: "quick" });
  assert.equal(match.ok, true);
  assert.match(match.sessionToken, /^[a-f0-9]{64}$/);
  const duplicate = await emit(a, "match:find", { name: "Other", players: 2, timeChoice: "quick" });
  assert.equal(duplicate.ok, true);
  assert.notEqual(duplicate.state.code, match.state.code);
});

test("assetlinks.json advertises the Android package and upload key", async () => {
  const res = await fetch(url + "/.well-known/assetlinks.json");
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") ?? "", /json/);
  const body = await res.json();
  assert.equal(body[0].target.package_name, "com.yuvalpinchuk.ninelock");
  assert.equal(body[0].target.namespace, "android_app");
  assert.ok(body[0].target.sha256_cert_fingerprints.includes(
    "AB:BD:A4:30:28:FA:86:E8:2D:7F:78:DC:34:ED:26:12:35:02:0B:A7:1C:F7:57:77:62:A1:CD:62:CF:54:CC:06",
  ));
  assert.deepEqual(body[0].relation, ["delegate_permission/common.handle_all_urls"]);
});

test("malformed join and game payloads do not stop the server", async () => {
  const client = await connect();
  for (const payload of [null, 1234, "bad", [], {}, { roomCode: 1234, name: "X" }, { roomCode: "7110", name: 1234 }]) {
    assert.equal((await emit(client, "room:join", payload)).ok, false);
    assert.equal((await emit(client, "game:vsComputer", payload)).ok, false);
  }
  assert.equal((await fetch(url + "/health")).ok, true);
});

async function approvalRoom(code) {
  const manager = await connect();
  const host = await connect();
  const bad = await connect();
  const managerSeat = await join(manager, code, "Manager", { deviceId: `device-mgr-${code}` });
  await join(host, code, "Host", { deviceId: `device-host-${code}` });
  const badSeat = await join(bad, code, "Bad", { deviceId: `device-bad-${code}` });
  assert.equal((await emit(manager, "room:kick", { playerId: badSeat.playerId })).ok, true);
  return { manager, host, managerSeat };
}

async function queueJoin(code, name) {
  const client = await connect();
  const queued = await emit(client, "room:join", {
    roomCode: code,
    name,
    intent: "join",
    deviceId: `device-${name}-${code}`,
  });
  assert.equal(queued.ok, true, queued.error);
  assert.equal(queued.pending, true);
  assert.equal(queued.sessionToken, undefined);
  return queued;
}

test("the 11th join request is denied and the queue stays at 10", async () => {
  const manager = await connect();
  const bad = await connect();
  await join(manager, "7111", "Manager", { deviceId: "device-mgr-7111" });
  const kicked = await join(bad, "7111", "Bad", { deviceId: "device-bad-7111" });
  assert.equal((await emit(manager, "room:kick", { playerId: kicked.playerId })).ok, true);

  const names = [];
  for (let i = 0; i < 9; i++) {
    const name = `P${i}`;
    await queueJoin("7111", name);
    names.push(name);
  }
  names.push("P9");
  const listed = event(manager, "room:pending", (payload) => payload.pending?.length === 10);
  await queueJoin("7111", "P9");
  const list = await listed;
  assert.deepEqual(list.pending.map((entry) => entry.name), names);
  for (const entry of list.pending) {
    assert.deepEqual(Object.keys(entry).sort(), ["id", "name"]);
  }

  const extra = await connect();
  let grew = false;
  function watch(payload) {
    if (payload.pending?.length > 10 || payload.pending?.some((entry) => entry.name === "Over")) grew = true;
  }
  manager.on("room:pending", watch);
  const denied = await emit(extra, "room:join", {
    roomCode: "7111",
    name: "Over",
    intent: "join",
    deviceId: "device-over-7111",
  });
  await delay(50);
  manager.off("room:pending", watch);
  assert.equal(denied.ok, false);
  assert.equal(denied.errorCode, "PENDING_FULL");
  assert.equal(denied.errorParams.max, 10);
  assert.match(denied.error, /Too many people are waiting to join \(max 10\)/);
  assert.equal(grew, false);
});

test("transferred and reconnected managers receive the full pending list", async () => {
  const handed = await approvalRoom("7112");
  const adaListed = event(handed.manager, "room:pending", (payload) => payload.pending?.length === 1);
  await queueJoin("7112", "Ada");
  await adaListed;
  const fullListed = event(handed.manager, "room:pending", (payload) => payload.pending?.length === 2);
  await queueJoin("7112", "Bea");
  const full = await fullListed;
  assert.deepEqual(full.pending.map((entry) => entry.name), ["Ada", "Bea"]);
  const toHost = event(handed.host, "room:pending", (payload) => payload.roomCode === "7112" && payload.pending?.length === 2);
  assert.equal((await emit(handed.manager, "room:leave")).ok, true);
  const hostList = await toHost;
  assert.deepEqual(hostList.pending, full.pending);
  assert.equal(JSON.stringify(hostList).includes(handed.managerSeat.sessionToken), false);
  assert.equal(JSON.stringify(hostList).includes("device-Ada-7112"), false);

  const dropped = await approvalRoom("7114");
  const droppedListed = event(dropped.manager, "room:pending", (payload) => payload.pending?.length === 2);
  await queueJoin("7114", "Ada");
  await queueJoin("7114", "Bea");
  const droppedFull = await droppedListed;
  const onDisconnect = event(
    dropped.host,
    "room:pending",
    (payload) => payload.roomCode === "7114" && payload.pending?.length === 2,
  );
  dropped.manager.disconnect();
  const disconnectedList = await onDisconnect;
  assert.deepEqual(disconnectedList.pending, droppedFull.pending);

  const restoredRoom = await approvalRoom("7113");
  const restoredListed = event(restoredRoom.manager, "room:pending", (payload) => payload.pending?.length === 2);
  await queueJoin("7113", "Ada");
  await queueJoin("7113", "Bea");
  const before = await restoredListed;
  const replacement = await connect();
  const restored = event(
    replacement,
    "room:pending",
    (payload) => payload.roomCode === "7113" && payload.pending?.length === 2,
  );
  const back = await join(replacement, "7113", "Manager", { sessionToken: restoredRoom.managerSeat.sessionToken });
  const list = await restored;
  assert.equal(back.playerId, restoredRoom.managerSeat.playerId);
  assert.deepEqual(list.pending, before.pending);
  assert.equal(JSON.stringify(list).includes(restoredRoom.managerSeat.sessionToken), false);
});
