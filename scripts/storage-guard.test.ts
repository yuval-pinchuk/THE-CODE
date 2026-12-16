import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { pathToFileURL, fileURLToPath } from "node:url";
import { build } from "esbuild";
import { Window } from "happy-dom";
import { createElement, StrictMode, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { safeLocalStorage } from "../client/src/safeStorage.ts";
import { clearRoomNotes, saveCoinMarks } from "../client/src/notesStorage.ts";

const INTRO_SESSION_KEY = "ninelock_intro_shown";

type Mode = "ok" | "access" | "get" | "set";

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
let DeductionMatrix: (props: { storageKey: string }) => unknown;
let socket: { io: { reconnection: (on: boolean) => void }; disconnect: () => void; close: () => void };

function installLocalStorage(mode: Mode, seed: Record<string, string> = {}) {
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

async function mount(node: unknown) {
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
    root.render(node);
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

function appTree() {
  return createElement(StrictMode, null, createElement(App, null));
}

async function waitFor(pred: () => boolean, label: string) {
  const start = Date.now();
  while (Date.now() - start < 5000) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 40));
    });
    if (pred()) return;
  }
  const err = new Error(`timed out waiting for ${label}\n---\n${rootText().slice(0, 600)}`);
  throw err;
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

describe("storage failures still render the app", { concurrency: 1 }, () => {
  before(async () => {
    dom = new Window({ url: "http://localhost:5173/", width: 390, height: 844 });
    (globalThis as { window?: Window }).window = dom;
    for (const key of domGlobals) {
      const value = (dom as unknown as Record<string, unknown>)[key];
      if (value === undefined) continue;
      Object.defineProperty(globalThis, key, {
        configurable: true,
        writable: true,
        value: typeof value === "function" ? value.bind(dom) : value,
      });
    }
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    installLocalStorage("ok");

    const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    const outfile = path.join(projectRoot, "scripts/.storage-guard-entry.mjs");
    await build({
      stdin: {
        contents: `
          export { default as App } from "./client/src/App.tsx";
          export { default as DeductionMatrix } from "./client/src/components/DeductionMatrix.tsx";
          export { socket } from "./client/src/socket.ts";
        `,
        resolveDir: projectRoot,
        sourcefile: "storage-guard-entry.tsx",
        loader: "tsx",
      },
      bundle: true,
      format: "esm",
      platform: "browser",
      target: "es2022",
      outfile,
      jsx: "automatic",
      alias: { "@shared": path.join(projectRoot, "shared") },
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
        "socket.io-client",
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
    DeductionMatrix = mod.DeductionMatrix;
    socket = mod.socket;
    socket.io.reconnection(false);
    socket.disconnect();
  });

  after(async () => {
    socket?.disconnect();
    socket?.close();
    await dom?.happyDOM?.close();
    const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    await rm(path.join(projectRoot, "scripts/.storage-guard-entry.mjs"), { force: true });
  });

  test("getItem, setItem, and window.localStorage access can throw without crashing saves", () => {
    for (const mode of ["access", "get", "set"] as const) {
      installLocalStorage(mode, { ofiny_notes_0000_p_r: "{}" });
      assert.doesNotThrow(() => safeLocalStorage.getItem("ofiny_room_code"), mode);
      assert.equal(safeLocalStorage.getItem("ofiny_room_code"), null, mode);
      assert.doesNotThrow(() => safeLocalStorage.setItem("ofiny_name", "Ada"), mode);
      assert.doesNotThrow(
        () => saveCoinMarks("ofiny_coinmarks_0000_p_r", { g: { gold: [1], silver: [null] } }),
        mode,
      );
      assert.doesNotThrow(() => clearRoomNotes("0000"), mode);
    }

    installLocalStorage("ok", { ofiny_notes_0000_p_r: "{}", keep: "1" });
    assert.equal(safeLocalStorage.getItem("keep"), "1");
    safeLocalStorage.setItem("ofiny_name", "Ada");
    assert.equal(safeLocalStorage.getItem("ofiny_name"), "Ada");
    clearRoomNotes("0000");
    assert.equal(safeLocalStorage.getItem("ofiny_notes_0000_p_r"), null);
    assert.equal(safeLocalStorage.getItem("keep"), "1");
  });

  test("deduction board still paints when setItem or storage access throws", async () => {
    for (const mode of ["set", "access"] as const) {
      installLocalStorage(mode);
      const view = await mount(
        createElement(DeductionMatrix, { storageKey: "ofiny_notes_room_p_r" }),
      );
      try {
        assert.equal(view.seen.length, 0, `${mode} ${view.seen.map(String).join(" | ")}`);
        assert.match(rootText(), /A/);
        assert.match(rootText(), /X/);
        assert.ok(rootText().length > 0);
      } finally {
        await view.unmount();
      }
    }
  });

  test("a fresh / still paints the intro when storage throws", async () => {
    for (const mode of ["access", "get"] as const) {
      installLocalStorage(mode);
      sessionStorage.clear();
      const view = await mount(appTree());
      try {
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 30));
        });
        assert.equal(view.seen.length, 0, `${mode} ${view.seen.map(String).join(" | ")}`);
        const html = document.getElementById("root")?.innerHTML ?? "";
        assert.match(html, /botimon-intro\.mp4/, mode);
        assert.ok(html.length > 0, mode);
      } finally {
        await view.unmount();
        socket.disconnect();
      }
    }
  });

  test("opening / still shows home when localStorage access throws", async () => {
    installLocalStorage("access");
    sessionStorage.setItem(INTRO_SESSION_KEY, "1");
    const view = await mount(appTree());
    try {
      await waitFor(() => rootText().includes("Want to learn how to play?"), "learn prompt");
      assert.equal(view.seen.length, 0, view.seen.map(String).join(" | "));
      assert.match(rootText(), /Enter a room/);
      assert.match(rootText(), /Nine/);
      assert.ok(rootText().length > 0);
    } finally {
      await view.unmount();
      socket.disconnect();
    }
  });

  test("opening / still shows home when getItem throws", async () => {
    installLocalStorage("get");
    sessionStorage.setItem(INTRO_SESSION_KEY, "1");
    const view = await mount(appTree());
    try {
      await waitFor(() => rootText().includes("Enter a room"), "home");
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
      });
      assert.equal(view.seen.length, 0, view.seen.map(String).join(" | "));
      assert.match(rootText(), /Enter a room/);
      assert.ok(rootText().length > 0);
    } finally {
      await view.unmount();
      socket.disconnect();
    }
  });

  test("a saved session still reconnects when storage works", async () => {
    installLocalStorage("ok", {
      ofiny_room_code: "1234",
      ofiny_name: "Ada",
      ofiny_session_token: "tok",
      ofiny_session_seen_at: String(Date.now()),
    });
    sessionStorage.clear();
    const view = await mount(appTree());
    try {
      await waitFor(() => rootText().includes("Reconnecting"), "reconnect");
      assert.match(rootText(), /1234/);
      assert.equal(view.seen.length, 0, view.seen.map(String).join(" | "));
    } finally {
      await view.unmount();
      socket.disconnect();
    }
  });

  test("lock code in the guide stays on step 4/8 when setItem throws", async () => {
    installLocalStorage("set");
    sessionStorage.setItem(INTRO_SESSION_KEY, "1");
    const view = await mount(appTree());
    try {
      await waitFor(() => rootText().includes("Want to learn how to play?"), "learn prompt");
      await click("Yes");
      await waitFor(() => rootText().includes("Hide your 3×3 lock"), "setup intro");
      await click("Next");
      await click("Generate random code");
      await click("Lock code");
      await waitFor(() => rootText().includes("Guess a line"), "guess step");
      const text = rootText();
      assert.match(text, /4\/8/);
      assert.match(text, /Deduction board/);
      assert.match(text, /Guess a line/);
      assert.equal(view.seen.length, 0, view.seen.map(String).join(" | "));
      assert.ok(text.length > 0);
    } finally {
      await view.unmount();
      socket.disconnect();
    }
  });
});
