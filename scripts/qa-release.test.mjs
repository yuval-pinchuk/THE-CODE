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
  assert.equal(denied.errorCode, "INVALID_SESSION");
  assert.equal((await emit(guest, "room:leave")).ok, false);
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

test("malformed join and game payloads do not stop the server", async () => {
  const client = await connect();
  for (const payload of [null, 1234, "bad", [], {}, { roomCode: 1234, name: "X" }, { roomCode: "7110", name: 1234 }]) {
    assert.equal((await emit(client, "room:join", payload)).ok, false);
    assert.equal((await emit(client, "game:vsComputer", payload)).ok, false);
    assert.equal((await emit(client, "room:setLocked", payload)).ok, false);
    assert.equal((await emit(client, "room:approve", payload)).ok, false);
    assert.equal((await emit(client, "room:deny", payload)).ok, false);
    assert.equal((await emit(client, "room:resumePending", payload)).ok, false);
  }
  assert.equal((await fetch(url + "/health")).ok, true);
});

function watchBroadcasts(client, bucket) {
  client.on("room:state", (value) => bucket.push(value));
  client.on("room:pending", (value) => bucket.push(value));
}

test("kick holds a new name for approval and never broadcasts session tokens", async () => {
  const manager = await connect();
  const friend = await connect();
  const victim = await connect();
  const stranger = await connect();
  const broadcasts = [];
  for (const client of [manager, friend, victim, stranger]) watchBroadcasts(client, broadcasts);

  const mgr = await join(manager, "7301", "Manager");
  const pal = await join(friend, "7301", "Friend");
  const bad = await join(victim, "7301", "Bad");
  assert.equal((await emit(manager, "room:kick", { playerId: bad.playerId })).ok, true);

  const resumed = await join(friend, "7301", "Friend", { sessionToken: pal.sessionToken });
  assert.equal(resumed.playerId, pal.playerId);
  assert.equal(resumed.state.approvalRequired, true);
  assert.equal(resumed.state.players.some((player) => player.name === "Bad"), false);

  let strangerStates = 0;
  stranger.on("room:state", () => { strangerStates += 1; });
  const pendingNotice = event(manager, "room:pending", (payload) =>
    payload.pending.some((entry) => entry.name === "Newcomer"));
  const request = await emit(stranger, "room:join", { roomCode: "7301", name: "Newcomer" });
  assert.equal(request.ok, true);
  assert.equal(request.pending, true);
  assert.equal(request.sessionToken, undefined);
  assert.equal(request.playerId, undefined);
  assert.equal(request.state, undefined);
  const notice = await pendingNotice;
  assert.equal(strangerStates, 0);
  for (const entry of notice.pending) {
    assert.deepEqual(Object.keys(entry).sort(), ["id", "name"]);
  }

  const stillOut = await join(manager, "7301", "Manager", { sessionToken: mgr.sessionToken });
  assert.equal(stillOut.state.players.some((player) => player.name === "Newcomer"), false);
  assert.equal((await emit(friend, "room:approve", { pendingId: request.pendingId })).ok, false);
  assert.equal((await emit(friend, "room:deny", { pendingId: request.pendingId })).ok, false);
  assert.equal((await emit(friend, "room:setLocked", { locked: true })).ok, false);
  for (const payload of [null, {}, { pendingId: 4 }, { pendingId: "" }]) {
    assert.equal((await emit(manager, "room:approve", payload)).ok, false);
    assert.equal((await emit(manager, "room:deny", payload)).ok, false);
  }
  const stillPending = await join(manager, "7301", "Manager", { sessionToken: mgr.sessionToken });
  assert.equal(stillPending.state.locked, false);
  assert.equal(stillPending.state.players.some((player) => player.name === "Newcomer"), false);
  assert.equal((await fetch(url + "/health")).ok, true);

  const denied = event(stranger, "room:denied");
  assert.equal((await emit(manager, "room:deny", { pendingId: request.pendingId })).ok, true);
  const denial = await denied;
  assert.equal(denial.state, undefined);
  assert.equal(JSON.stringify(denial).includes("sessionToken"), false);
  const afterDeny = await join(manager, "7301", "Manager", { sessionToken: mgr.sessionToken });
  assert.equal(afterDeny.state.players.some((player) => player.name === "Newcomer"), false);

  const againNotice = event(manager, "room:pending", (payload) =>
    payload.pending.some((entry) => entry.name === "Other"));
  const again = await emit(stranger, "room:join", { roomCode: "7301", name: "Other" });
  assert.equal(again.ok, true);
  assert.equal(again.pending, true);
  assert.equal(again.state, undefined);
  await againNotice;

  let friendSawCredential = false;
  friend.on("room:approved", () => { friendSawCredential = true; });
  const approved = event(stranger, "room:approved");
  const visible = event(friend, "room:state", (state) => state.players.some((player) => player.name === "Other"));
  const approveAck = await emit(manager, "room:approve", { pendingId: again.pendingId });
  const seat = await approved;
  const friendView = await visible;
  assert.equal(approveAck.ok, true);
  assert.equal(approveAck.sessionToken, undefined);
  assert.equal(friendSawCredential, false);
  assert.match(seat.sessionToken, /^[a-f0-9]{64}$/);
  assert.equal(seat.state.players.some((player) => player.name === "Other"), true);
  assert.equal(seat.state.yourGrid, null);
  assert.equal(JSON.stringify(seat.state).includes(seat.sessionToken), false);
  assert.equal(JSON.stringify(approveAck).includes(seat.sessionToken), false);
  assert.equal(JSON.stringify(friendView).includes(seat.sessionToken), false);

  const tokens = [mgr.sessionToken, pal.sessionToken, bad.sessionToken, seat.sessionToken];
  const blob = JSON.stringify(broadcasts);
  for (const token of tokens) {
    assert.equal(blob.includes(token), false);
  }
});

test("cancelled or disconnected pending join is not seated", async () => {
  const manager = await connect();
  const guest = await connect();
  const mgr = await join(manager, "7303", "Manager");
  const g = await join(guest, "7303", "Guest");
  assert.equal((await emit(manager, "room:kick", { playerId: g.playerId })).ok, true);

  const stranger = await connect();
  const waiting = event(manager, "room:pending", (payload) => payload.pending.some((entry) => entry.name === "Newbie"));
  const request = await emit(stranger, "room:join", { roomCode: "7303", name: "Newbie" });
  assert.equal(request.pending, true);
  await waiting;
  const cleared = event(manager, "room:pending", (payload) => !payload.pending.some((entry) => entry.name === "Newbie"));
  assert.equal((await emit(stranger, "room:cancelPending", null)).ok, true);
  await cleared;
  assert.equal((await emit(stranger, "room:cancelPending", {})).ok, true);
  assert.equal((await emit(manager, "room:approve", { pendingId: request.pendingId })).ok, false);
  const afterCancel = await join(manager, "7303", "Manager", { sessionToken: mgr.sessionToken });
  assert.equal(afterCancel.state.players.some((player) => player.name === "Newbie"), false);

  const again = event(manager, "room:pending", (payload) => payload.pending.some((entry) => entry.name === "Returner"));
  const second = await emit(stranger, "room:join", { roomCode: "7303", name: "Returner" });
  assert.equal(second.pending, true);
  await again;
  const dropped = event(manager, "room:pending", (payload) => !payload.pending.some((entry) => entry.name === "Returner"));
  stranger.disconnect();
  await dropped;
  assert.equal((await emit(manager, "room:approve", { pendingId: second.pendingId })).ok, false);
  const afterDrop = await join(manager, "7303", "Manager", { sessionToken: mgr.sessionToken });
  assert.equal(afterDrop.state.players.some((player) => player.name === "Returner"), false);
  assert.equal((await fetch(url + "/health")).ok, true);

  const restoredNotice = event(manager, "room:pending", (payload) =>
    payload.pending.some((entry) => entry.name === "Returner"));
  const restoredSocket = await connect();
  const restored = await emit(restoredSocket, "room:resumePending", { roomCode: "7303", name: "Returner" });
  assert.equal(restored.ok, true);
  assert.equal(restored.pending, true);
  assert.equal(restored.sessionToken, undefined);
  assert.equal(restored.state, undefined);
  await restoredNotice;
  const stillWaiting = await join(manager, "7303", "Manager", { sessionToken: mgr.sessionToken });
  assert.equal(stillWaiting.state.players.some((player) => player.name === "Returner"), false);
  assert.equal((await emit(manager, "room:approve", { pendingId: second.pendingId })).ok, false);

  const expired = event(restoredSocket, "room:pendingExpired");
  assert.equal((await emit(manager, "room:leave")).ok, true);
  await expired;
  const gone = await emit(restoredSocket, "room:resumePending", { roomCode: "7303", name: "Returner" });
  assert.equal(gone.ok, false);
  assert.equal(gone.errorCode, "PENDING_EXPIRED");
  assert.equal(gone.playerId, undefined);
  assert.equal(gone.sessionToken, undefined);
  const fresh = await connect();
  const created = await join(fresh, "7303", "Only");
  assert.equal(created.state.players.length, 1);
  assert.equal(created.state.players[0].name, "Only");
});

test("locked room rejects a tokenless join and still accepts a valid session", async () => {
  const manager = await connect();
  const guest = await connect();
  const stranger = await connect();
  const pendingNames = [];
  manager.on("room:pending", (payload) => pendingNames.push(payload.pending.map((entry) => entry.name)));
  const host = await join(manager, "7302", "Host");
  const pal = await join(guest, "7302", "Pal");
  assert.equal(host.state.locked, false);
  assert.equal(host.state.approvalRequired, false);

  assert.equal((await emit(guest, "room:setLocked", { locked: true })).ok, false);
  const unlocked = await join(guest, "7302", "Pal", { sessionToken: pal.sessionToken });
  assert.equal(unlocked.state.locked, false);
  const walker = await join(stranger, "7302", "Walker");
  assert.equal((await emit(manager, "room:kick", { playerId: walker.playerId })).ok, true);

  const lockedState = event(guest, "room:state", (state) => state.locked === true);
  assert.equal((await emit(manager, "room:setLocked", { locked: true })).ok, true);
  await lockedState;

  const blocked = await emit(stranger, "room:join", { roomCode: "7302", name: "Walker2" });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.errorCode, "ROOM_LOCKED");
  assert.equal(blocked.pending, undefined);
  assert.equal(blocked.sessionToken, undefined);
  const blockedAgain = await emit(stranger, "room:join", { roomCode: "7302", name: "Walker3" });
  assert.equal(blockedAgain.errorCode, "ROOM_LOCKED");
  await delay(200);
  assert.ok(pendingNames.every((names) => !names.includes("Walker2") && !names.includes("Walker3")));

  const back = await join(guest, "7302", "Pal", { sessionToken: pal.sessionToken });
  assert.equal(back.playerId, pal.playerId);
  assert.equal(back.state.locked, true);
  for (const payload of [null, {}, { locked: "yes" }, { locked: 1 }, []]) {
    assert.equal((await emit(manager, "room:setLocked", payload)).ok, false);
  }
  const still = await join(manager, "7302", "Host", { sessionToken: host.sessionToken });
  assert.equal(still.playerId, host.playerId);
  assert.equal(still.state.locked, true);
  assert.equal(still.state.players.some((player) => player.name === "Walker2" || player.name === "Walker3"), false);
  assert.equal((await fetch(url + "/health")).ok, true);
});

async function reservePort() {
  const portProbe = createServer();
  portProbe.listen(0, "127.0.0.1");
  await once(portProbe, "listening");
  const address = portProbe.address();
  const port = typeof address === "object" && address ? address.port : 0;
  await new Promise((resolve) => portProbe.close(resolve));
  return port;
}

function spawnProd(port, extra, dropOrigins) {
  const env = { ...process.env, PORT: String(port), NODE_ENV: "production", ...extra };
  if (dropOrigins) {
    delete env.WEB_ORIGIN;
    delete env.RENDER_EXTERNAL_URL;
  }
  const child = spawn(process.execPath, ["dist/server/index.js"], {
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let logs = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk) => { logs += chunk; });
  child.stderr.on("data", (chunk) => { logs += chunk; });
  return { child, url: `http://127.0.0.1:${port}`, logs: () => logs, exited: once(child, "exit") };
}

async function stopChild(child) {
  if (!child || child.exitCode !== null) return;
  const exited = once(child, "exit");
  child.kill();
  await exited;
}

test("production starts with RENDER_EXTERNAL_URL alone and exits when neither origin is set", async () => {
  const missingPort = await reservePort();
  const missing = spawnProd(missingPort, {}, true);
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      missing.child.kill();
      reject(new Error("production server without an origin stayed up\n" + missing.logs()));
    }, 4000);
  });
  const [code] = await Promise.race([missing.exited, timeout]);
  clearTimeout(timer);
  assert.equal(code, 1);
  assert.match(missing.logs(), /Refusing to start/);
  assert.match(missing.logs(), /WEB_ORIGIN/);
  assert.match(missing.logs(), /RENDER_EXTERNAL_URL/);

  const originOnly = "https://render-only.example";
  const live = spawnProd(await reservePort(), { WEB_ORIGIN: "", RENDER_EXTERNAL_URL: originOnly }, false);
  try {
    for (let i = 0; i < 100; i++) {
      if (live.child.exitCode !== null) {
        throw new Error("RENDER_EXTERNAL_URL server exited\n" + live.logs());
      }
      try {
        if ((await fetch(live.url + "/health")).ok) break;
      } catch {}
      if (i === 99) throw new Error("RENDER_EXTERNAL_URL server did not start\n" + live.logs());
      await delay(50);
    }
    const allowed = io(live.url, {
      transports: ["websocket"],
      reconnection: false,
      timeout: 2000,
      extraHeaders: { Origin: originOnly },
    });
    clients.push(allowed);
    await new Promise((resolve, reject) => {
      allowed.once("connect", resolve);
      allowed.once("connect_error", reject);
    });
    allowed.disconnect();
    const evil = io(live.url, {
      transports: ["websocket"],
      reconnection: false,
      timeout: 2000,
      extraHeaders: { Origin: "https://evil.example" },
    });
    clients.push(evil);
    await assert.rejects(new Promise((resolve, reject) => {
      evil.once("connect", resolve);
      evil.once("connect_error", reject);
    }));
    evil.disconnect();
    assert.equal(live.child.exitCode, null);
  } finally {
    await stopChild(live.child);
  }
});
