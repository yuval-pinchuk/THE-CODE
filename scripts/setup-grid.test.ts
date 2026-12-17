import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { after, before, test } from "node:test";
import { build } from "esbuild";
import { Window } from "happy-dom";
import { createElement, act, type ComponentType, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PublicPlayer, PublicRoomState } from "../shared/types.ts";

function player(partial: Partial<PublicPlayer> & Pick<PublicPlayer, "id" | "name">): PublicPlayer {
  return {
    connected: true,
    hasCode: false,
    hasSolved: false,
    wantsRestart: false,
    isManager: false,
    isBot: false,
    ...partial,
  };
}

function room(): PublicRoomState {
  return {
    code: "1234",
    phase: "setup",
    roundId: "round-1",
    players: [player({ id: "p1", name: "Ada", isManager: true })],
    turnPlayerId: null,
    history: [],
    assignments: [],
    yourTargetId: null,
    yourTargetName: null,
    yourSeat: "playing",
    celebration: null,
    unsolvedCount: 1,
    yourGrid: null,
    playerLockedBoards: {},
    paused: false,
    message: null,
    vsComputer: true,
    difficulty: "easy",
    turnLimitSeconds: 60,
    turnDeadline: null,
    ghostTargets: [],
    matchmade: false,
    targetPlayers: null,
  };
}

function cells(host: HTMLElement): HTMLButtonElement[] {
  return [...host.querySelectorAll<HTMLButtonElement>(".grid-wrap .cell")];
}

function digit(host: HTMLElement, n: number): HTMLButtonElement {
  const button = [...host.querySelectorAll<HTMLButtonElement>(".digit-chip")].find(
    (node) => node.textContent === String(n),
  );
  assert.ok(button, `digit ${n}`);
  return button;
}

async function click(node: HTMLElement) {
  await act(async () => {
    node.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  });
}

test("code builder clears a filled cell, selects an empty cell, and has no Clear cell button", async () => {
  const bundlePath = path.join(import.meta.dirname, ".setup-grid-entry.mjs");
  await build({
    stdin: {
      contents: `
        export { default as Setup } from "./client/src/screens/Setup.tsx";
        export { I18nProvider } from "./client/src/i18n/I18nProvider.tsx";
      `,
      resolveDir: path.join(import.meta.dirname, ".."),
      sourcefile: "setup-grid-entry.tsx",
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
  });
  const mod = await import(pathToFileURL(bundlePath).href);
  const Setup = mod.Setup as ComponentType<Record<string, unknown>>;
  const I18nProvider = mod.I18nProvider as ComponentType<{ initial?: "he" | "en"; children?: ReactNode }>;

  const win = new Window({ url: "http://localhost/" });
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    HTMLElement: globalThis.HTMLElement,
    Node: globalThis.Node,
    MouseEvent: globalThis.MouseEvent,
    navigator: globalThis.navigator,
  };
  globalThis.window = win as unknown as Window & typeof globalThis.window;
  globalThis.document = win.document as unknown as Document;
  globalThis.HTMLElement = win.HTMLElement as unknown as typeof HTMLElement;
  globalThis.Node = win.Node as unknown as typeof Node;
  globalThis.MouseEvent = win.MouseEvent as unknown as typeof MouseEvent;
  Object.defineProperty(globalThis, "navigator", { value: win.navigator, configurable: true });
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root = createRoot(host);
  const state = room();

  async function render(node: ReactNode) {
    await act(async () => {
      root.render(node);
    });
  }

  try {
    await render(createElement(Setup, { state, playerId: "p1", busy: false, error: null, onSubmit: () => {} }));
    assert.equal(host.querySelector(".setup-clear"), null);
    assert.doesNotMatch(host.textContent ?? "", /Clear cell/);

    const grid = () => cells(host as unknown as HTMLElement);
    assert.equal(grid()[0]?.getAttribute("aria-selected"), "true");
    assert.ok(grid()[0]?.classList.contains("active"));
    assert.match(grid()[0]?.getAttribute("aria-label") ?? "", /, selected$/);

    await click(digit(host as unknown as HTMLElement, 1));
    assert.equal(grid()[0]?.textContent, "1");
    assert.equal(grid()[1]?.getAttribute("aria-selected"), "true");

    await click(grid()[0]);
    assert.equal(grid()[0]?.textContent, "");
    assert.equal(grid()[1]?.getAttribute("aria-selected"), "true");
    assert.equal(grid()[0]?.getAttribute("aria-selected"), "false");

    await click(grid()[4]);
    assert.equal(grid()[4]?.getAttribute("aria-selected"), "true");
    assert.ok(grid()[4]?.classList.contains("active"));
    assert.match(grid()[4]?.getAttribute("aria-label") ?? "", /empty, selected$/);
    await click(digit(host as unknown as HTMLElement, 7));
    assert.equal(grid()[4]?.textContent, "7");

    await render(
      createElement(
        I18nProvider,
        { initial: "he" },
        createElement(Setup, { state, playerId: "p1", busy: false, error: null, onSubmit: () => {} }),
      ),
    );
    assert.equal(host.querySelector(".setup-clear"), null);
    assert.doesNotMatch(host.textContent ?? "", /נקו תא/);
    const hebrew = cells(host as unknown as HTMLElement);
    assert.equal(hebrew[0]?.getAttribute("aria-selected"), "true");
    assert.ok(hebrew[0]?.classList.contains("active"));
    assert.match(hebrew[0]?.getAttribute("aria-label") ?? "", /נבחר/);
  } finally {
    await act(async () => {
      root.unmount();
    });
    await win.happyDOM.close();
    await rm(bundlePath, { force: true });
    globalThis.window = previous.window;
    globalThis.document = previous.document;
    globalThis.HTMLElement = previous.HTMLElement;
    globalThis.Node = previous.Node;
    globalThis.MouseEvent = previous.MouseEvent;
    Object.defineProperty(globalThis, "navigator", { value: previous.navigator, configurable: true });
  }
});

before(() => {});
after(() => {});
