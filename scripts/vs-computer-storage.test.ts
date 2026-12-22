// Issue #51: VS Computer Start called localStorage.setItem before the match
// request. A throwing setItem, or a localStorage object that itself throws,
// left the screen on that form. getItem throwing at click time must not block
// Start either. The home screen is loaded with working storage first; boot
// crashes from a blocked localStorage are a separate path.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { Window } from "happy-dom";
import type { PublicRoomState } from "../shared/types.ts";
import type { ReactElement } from "react";
import type { Root } from "react-dom/client";

type ReactNs = typeof import("react");
type ReactDomNs = typeof import("react-dom/client");

let createElement: ReactNs["createElement"];
let StrictMode: ReactNs["StrictMode"];
let act: ReactNs["act"];
let createRoot: ReactDomNs["createRoot"];

const INTRO_SESSION_KEY = "ninelock_intro_shown";

type StorageMode = "ok" | "access" | "get" | "set";

type VsStart = {
  name: string;
  difficulty: string;
  turnSeconds: number;
};

type FindStart = {
  name: string;
  players: string | number;
  timeChoice: string;
};

const domGlobals = [
  "document",
  "navigator",
  "HTMLElement",
  "HTMLButtonElement",
  "HTMLInputElement",
  "HTMLFormElement",
  "HTMLVideoElement",
  "SVGElement",
  "Element",
  "Node",
  "Text",
  "Comment",
  "DocumentFragment",
  "MutationObserver",
  "Event",
  "CustomEvent",
  "MouseEvent",
  "KeyboardEvent",
  "InputEvent",
  "FocusEvent",
  "PointerEvent",
  "DOMParser",
  "Range",
  "Image",
  "DOMRect",
  "getComputedStyle",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "matchMedia",
  "performance",
  "ResizeObserver",
  "sessionStorage",
] as const;

let dom: Window;
let App: (props: Record<string, never>) => unknown;
let scratch: string;
const priorGlobals = new Map<string, PropertyDescriptor | undefined>();

function installLocalStorage(mode: StorageMode, seed: Record<string, string> = {}) {
  const memory = new Map(Object.entries(seed));
  const area: Storage = {
    get length() {
      return memory.size;
    },
    clear() {
      memory.clear();
    },
    getItem(key: string) {
      if (mode === "get") throw new DOMException("getItem blocked", "SecurityError");
      return memory.has(key) ? memory.get(key)! : null;
    },
    setItem(key: string, value: string) {
      if (mode === "set") throw new DOMException("setItem quota", "QuotaExceededError");
      memory.set(key, String(value));
    },
    removeItem(key: string) {
      memory.delete(key);
    },
    key(index: number) {
      return [...memory.keys()][index] ?? null;
    },
  };
  const getter = () => {
    if (mode === "access") {
      throw new DOMException(
        "Failed to read the 'localStorage' property from 'Window'",
        "SecurityError",
      );
    }
    return area;
  };
  Object.defineProperty(dom, "localStorage", { configurable: true, get: getter });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get: getter });
}

function rootText() {
  return document.getElementById("root")?.textContent ?? "";
}

/** Home play actions require @handle — stub Social bootstrap so VS/Find can open. */
function installSocialHandle(handle = "Ada") {
  const account = {
    userId: "user-test",
    deviceToken: "device-test-token",
    handle,
    displayName: handle,
    handleChanges: 0,
    nextChangeAt: null,
    hidePresence: false,
    friendsCount: 0,
    pendingIncoming: 0,
    avatar: null,
  };
  const prior = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(typeof input === "string" ? input : (input as Request).url);
    if (url.includes("/api/account/bootstrap")) {
      return new Response(JSON.stringify(account), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url.includes("/api/")) {
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (typeof prior === "function") return prior(input, init);
    return new Response("", { status: 404 });
  }) as typeof fetch;
  return () => {
    globalThis.fetch = prior;
  };
}

async function mountApp() {
  const host = document.createElement("div");
  host.id = "root";
  document.body.appendChild(host);
  const seen: unknown[] = [];
  let root: Root;
  await act(async () => {
    root = createRoot(host, {
      onUncaughtError(error) {
        seen.push(error);
      },
      onCaughtError(error) {
        seen.push(error);
      },
    });
    root.render(createElement(StrictMode, null, createElement(App, null)) as ReactElement);
  });
  return {
    seen,
    unmount: async () => {
      await act(async () => {
        root.unmount();
      });
      host.remove();
    },
  };
}

async function waitFor(pred: () => boolean, label: string) {
  const start = Date.now();
  while (Date.now() - start < 5000) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 40));
    });
    if (pred()) return;
  }
  throw new Error(`timed out waiting for ${label}\n---\n${rootText().slice(0, 600)}`);
}

function button(label: string): HTMLButtonElement | undefined {
  return [...document.querySelectorAll("button")].find(
    (el) => el.textContent?.trim() === label,
  ) as HTMLButtonElement | undefined;
}

async function click(label: string) {
  await waitFor(() => {
    const el = button(label);
    return Boolean(el && !el.disabled);
  }, `button ${label}`);
  const el = button(label);
  assert.ok(el, label);
  await act(async () => {
    el.click();
  });
}

/** Browsers that can show turn alerts read storage while the toggle renders. */
function enableTurnAlertsSurface() {
  const notification = {
    permission: "default",
    requestPermission: async () => "default" as NotificationPermission,
  };
  const PushManager = function PushManager() {};
  Object.defineProperty(dom.navigator, "serviceWorker", {
    configurable: true,
    value: {},
  });
  for (const key of ["Notification", "PushManager"] as const) {
    if (!priorGlobals.has(key)) {
      priorGlobals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    }
    const value = key === "Notification" ? notification : PushManager;
    Object.defineProperty(dom, key, { configurable: true, value });
    Object.defineProperty(globalThis, key, { configurable: true, value });
  }
}

async function typeName(value: string, id = "vs-name") {
  const input = document.getElementById(id);
  assert.ok(input instanceof HTMLInputElement, "name field");
  let proto: object | null = input;
  let setter: ((this: HTMLInputElement, next: string) => void) | undefined;
  while (proto) {
    const found = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (found) {
      setter = found;
      break;
    }
    proto = Object.getPrototypeOf(proto);
  }
  assert.ok(setter, "input value setter");
  const tracked = input as HTMLInputElement & {
    _valueTracker?: { setValue: (next: string) => void };
  };
  await act(async () => {
    setter.call(input, value);
    // The instance setter updates React's tracker in place, so assigning
    // input.value looks unchanged. Write underneath it, mark the tracker
    // stale, then fire the same input event a keystroke would.
    tracked._valueTracker?.setValue("");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function startedState(name: string): PublicRoomState {
  return {
    code: "4242",
    phase: "setup",
    roundId: "round-1",
    players: [
      {
        id: "human-1",
        name,
        connected: true,
        hasCode: false,
        hasSolved: false,
        wantsRestart: false,
        isManager: true,
        isBot: false,
      },
      {
        id: "bot-1",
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
    yourTargetId: "bot-1",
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
    turnLimitSeconds: 0,
    turnDeadline: null,
    ghostTargets: [],
    matchmade: false,
    targetPlayers: null,
  };
}

function vsCalls(): VsStart[] {
  return (globalThis as { __vsComputerCalls?: VsStart[] }).__vsComputerCalls ?? [];
}

function findCalls(): FindStart[] {
  return (globalThis as { __matchFindCalls?: FindStart[] }).__matchFindCalls ?? [];
}

function matchState(name: string): PublicRoomState {
  return {
    code: "4242",
    phase: "lobby",
    roundId: null,
    players: [
      {
        id: "human-1",
        name,
        connected: true,
        hasCode: false,
        hasSolved: false,
        wantsRestart: false,
        isManager: true,
        isBot: false,
      },
    ],
    turnPlayerId: null,
    history: [],
    assignments: [],
    yourTargetId: null,
    yourTargetName: null,
    yourSeat: "playing",
    celebration: null,
    unsolvedCount: 0,
    yourGrid: null,
    playerLockedBoards: {},
    paused: false,
    message: null,
    vsComputer: false,
    difficulty: null,
    turnLimitSeconds: 0,
    turnDeadline: null,
    ghostTargets: [],
    matchmade: true,
    targetPlayers: 2,
  };
}

function installAck() {
  const bag = globalThis as {
    __vsComputerCalls?: VsStart[];
    __vsComputerAck?: (payload: VsStart) => unknown;
    __matchFindCalls?: FindStart[];
    __matchFindAck?: (payload: FindStart) => unknown;
  };
  bag.__vsComputerCalls = [];
  bag.__vsComputerAck = (payload) => {
    bag.__vsComputerCalls?.push(payload);
    return {
      ok: true,
      playerId: "human-1",
      sessionToken: "session-1",
      state: startedState(payload.name),
    };
  };
  bag.__matchFindCalls = [];
  bag.__matchFindAck = (payload) => {
    bag.__matchFindCalls?.push(payload);
    return {
      ok: true,
      playerId: "human-1",
      sessionToken: "session-1",
      state: matchState(payload.name),
    };
  };
}

function assertStillMounted(mode: string, seen: unknown[]) {
  const html = document.getElementById("root")?.innerHTML ?? "";
  assert.ok(html.length > 0, `${mode} blanked #root`);
  assert.equal(seen.length, 0, `${mode} ${seen.map(String).join(" | ")}`);
}

describe("VS Computer start survives a throwing localStorage", { concurrency: 1 }, () => {
  before(async () => {
    scratch = await mkdtemp(path.join(tmpdir(), "vs-computer-storage-"));
    dom = new Window({ url: "http://localhost:5173/", width: 390, height: 844 });
    (globalThis as { window?: Window }).window = dom;
    for (const key of domGlobals) {
      const value = (dom as unknown as Record<string, unknown>)[key];
      if (value === undefined) continue;
      priorGlobals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
      Object.defineProperty(globalThis, key, {
        configurable: true,
        writable: true,
        value: typeof value === "function" ? value.bind(dom) : value,
      });
    }
    priorGlobals.set("localStorage", Object.getOwnPropertyDescriptor(globalThis, "localStorage"));
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    installLocalStorage("ok");

    // react-dom decides which events it can hear (including input) when it
    // first loads. That has to be after this document exists.
    const react = await import("react");
    const reactDom = await import("react-dom/client");
    createElement = react.createElement;
    StrictMode = react.StrictMode;
    act = react.act;
    createRoot = reactDom.createRoot;

    const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    const mockFile = path.join(scratch, "socket-mock.mjs");
    await writeFile(
      mockFile,
      `
        export function io() {
          const listeners = new Map();
          const socket = {
            connected: true,
            io: {
              reconnection() { return this; },
              on() { return this; },
              off() { return this; },
            },
            on(event, handler) {
              const list = listeners.get(event) ?? [];
              list.push(handler);
              listeners.set(event, list);
              return socket;
            },
            off(event, handler) {
              const list = listeners.get(event) ?? [];
              listeners.set(event, list.filter((fn) => fn !== handler));
              return socket;
            },
            emit() { return socket; },
            connect() { socket.connected = true; return socket; },
            disconnect() { return socket; },
            close() {},
            timeout() {
              return {
                emit(event, a, b) {
                  const payload = typeof a === "function" ? undefined : a;
                  const cb = typeof a === "function" ? a : b;
                  if (typeof cb !== "function") return socket;
                  if (event === "game:vsComputer") cb(null, globalThis.__vsComputerAck(payload));
                  else if (event === "match:find") cb(null, globalThis.__matchFindAck(payload));
                  else cb(null, { ok: true });
                  return socket;
                },
              };
            },
          };
          return socket;
        }
      `,
    );

    // Keep the bundle inside the repo so Node can resolve external packages
    // (react, Capacitor) from node_modules. Removed in after(); gitignored.
    const outfile = path.join(projectRoot, "scripts/.vs-computer-storage-entry.mjs");
    await build({
      stdin: {
        contents: `export { default as App } from "./client/src/App.tsx";`,
        resolveDir: projectRoot,
        sourcefile: "vs-computer-storage-entry.tsx",
        loader: "tsx",
      },
      bundle: true,
      format: "esm",
      platform: "browser",
      target: "es2022",
      outfile,
      jsx: "automatic",
      alias: {
        "@shared": path.join(projectRoot, "shared"),
        "socket.io-client": mockFile,
      },
      external: [
        "react",
        "react-dom",
        "react/jsx-runtime",
        "react/jsx-dev-runtime",
        "@capacitor/core",
        "@capacitor/app",
        "@capacitor/haptics",
        "@capacitor/clipboard",
        "@capacitor/share",
      ],
      define: {
        "import.meta.env.PROD": "false",
        "import.meta.env.DEV": "true",
        "import.meta.env.SSR": "false",
        "import.meta.env.MODE": '"test"',
        "import.meta.env.VITE_GAME_SERVER_URL": "undefined",
        "import.meta.env.VITE_PUBLIC_GAME_URL": "undefined",
      },
      logLevel: "silent",
    });
    const mod = await import(pathToFileURL(outfile).href);
    App = mod.App;
  });

  after(async () => {
    await dom?.happyDOM?.close();
    for (const [key, descriptor] of priorGlobals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete (globalThis as Record<string, unknown>)[key];
    }
    delete (globalThis as { window?: unknown }).window;
    const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    await rm(path.join(projectRoot, "scripts/.vs-computer-storage-entry.mjs"), { force: true });
    if (scratch) await rm(scratch, { recursive: true, force: true });
  });

  for (const mode of ["set", "access", "get"] as const) {
    test(`Start leaves VS Computer when localStorage ${mode} throws`, async () => {
      installLocalStorage("ok");
      installAck();
      enableTurnAlertsSurface();
      window.history.replaceState(null, "", "/");
      sessionStorage.clear();
      sessionStorage.setItem(INTRO_SESSION_KEY, "1");
      const restoreFetch = installSocialHandle("Ada");
      const rejections: unknown[] = [];
      const onReject = (error: unknown) => {
        rejections.push(error);
      };
      process.on("unhandledRejection", onReject);
      const view = await mountApp();
      try {
        await waitFor(() => rootText().includes("Want to learn how to play?"), "learn prompt");
        await click("No");
        await waitFor(() => !rootText().includes("Want to learn how to play?"), "prompt closed");
        await waitFor(() => rootText().includes("@Ada"), "handle ready");
        await click("VS Computer");
        await waitFor(() => Boolean(document.getElementById("vs-name")), "vs form");
        // @handle is the locked identity — no display-name typing on Home/VS setup.
        installLocalStorage(mode);
        if (mode === "get") {
          assert.throws(() => localStorage.getItem("ofiny_name"), /getItem blocked/);
        } else {
          assert.throws(() => localStorage.setItem("ofiny_name", "Ada"), mode);
        }

        await click("Start");
        await waitFor(() => rootText().includes("Create your code"), `setup after ${mode}`);

        assertStillMounted(mode, view.seen);
        assert.equal(rejections.length, 0, `${mode} ${rejections.map(String).join(" | ")}`);
        assert.equal(document.querySelector("h2")?.textContent, "Create your code");
        assert.equal(vsCalls().length, 1, mode);
        assert.equal(vsCalls()[0]?.name, "Ada");
        assert.equal(vsCalls()[0]?.difficulty, "medium");
        assert.equal(vsCalls()[0]?.turnSeconds, 0);
        assert.doesNotMatch(rootText(), /Not connected/);
      } finally {
        process.off("unhandledRejection", onReject);
        restoreFetch();
        await view.unmount();
      }
    });
  }

  for (const mode of ["set", "access", "get"] as const) {
    test(`Join random game keeps going when localStorage ${mode} throws`, async () => {
      installLocalStorage("ok");
      installAck();
      enableTurnAlertsSurface();
      window.history.replaceState(null, "", "/");
      sessionStorage.clear();
      sessionStorage.setItem(INTRO_SESSION_KEY, "1");
      const restoreFetch = installSocialHandle("Ada");
      const rejections: unknown[] = [];
      const onReject = (error: unknown) => {
        rejections.push(error);
      };
      process.on("unhandledRejection", onReject);
      const view = await mountApp();
      try {
        await waitFor(() => rootText().includes("Want to learn how to play?"), "learn prompt");
        await click("No");
        await waitFor(() => !rootText().includes("Want to learn how to play?"), "prompt closed");
        await waitFor(() => rootText().includes("@Ada"), "handle ready");
        await click("Join random game");
        await waitFor(() => Boolean(document.getElementById("find-name")), "find form");
        installLocalStorage(mode);
        if (mode === "get") {
          assert.throws(() => localStorage.getItem("ofiny_name"), /getItem blocked/);
        } else {
          assert.throws(() => localStorage.setItem("ofiny_name", "Ada"), mode);
        }

        await click("Start looking for rooms");
        await waitFor(() => rootText().includes("Room 4242"), `match room after ${mode}`);

        assertStillMounted(mode, view.seen);
        assert.equal(rejections.length, 0, `${mode} ${rejections.map(String).join(" | ")}`);
        assert.equal(document.querySelector("h2")?.textContent, "Room 4242");
        assert.match(rootText(), /Looking for players/);
        assert.equal(findCalls().length, 1, mode);
        assert.equal(findCalls()[0]?.name, "Ada");
        assert.equal(findCalls()[0]?.players, "any");
        assert.equal(findCalls()[0]?.timeChoice, "any");
        assert.doesNotMatch(rootText(), /Not connected/);
      } finally {
        process.off("unhandledRejection", onReject);
        restoreFetch();
        await view.unmount();
      }
    });
  }
});
