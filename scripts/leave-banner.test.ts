import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import { createElement, useState } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { Window } from "happy-dom";
import { io, type Socket } from "socket.io-client";
import LeaveBanner from "../client/src/components/LeaveBanner.tsx";
import {
  broadcastStates,
  clearRoomsForTests,
  getRoom,
  joinRoom,
  leaveRoom,
} from "../server/rooms.ts";
import { noticesForTransition } from "../shared/leaveNotice.ts";
import { leaveBannerText, type Grid, type PublicRoomState, type RoomNotice } from "../shared/types.ts";

const repoRoot = path.join(import.meta.dirname, "..");
const short = (name: string) => leaveBannerText(name, false);
const long = (name: string) => leaveBannerText(name, true);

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

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function player(
  id: string,
  name: string,
  connected = true,
): PublicRoomState["players"][number] {
  return {
    id,
    name,
    connected,
    hasCode: false,
    hasSolved: false,
    wantsRestart: false,
    isManager: false,
    isBot: false,
  };
}

function snapshot(
  phase: PublicRoomState["phase"],
  players: PublicRoomState["players"],
  notices?: RoomNotice[],
): PublicRoomState {
  return {
    code: "5600",
    phase,
    roundId: phase === "lobby" ? null : "round-1",
    players,
    turnPlayerId: null,
    history: [],
    assignments: [],
    yourTargetId: null,
    yourTargetName: null,
    yourSeat: "playing",
    celebration: null,
    unsolvedCount: players.length,
    yourGrid: null,
    playerLockedBoards: {},
    paused: false,
    message: null,
    vsComputer: false,
    difficulty: null,
    turnLimitSeconds: 0,
    turnDeadline: null,
    ghostTargets: [],
    matchmade: false,
    targetPlayers: null,
    notices,
  };
}

function bannerTexts(states: PublicRoomState[], stripNotices: boolean): string[] {
  let prev: PublicRoomState | null = null;
  const seen = new Set<string>();
  const texts: string[] = [];
  for (const original of states) {
    const state = stripNotices ? { ...original, notices: undefined } : original;
    for (const notice of noticesForTransition(prev, state)) {
      if (seen.has(notice.id)) continue;
      seen.add(notice.id);
      texts.push(notice.text);
    }
    prev = state;
  }
  return texts;
}

describe("leave notices from roster changes", () => {
  const dana = player("dana", "Dana");
  const eve = player("eve", "Eve");
  const noa = player("noa", "Noa");

  test("a lobby leave is announced even when the snapshot has no notices", () => {
    const texts = noticesForTransition(
      snapshot("lobby", [dana, eve, noa]),
      snapshot("lobby", [dana, noa]),
    ).map((notice) => notice.text);
    assert.deepEqual(texts, [short("Eve")]);
  });

  test("a temporary disconnect does not announce a leave", () => {
    const away = player("eve", "Eve", false);
    const texts = noticesForTransition(
      snapshot("lobby", [dana, eve]),
      snapshot("lobby", [dana, away]),
    );
    assert.deepEqual(texts, []);
  });

  test("an in-game leave stays a short banner, and the last opponent explains the return", () => {
    const mid = noticesForTransition(
      snapshot("playing", [dana, eve, noa]),
      snapshot("playing", [dana, noa]),
    );
    assert.deepEqual(mid.map((notice) => notice.text), [short("Eve")]);
    const ended = noticesForTransition(
      snapshot("playing", [dana, noa]),
      snapshot("lobby", [dana]),
    );
    assert.deepEqual(ended.map((notice) => notice.text), [long("Noa")]);
  });

  test("a server notice is not shown twice", () => {
    const server = [{ id: "server-1", text: short("Eve") }];
    const texts = noticesForTransition(
      snapshot("lobby", [dana, eve]),
      snapshot("lobby", [dana], server),
    );
    assert.deepEqual(texts, server);
  });

  test("an empty notice list does not invent a leave", () => {
    const texts = noticesForTransition(
      snapshot("lobby", [dana, eve]),
      snapshot("lobby", [dana], []),
    );
    assert.deepEqual(texts, []);
  });

  test("the same player leaving again gets a new banner id", () => {
    const first = noticesForTransition(
      snapshot("lobby", [dana, eve]),
      snapshot("lobby", [dana]),
    );
    const second = noticesForTransition(
      snapshot("lobby", [dana, eve]),
      snapshot("lobby", [dana]),
    );
    assert.equal(first[0]?.text, short("Eve"));
    assert.equal(second[0]?.text, short("Eve"));
    assert.notEqual(first[0]?.id, second[0]?.id);
  });

  test("a leave that lands in the lobby with two players left stays short", () => {
    const texts = noticesForTransition(
      snapshot("playing", [dana, eve, noa]),
      snapshot("lobby", [dana, eve]),
    ).map((notice) => notice.text);
    assert.deepEqual(texts, [short("Noa")]);
  });

  test("switching rooms does not announce the previous roster", () => {
    const next = snapshot("lobby", [dana]);
    next.code = "5601";
    assert.deepEqual(noticesForTransition(snapshot("lobby", [dana, eve]), next), []);
  });
});

describe("leave banner rendering", () => {
  test("the banner stays visible when the next snapshot drops notices", async () => {
    const win = new Window({ url: "http://localhost/" });
    const previousWindow = globalThis.window;
    const previousDocument = globalThis.document;
    const previousHTMLElement = globalThis.HTMLElement;
    const previousNode = globalThis.Node;
    globalThis.window = win as unknown as Window & typeof globalThis.window;
    globalThis.document = win.document as unknown as Document;
    globalThis.HTMLElement = win.HTMLElement as unknown as typeof HTMLElement;
    globalThis.Node = win.Node as unknown as typeof Node;
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    try {
      const host = win.document.createElement("div");
      win.document.body.appendChild(host);
      const root = createRoot(host);
      const notice = noticesForTransition(
        snapshot("lobby", [player("dana", "Dana"), player("eve", "Eve")]),
        snapshot("lobby", [player("dana", "Dana")]),
      );
      function Harness({ notices }: { notices: RoomNotice[] }) {
        const [items, setItems] = useState(notices);
        return createElement(
          "div",
          null,
          createElement(LeaveBanner, { notices: items }),
          createElement("button", { type: "button", onClick: () => setItems([]) }, "clear"),
        );
      }
      await act(async () => {
        root.render(createElement(Harness, { notices: notice }));
      });
      assert.match(host.textContent ?? "", /Eve left the room/);
      const button = host.querySelector("button");
      assert.ok(button);
      await act(async () => {
        button.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
      });
      assert.match(host.textContent ?? "", /Eve left the room/);
      await act(async () => {
        root.unmount();
      });
    } finally {
      globalThis.window = previousWindow;
      globalThis.document = previousDocument;
      globalThis.HTMLElement = previousHTMLElement;
      globalThis.Node = previousNode;
      await win.happyDOM.close();
    }
  });

  test("the slide-in animation is not required for the card to be visible", () => {
    const css = readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8");
    const cardAt = css.indexOf(".leave-banner-card {");
    const card = css.slice(cardAt, css.indexOf("}", cardAt));
    assert.match(card, /opacity:\s*1/);
    const motion = css.slice(css.indexOf(".leave-banner.in"), css.indexOf("@keyframes leave-banner-in"));
    assert.match(motion, /animation:\s*leave-banner-in/);
    assert.doesNotMatch(motion, /\bboth\b/);
    const app = readFileSync(path.join(repoRoot, "client/src/App.tsx"), "utf8");
    assert.match(app, /noticesForTransition/);
    assert.match(app, /<LeaveBanner notices=\{leaveNotices\}/);
  });
});

describe("a returning player does not see their own leave banner", () => {
  beforeEach(() => {
    clearRoomsForTests();
  });

  test("rejoin within the notice window hides that player's own leave from them only", () => {
    const dana = joinRoom("5620", "Dana", "sock-dana");
    const eve = joinRoom("5620", "Eve", "sock-eve");
    assert.equal(dana.ok && eve.ok, true);
    if (!dana.ok || !eve.ok) return;

    const left = leaveRoom("5620", dana.playerId);
    assert.equal(left.ok, true);
    if (!left.ok) return;
    assert.equal(
      left.states.get(eve.playerId)?.notices?.some((notice) => notice.text === short("Dana")),
      true,
    );

    const again = joinRoom("5620", "Dana", "sock-dana-2");
    assert.equal(again.ok, true);
    if (!again.ok) return;
    assert.equal(
      again.state.notices?.some((notice) => notice.text === short("Dana")),
      false,
    );

    const room = getRoom("5620");
    assert.ok(room);
    const views = broadcastStates(room);
    assert.equal(
      views.get(eve.playerId)?.notices?.some((notice) => notice.text === short("Dana")),
      true,
    );
    assert.equal(
      views.get(again.playerId)?.notices?.some((notice) => notice.text === short("Dana")),
      false,
    );

    const eveLeft = leaveRoom("5620", eve.playerId);
    assert.equal(eveLeft.ok, true);
    if (!eveLeft.ok) return;
    const danaView = eveLeft.states.get(again.playerId);
    assert.equal(danaView?.notices?.some((notice) => notice.text === short("Eve")), true);
    assert.equal(danaView?.notices?.some((notice) => notice.text === short("Dana")), false);
  });
});

describe("leave banners over socket clients", { concurrency: false }, () => {
  let server: ChildProcess;
  let url: string;
  const clients: Socket[] = [];

  before(async () => {
    const dist = path.join(repoRoot, "dist/server/index.js");
    if (!existsSync(dist)) {
      throw new Error("dist/server/index.js is missing. Run npm run build:server before npm run test:qa.");
    }
    const built = statSync(dist).mtimeMs;
    const stale = ["server/index.ts", "server/rooms.ts", "shared/types.ts"].filter(
      (file) => statSync(path.join(repoRoot, file)).mtimeMs > built,
    );
    if (stale.length > 0) {
      throw new Error(
        `${stale.join(", ")} is newer than dist/server/index.js. Run npm run build:server before npm run test:qa.`,
      );
    }
    const probe = createServer();
    probe.listen(0, "127.0.0.1");
    await once(probe, "listening");
    const address = probe.address();
    if (!address || typeof address === "string") throw new Error("No port");
    await new Promise((resolve) => probe.close(resolve));
    url = `http://127.0.0.1:${address.port}`;
    server = spawn(process.execPath, [path.join(repoRoot, "dist/server/index.js")], {
      cwd: repoRoot,
      env: {
        ...process.env,
        PORT: String(address.port),
        NODE_ENV: "test",
        WEB_ORIGIN: "",
        RENDER_EXTERNAL_URL: "https://the-code-fs7y.onrender.com",
        ALLOW_LOCALHOST_ORIGINS: "1",
        RECONNECT_GRACE_MS: "120",
      },
      stdio: ["ignore", "ignore", "inherit"],
    });
    for (let i = 0; i < 100; i += 1) {
      try {
        if ((await fetch(`${url}/health`)).ok) return;
      } catch { /* not up yet */ }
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

  function connect(): Promise<Socket> {
    const client = io(url, { transports: ["websocket"], reconnection: false, timeout: 4000 });
    clients.push(client);
    return new Promise((resolve, reject) => {
      client.once("connect", () => resolve(client));
      client.once("connect_error", reject);
    });
  }

  function emit(client: Socket, event: string, payload: unknown = {}) {
    return client.timeout(4000).emitWithAck(event, payload) as Promise<{
      ok: boolean;
      error?: string;
      playerId?: string;
    }>;
  }

  function watch(client: Socket): PublicRoomState[] {
    const states: PublicRoomState[] = [];
    client.on("room:state", (state: PublicRoomState) => states.push(state));
    return states;
  }

  async function until(label: string, predicate: () => boolean) {
    const start = Date.now();
    while (Date.now() - start < 2000) {
      if (predicate()) return;
      await delay(20);
    }
    throw new Error(`timed out waiting for ${label}`);
  }

  async function join(client: Socket, roomCode: string, name: string) {
    const result = await emit(client, "room:join", { roomCode, name });
    assert.equal(result.ok, true, result.error);
    return result;
  }

  function assertBanners(states: PublicRoomState[], expected: string[]) {
    assert.deepEqual(bannerTexts(states, false), expected);
    assert.deepEqual(bannerTexts(states, true), expected);
  }

  test("lobby leave, in-game leave, and kick reach the other players", async () => {
    const dana = await connect();
    const eve = await connect();
    const noa = await connect();
    const danaStates = watch(dana);
    const noaStates = watch(noa);
    await join(dana, "5610", "Dana");
    await join(eve, "5610", "Eve");
    await join(noa, "5610", "Noa");
    assert.equal((await emit(eve, "room:leave")).ok, true);
    // The first roster snapshot also has no Eve, so wait for the leave text itself.
    await until(
      "lobby leave",
      () =>
        bannerTexts(danaStates, false).includes(short("Eve")) &&
        bannerTexts(noaStates, false).includes(short("Eve")),
    );
    assertBanners(danaStates, [short("Eve")]);
    assertBanners(noaStates, [short("Eve")]);

    const host = await connect();
    const mid = await connect();
    const last = await connect();
    const hostStates = watch(host);
    const lastStates = watch(last);
    await join(host, "5611", "Dana");
    await join(mid, "5611", "Eve");
    await join(last, "5611", "Noa");
    assert.equal((await emit(host, "game:start")).ok, true);
    assert.equal((await emit(host, "game:setCode", { grid })).ok, true);
    assert.equal((await emit(mid, "game:setCode", { grid: other })).ok, true);
    assert.equal((await emit(last, "game:setCode", { grid: third })).ok, true);
    await until("playing", () => hostStates.some((state) => state.phase === "playing"));
    assert.equal((await emit(mid, "room:leave")).ok, true);
    await until("eve left game", () => hostStates.some((state) => state.phase === "playing" && !state.players.some((p) => p.name === "Eve")));
    assertBanners(hostStates, [short("Eve")]);
    assertBanners(lastStates, [short("Eve")]);
    assert.equal((await emit(last, "room:leave")).ok, true);
    // Host's first snapshot is already a one-player lobby. Wait for both leave texts.
    await until("back to lobby", () => {
      const texts = bannerTexts(hostStates, false);
      return texts.includes(short("Eve")) && texts.includes(long("Noa"));
    });
    assertBanners(hostStates, [short("Eve"), long("Noa")]);

    const kicker = await connect();
    const kicked = await connect();
    const watcher = await connect();
    const kickerStates = watch(kicker);
    const watcherStates = watch(watcher);
    await join(kicker, "5612", "Dana");
    const guest = await join(kicked, "5612", "Eve");
    await join(watcher, "5612", "Noa");
    assert.equal((await emit(kicker, "room:kick", { playerId: guest.playerId })).ok, true);
    await until(
      "kicked",
      () =>
        bannerTexts(kickerStates, false).includes(short("Eve")) &&
        bannerTexts(watcherStates, false).includes(short("Eve")),
    );
    assertBanners(kickerStates, [short("Eve")]);
    assertBanners(watcherStates, [short("Eve")]);
  });

  test("closing the app announces a leave only after grace, including the return", async () => {
    const dana = await connect();
    const eve = await connect();
    const danaStates = watch(dana);
    await join(dana, "5613", "Dana");
    await join(eve, "5613", "Eve");
    assert.equal((await emit(dana, "game:start")).ok, true);
    assert.equal((await emit(dana, "game:setCode", { grid })).ok, true);
    assert.equal((await emit(eve, "game:setCode", { grid: other })).ok, true);
    await until("playing", () => danaStates.some((state) => state.phase === "playing"));
    eve.disconnect();
    await until("away", () => danaStates.some((state) => state.players.some((p) => p.name === "Eve" && !p.connected)));
    const beforeGrace = danaStates.filter((state) => state.players.some((p) => p.name === "Eve"));
    assert.deepEqual(bannerTexts(beforeGrace, true), []);
    assert.deepEqual(bannerTexts(beforeGrace, false), []);
    await until("grace", () => {
      const awayAt = danaStates.findIndex((state) =>
        state.players.some((p) => p.name === "Eve" && !p.connected),
      );
      return awayAt >= 0 && danaStates.slice(awayAt + 1).some((state) => !state.players.some((p) => p.name === "Eve"));
    });
    assertBanners(danaStates, [long("Eve")]);
    const back = danaStates.find((state) => !state.players.some((p) => p.name === "Eve"));
    assert.equal(back?.phase, "lobby");
  });
});
