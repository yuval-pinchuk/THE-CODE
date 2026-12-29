/**
 * Room invite after a socket reconnect.
 * A retired socket's disconnect must not clear the sender's room mapping,
 * and the invite check trusts the sender's seat in the room.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { io, type Socket } from "socket.io-client";

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function freePort(): Promise<number> {
  const probe = createServer();
  probe.listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address() as { port: number };
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

let server: ReturnType<typeof spawn> | null = null;
let base = "";
let tmpDir = "";
const sockets: Socket[] = [];

async function api(
  pathname: string,
  token: string | null,
  body?: unknown,
  method = "POST",
): Promise<{ status: number; data: Record<string, any> }> {
  const res = await fetch(base + pathname, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: (await res.json().catch(() => ({}))) as Record<string, any> };
}

async function connect(): Promise<Socket> {
  const socket = io(base, { transports: ["websocket"], forceNew: true, reconnection: false });
  sockets.push(socket);
  await once(socket, "connect");
  return socket;
}

function emit(socket: Socket, event: string, payload: unknown): Promise<any> {
  return new Promise((resolve) => socket.emit(event, payload, (ack: unknown) => resolve(ack)));
}

async function makeUser(handle: string): Promise<{ token: string; userId: string }> {
  const boot = await api("/api/account/bootstrap", null, { displayName: handle });
  assert.equal(boot.status, 200);
  const token = String(boot.data.deviceToken);
  const set = await api("/api/account/handle", token, { handle }, "PUT");
  assert.equal(set.status, 200);
  return { token, userId: String(boot.data.userId) };
}

async function befriend(a: { token: string; userId: string }, b: { token: string }) {
  assert.equal((await api("/api/friends/request", a.token, { userId: b.userId })).status, 200);
  const list = await api("/api/friends", b.token, undefined, "GET");
  const incoming = (list.data.incoming as Array<{ userId: string; friendshipId: string }>).find(
    (row) => row.userId === a.userId,
  );
  assert.ok(incoming);
  assert.equal((await api(`/api/friends/${incoming.friendshipId}/accept`, b.token, {})).status, 200);
}

describe("room invite after socket reconnect", { concurrency: false }, () => {
  before(async () => {
    const port = await freePort();
    base = `http://127.0.0.1:${port}`;
    tmpDir = mkdtempSync(path.join(os.tmpdir(), "nine-lock-invite-reconnect-"));
    server = spawn(process.execPath, ["dist/server/index.js"], {
      env: {
        ...process.env,
        PORT: String(port),
        SQLITE_DB_PATH: path.join(tmpDir, "social.sqlite"),
        ALLOW_LOCALHOST_ORIGINS: "1",
      },
      stdio: ["ignore", "ignore", "inherit"],
    });
    for (let i = 0; i < 100; i += 1) {
      try {
        if ((await fetch(`${base}/health`)).ok) return;
      } catch {
        /* not up yet */
      }
      if (server.exitCode !== null) throw new Error("Test server exited");
      await delay(50);
    }
    throw new Error("Test server did not start");
  });

  after(async () => {
    for (const socket of sockets) socket.close();
    if (server && server.exitCode === null) {
      const exited = once(server, "exit");
      server.kill();
      await exited;
    }
    if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
  });

  test("invite still works after a retired socket disconnects, and a non-seated user gets 403", async () => {
    const a = await makeUser("invite_host");
    const b = await makeUser("invite_friend");
    const c = await makeUser("invite_other");
    await befriend(a, b);
    await befriend(a, c);
    await befriend(b, c);

    const first = await connect();
    assert.equal((await emit(first, "social:auth", { deviceToken: a.token })).ok, true);
    const created = await emit(first, "room:join", { intent: "create", name: "invite_host", roomCode: "" });
    assert.equal(created.ok, true);
    const roomCode = String(created.state.code);
    await emit(first, "presence:room", { inRoom: true, roomCode });

    const invite = (token: string, recipientId: string) =>
      api("/api/invites", token, { roomCode, recipientId });

    assert.equal((await invite(a.token, b.userId)).status, 201);

    // Reconnect: a newer socket authenticates and re-takes the seat while the old one is still open.
    const second = await connect();
    assert.equal((await emit(second, "social:auth", { deviceToken: a.token })).ok, true);
    const rejoined = await emit(second, "room:join", {
      intent: "join",
      name: "invite_host",
      roomCode,
      sessionToken: created.sessionToken,
      playerId: created.playerId,
    });
    assert.equal(rejoined.ok, true);

    // The retired socket disconnects afterwards. The sender is still seated on `second`.
    first.close();
    await delay(500);
    assert.equal(second.connected, true);
    const afterRetire = await invite(a.token, b.userId);
    assert.equal(afterRetire.status, 200, JSON.stringify(afterRetire.data));

    // Current socket down: the seat is kept during the reconnect grace, HTTP still works.
    second.close();
    await delay(500);
    assert.equal((await api("/api/friends", a.token, undefined, "GET")).status, 200);
    const whileDown = await invite(a.token, b.userId);
    assert.equal(whileDown.status, 200, JSON.stringify(whileDown.data));

    // A friend who is online but not seated in the room cannot invite into it.
    const outsider = await connect();
    assert.equal((await emit(outsider, "social:auth", { deviceToken: b.token })).ok, true);
    const denied = await invite(b.token, c.userId);
    assert.equal(denied.status, 403);
    assert.equal(denied.data.code, "not_in_lobby");

    // Once seated, the same user can invite; after leaving, they cannot.
    const third = await connect();
    assert.equal((await emit(third, "social:auth", { deviceToken: a.token })).ok, true);
    const back = await emit(third, "room:join", {
      intent: "join",
      name: "invite_host",
      roomCode,
      sessionToken: created.sessionToken,
      playerId: created.playerId,
    });
    assert.equal(back.ok, true);
    const joined = await emit(outsider, "room:join", { intent: "join", name: "invite_friend", roomCode });
    assert.equal(joined.ok, true, JSON.stringify(joined));
    assert.equal((await invite(b.token, c.userId)).status, 201);
    await emit(outsider, "room:leave", {});
    const left = await invite(b.token, c.userId);
    assert.equal(left.status, 403);
    assert.equal(left.data.code, "not_in_lobby");
  });
});
