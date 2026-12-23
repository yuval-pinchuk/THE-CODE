/**
 * Vs-computer roster / exit copy has no room/חדר wording.
 */
import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { after, before, test } from "node:test";
import { build } from "esbuild";
import { Window } from "happy-dom";
import { createElement, act, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import type { PublicRoomState } from "../shared/types.ts";

const bundlePath = path.join(import.meta.dirname, ".vs-computer-exit-ui-entry.mjs");

let RoomRoster: ComponentType<{ state: PublicRoomState; playerId: string | null }>;
let I18nProvider: ComponentType<{ initial?: "en" | "he"; children?: unknown }>;

function baseState(vsComputer: boolean): PublicRoomState {
  return {
    code: vsComputer ? "vc_test" : "4242",
    phase: "playing",
    roundId: "r1",
    players: [
      {
        id: "p1",
        name: "Ada",
        connected: true,
        hasCode: true,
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
    turnPlayerId: "p1",
    history: [],
    assignments: [{ fromId: "p1", toId: "bot" }],
    yourTargetId: "bot",
    yourTargetName: "Computer",
    yourSeat: "playing",
    celebration: null,
    unsolvedCount: 2,
    yourGrid: [
      [1, 2, 3],
      [4, 5, 6],
      [7, 8, 9],
    ],
    playerLockedBoards: {},
    paused: false,
    message: null,
    vsComputer,
    difficulty: vsComputer ? "easy" : null,
    turnLimitSeconds: 0,
    turnDeadline: null,
    ghostTargets: [],
    matchmade: false,
    targetPlayers: null,
  };
}

before(async () => {
  await build({
    stdin: {
      contents: `
        export { default as RoomRoster } from "./client/src/components/RoomRoster.tsx";
        export { I18nProvider } from "./client/src/i18n/I18nProvider.tsx";
      `,
      resolveDir: path.join(import.meta.dirname, ".."),
      sourcefile: "vs-computer-exit-ui-entry.tsx",
      loader: "tsx",
    },
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    outfile: bundlePath,
    jsx: "automatic",
    alias: { "@shared": path.join(import.meta.dirname, "../shared") },
    external: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime"],
    define: {
      "import.meta.env.PROD": "false",
      "import.meta.env.DEV": "true",
      "import.meta.env.SSR": "false",
      "import.meta.env.MODE": '"test"',
      "import.meta.env.VITE_GAME_SERVER_URL": "undefined",
      "import.meta.env.VITE_PUBLIC_GAME_URL": "undefined",
    },
  });
  const mod = await import(pathToFileURL(bundlePath).href);
  RoomRoster = mod.RoomRoster;
  I18nProvider = mod.I18nProvider;
});

after(async () => {
  await rm(bundlePath, { force: true });
});

test("RoomRoster uses playing copy in vs-computer and room copy in multiplayer", async () => {
  const win = new Window({ url: "http://localhost/" });
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    HTMLElement: globalThis.HTMLElement,
    Node: globalThis.Node,
    navigator: globalThis.navigator,
  };
  globalThis.window = win as unknown as Window & typeof globalThis.window;
  globalThis.document = win.document as unknown as Document;
  globalThis.HTMLElement = win.HTMLElement as unknown as typeof HTMLElement;
  globalThis.Node = win.Node as unknown as typeof Node;
  Object.defineProperty(globalThis, "navigator", { value: win.navigator, configurable: true });
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root = createRoot(host);
  try {
    await act(async () => {
      root.render(
        createElement(I18nProvider, { initial: "en" }, createElement(RoomRoster, {
          state: baseState(true),
          playerId: "p1",
        })),
      );
    });
    assert.match(host.textContent ?? "", /2 playing/);
    assert.doesNotMatch(host.textContent ?? "", /\broom\b/i);

    await act(async () => {
      root.render(
        createElement(I18nProvider, { key: "he-roster", initial: "he" }, createElement(RoomRoster, {
          state: baseState(true),
          playerId: "p1",
        })),
      );
    });
    assert.match(host.textContent ?? "", /2 במשחק/);
    assert.doesNotMatch(host.textContent ?? "", /חדר/);

    await act(async () => {
      root.render(
        createElement(I18nProvider, { key: "en-mp-roster", initial: "en" }, createElement(RoomRoster, {
          state: baseState(false),
          playerId: "p1",
        })),
      );
    });
    assert.match(host.textContent ?? "", /2 in room/);
  } finally {
    await act(async () => {
      root.unmount();
    });
    await win.happyDOM.close();
    globalThis.window = previous.window;
    globalThis.document = previous.document;
    globalThis.HTMLElement = previous.HTMLElement;
    globalThis.Node = previous.Node;
    Object.defineProperty(globalThis, "navigator", { value: previous.navigator, configurable: true });
  }
});
