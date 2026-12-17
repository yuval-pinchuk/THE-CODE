import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { after, beforeEach, describe, test } from "node:test";
import { build } from "esbuild";
import { Window } from "happy-dom";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { Grid, PublicRoomState } from "../shared/types.ts";
import { canContinueAfterSolve } from "../client/src/celebrationContinue.ts";
import { homeRoomPrefill } from "../client/src/roomUrl.ts";
import {
  clearRoomsForTests,
  countRoomCodes,
  getRoom,
  guessLine,
  handleDisconnect,
  joinRoom,
  leaveRoom,
  occupyRoomCodePoolForTests,
  requestRestart,
  setCode,
  setReconnectGraceForTests,
  solve,
  startGame,
  startVsComputer,
  toPublicState,
} from "../server/rooms.ts";

const repoRoot = path.join(import.meta.dirname, "..");
const bundlePath = path.join(repoRoot, "scripts/.vs-room-entry.mjs");

const humanGrid: Grid = [
  [1, 2, 3],
  [4, 5, 6],
  [7, 8, 9],
];
const botGrid: Grid = [
  [9, 8, 7],
  [6, 5, 4],
  [3, 2, 1],
];

function managerId(code: string): string {
  const room = getRoom(code);
  assert.ok(room);
  return room.managerId;
}

function seat(code: string, bot: boolean) {
  const room = getRoom(code);
  assert.ok(room);
  const player = room.players.find((item) => item.isBot === bot);
  assert.ok(player);
  return player;
}

describe("vs-computer rooms stay outside the code pool", { concurrency: false }, () => {
  beforeEach(() => {
    clearRoomsForTests();
  });

  after(() => {
    clearRoomsForTests();
  });

  test("a vs-computer id is not a room code, is not counted, and cannot be joined", () => {
    const before = countRoomCodes();
    const started = startVsComputer("Ada", "easy", 0, "sock-vs");
    assert.equal(started.ok, true);
    if (!started.ok) return;
    const id = started.room.code;
    assert.match(id, /^vc_[a-z0-9-]+$/);
    assert.equal(/^\d{4}$/.test(id), false);
    assert.equal(countRoomCodes(), before);
    assert.equal(getRoom(id)?.vsComputer, true);
    assert.equal(getRoom(id)?.players.some((player) => player.isBot), true);

    const stranger = joinRoom(id, "Bea", "sock-bea", undefined, undefined, "join");
    assert.equal(stranger.ok, false);
    if (!stranger.ok) assert.equal(stranger.errorCode, "ROOM_PRIVATE");
    assert.equal(getRoom(id)?.players.length, 2);

    const typed = joinRoom("4242", "Bea", "sock-bea", undefined, undefined, "join");
    assert.equal(typed.ok, false);
    if (!typed.ok) assert.equal(typed.errorCode, "ROOM_NOT_FOUND");

    const resumed = joinRoom(id, "Ada", "sock-resume", started.sessionToken);
    assert.equal(resumed.ok, true);
    if (resumed.ok) assert.equal(resumed.playerId, started.playerId);
    assert.equal(managerId(id), started.playerId);
    assert.equal(seat(id, true).id === managerId(id), false);
  });

  test("a full 4-digit pool still allows a vs-computer match, and leaving frees it", () => {
    occupyRoomCodePoolForTests();
    assert.equal(countRoomCodes(), 9000);
    const created = joinRoom("", "Ada", "sock-full", undefined, undefined, "create");
    assert.equal(created.ok, false);
    if (!created.ok) assert.equal(created.errorCode, "COULD_NOT_CREATE_ROOM");

    const started = startVsComputer("Ada", "medium", 45, "sock-vs-full");
    assert.equal(started.ok, true, started.ok ? "" : started.error);
    if (!started.ok) return;
    assert.equal(/^\d{4}$/.test(started.room.code), false);
    assert.equal(countRoomCodes(), 9000);

    const left = leaveRoom(started.room.code, started.playerId);
    assert.equal(left.ok, true);
    assert.equal(getRoom(started.room.code), undefined);
    assert.equal(countRoomCodes(), 9000);
  });

  test("the human stays manager after the bot solves first, then can start again", () => {
    const started = startVsComputer("Ada", "easy", 0, "sock-host");
    assert.equal(started.ok, true);
    if (!started.ok) return;
    const code = started.room.code;
    const bot = seat(code, true);
    bot.secretGrid = botGrid;
    const locked = setCode(code, started.playerId, humanGrid);
    assert.equal(locked.ok, true, locked.ok ? "" : locked.error);

    const room = getRoom(code);
    assert.ok(room);
    if (room.turnPlayerId === started.playerId) {
      const passed = guessLine(code, started.playerId, "row", 0, [1, 2, 3]);
      assert.equal(passed.ok, true, passed.ok ? "" : passed.error);
    }
    assert.equal(getRoom(code)?.turnPlayerId, bot.id);
    const botSolved = solve(code, bot.id, humanGrid);
    assert.equal(botSolved.ok, true, botSolved.ok ? "" : botSolved.error);
    assert.equal(seat(code, true).hasSolved, true);
    assert.equal(seat(code, false).hasSolved, false);

    const afterBot = toPublicState(getRoom(code)!, started.playerId);
    assert.equal(canContinueAfterSolve(afterBot.players, started.playerId), true);
    assert.equal(afterBot.players.find((player) => player.id === started.playerId)?.isManager, true);
    assert.equal(afterBot.players.find((player) => player.isBot)?.isManager, false);
    assert.equal(managerId(code), started.playerId);

    handleDisconnect(seat(code, false).socketId ?? "sock-host", () => {}, () => {});
    assert.equal(getRoom(code)?.managerId, started.playerId);
    assert.notEqual(getRoom(code)?.managerId, bot.id);
    const away = toPublicState(getRoom(code)!, started.playerId);
    assert.equal(away.players.find((player) => player.isBot)?.isManager, false);

    const back = joinRoom(code, "Ada", "sock-host-2", started.sessionToken);
    assert.equal(back.ok, true, back.ok ? "" : back.error);
    assert.equal(managerId(code), started.playerId);

    const humanSolved = solve(code, started.playerId, botGrid);
    assert.equal(humanSolved.ok, true, humanSolved.ok ? "" : humanSolved.error);
    const results = toPublicState(getRoom(code)!, started.playerId);
    assert.ok(results.results);
    assert.equal(results.players.find((player) => player.id === started.playerId)?.isManager, true);
    assert.equal(results.players.find((player) => player.isBot)?.isManager, false);
    const viewed = toPublicState(getRoom(code)!, started.playerId);
    assert.equal(viewed.players.find((player) => player.isBot)?.isManager, false);

    const again = requestRestart(code, started.playerId);
    assert.equal(again.ok, true, again.ok ? "" : again.error);
    assert.equal(getRoom(code)?.phase, "lobby");
    getRoom(code)!.managerId = bot.id;
    const restart = startGame(code, started.playerId, "hard", 30);
    assert.equal(restart.ok, true, restart.ok ? "" : restart.error);
    assert.equal(managerId(code), started.playerId);
    assert.equal(getRoom(code)?.phase, "setup");

    const left = leaveRoom(code, started.playerId);
    assert.equal(left.ok, true);
    assert.equal(getRoom(code), undefined);
  });

  test("a vs-computer room is deleted after the human's reconnect grace", async () => {
    setReconnectGraceForTests(20);
    const started = startVsComputer("Ada", "easy", 0, "sock-grace");
    assert.equal(started.ok, true);
    if (!started.ok) return;
    handleDisconnect("sock-grace", () => {}, () => {});
    assert.equal(getRoom(started.room.code)?.managerId, started.playerId);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(getRoom(started.room.code), undefined);
    assert.equal(countRoomCodes(), 0);
  });

  test("a human room still hands the host to the other human", () => {
    const created = joinRoom("5151", "Ada", "sock-ada", undefined, undefined, "create");
    assert.equal(created.ok, true);
    const joined = joinRoom("5151", "Bea", "sock-bea");
    assert.equal(joined.ok, true);
    if (!created.ok || !joined.ok) return;
    handleDisconnect("sock-ada", () => {}, () => {});
    assert.equal(getRoom("5151")?.managerId, joined.playerId);
    assert.equal(getRoom("5151")?.players.some((player) => player.isBot), false);
  });
});

test("a vs-computer id is never prefilled or shown on the home screen", async () => {
  assert.equal(homeRoomPrefill("vc_abc123", true), null);
  assert.equal(homeRoomPrefill("vc_abc123", false), null);
  assert.equal(homeRoomPrefill("4242", false), "4242");
  assert.equal(homeRoomPrefill("4242", true), null);

  const game = readFileSync(path.join(repoRoot, "client/src/screens/Game.tsx"), "utf8");
  assert.equal(game.includes("{state.code}"), false);
  const roster = readFileSync(path.join(repoRoot, "client/src/components/RoomRoster.tsx"), "utf8");
  assert.equal(roster.includes("state.code"), false);

  await build({
    stdin: {
      contents: `export { default } from "./client/src/screens/Lobby.tsx";`,
      resolveDir: repoRoot,
      sourcefile: "vs-room-lobby.tsx",
      loader: "tsx",
    },
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    outfile: bundlePath,
    jsx: "automatic",
    alias: { "@shared": path.join(repoRoot, "shared") },
    external: [
      "react",
      "react-dom",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "@capacitor/core",
      "@capacitor/clipboard",
      "@capacitor/share",
    ],
  });
  const mod = await import(pathToFileURL(bundlePath).href + `?t=${Date.now()}`);
  const Lobby = mod.default as (props: Record<string, unknown>) => unknown;

  const win = new Window({ url: "http://localhost/" });
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    HTMLElement: globalThis.HTMLElement,
    Node: globalThis.Node,
  };
  globalThis.window = win as unknown as Window & typeof globalThis.window;
  globalThis.document = win.document as unknown as Document;
  globalThis.HTMLElement = win.HTMLElement as unknown as typeof HTMLElement;
  globalThis.Node = win.Node as unknown as typeof Node;
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root: Root = createRoot(host);
  const secret = "vc_secretroomid";
  const props = {
    state: null,
    playerId: null,
    busy: false,
    error: null,
    onJoin: () => {},
    onCreateNewRoom: () => {},
    onStart: () => {},
    onKick: () => {},
    onLeave: () => {},
    onGoHome: () => {},
    onVsComputer: () => {},
    onFindMatch: () => {},
    onStartVsRound: () => {},
    onSetTurnLimit: () => {},
    onHowToPlay: () => {},
  };
  try {
    await act(async () => {
      root.render(createElement(Lobby, { ...props, initialRoomCode: secret }));
    });
    const input = host.querySelector("#code") as HTMLInputElement | null;
    assert.ok(input);
    assert.equal(input.value, "");
    assert.equal(host.textContent?.includes(secret), false);

    await act(async () => {
      root.render(createElement(Lobby, { ...props, initialRoomCode: "4242" }));
    });
    assert.equal(host.textContent?.includes("4242"), true);
    assert.equal(host.textContent?.includes(secret), false);

    const vs: PublicRoomState = {
      code: secret,
      phase: "lobby",
      roundId: null,
      players: [
        {
          id: "human",
          name: "Ada",
          connected: true,
          hasCode: false,
          hasSolved: false,
          wantsRestart: false,
          isManager: true,
          isBot: false,
        },
        {
          id: "bot",
          name: "Computer",
          connected: true,
          hasCode: true,
          hasSolved: false,
          wantsRestart: false,
          isManager: false,
          isBot: true,
        },
      ],
      turnPlayerId: null,
      history: [],
      assignments: [],
      yourTargetId: "bot",
      yourTargetName: "Computer",
      yourSeat: "playing",
      celebration: null,
      unsolvedCount: 2,
      yourGrid: null,
      playerLockedBoards: {},
      paused: false,
      message: null,
      vsComputer: true,
      difficulty: "medium",
      turnLimitSeconds: 45,
      turnDeadline: null,
      ghostTargets: [],
      matchmade: false,
      targetPlayers: null,
    };
    await act(async () => {
      root.render(createElement(Lobby, { ...props, state: vs, playerId: "human", initialRoomCode: null }));
    });
    assert.equal(host.textContent?.includes(secret), false);
    assert.equal(host.querySelector("#code"), null);
    assert.match(host.textContent ?? "", /Start|התחלה|VS|מול/);
  } finally {
    await act(async () => {
      root.unmount();
    });
    globalThis.window = previous.window;
    globalThis.document = previous.document;
    globalThis.HTMLElement = previous.HTMLElement;
    globalThis.Node = previous.Node;
    await win.happyDOM.close();
  }
});
