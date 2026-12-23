import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { EventEmitter } from "node:events";
import { createElement, act, type ComponentType, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Window } from "happy-dom";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { build } from "esbuild";

const repoRoot = path.join(import.meta.dirname, "..");
const css = readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8");
const source = readFileSync(path.join(repoRoot, "client/src/components/ConnectionStatus.tsx"), "utf8");
const bundlePath = path.join(import.meta.dirname, ".connection-status-entry.mjs");

type Api = {
  ConnectionStatus: ComponentType;
  I18nProvider: ComponentType<{ initial?: "en" | "he"; children?: ReactNode }>;
  socket: {
    connected: boolean;
    connect: () => unknown;
    disconnect: () => unknown;
    close: () => unknown;
    on: (event: string, handler: (...args: unknown[]) => void) => unknown;
    off: (event: string, handler: (...args: unknown[]) => void) => unknown;
    io: {
      on: (event: string, handler: (...args: unknown[]) => void) => unknown;
      off: (event: string, handler: (...args: unknown[]) => void) => unknown;
    };
  };
};

let api: Api;
let win: Window;
let host: HTMLElement;
let root: Root;
let manager: EventEmitter;
let socketEmitter: EventEmitter;
let connectCalls: number;
let originalOn: Api["socket"]["on"];
let originalOff: Api["socket"]["off"];
let originalConnect: Api["socket"]["connect"];
let originalIoOn: Api["socket"]["io"]["on"];
let originalIoOff: Api["socket"]["io"]["off"];

before(async () => {
  await build({
    stdin: {
      contents: `
        export { default as ConnectionStatus } from "./client/src/components/ConnectionStatus.tsx";
        export { I18nProvider } from "./client/src/i18n/I18nProvider.tsx";
        export { socket } from "./client/src/socket.ts";
      `,
      resolveDir: repoRoot,
      sourcefile: "connection-status-entry.tsx",
      loader: "tsx",
    },
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    outfile: bundlePath,
    jsx: "automatic",
    define: {
      "import.meta.env.PROD": "false",
      "import.meta.env.DEV": "true",
      "import.meta.env.VITE_GAME_SERVER_URL": "undefined",
      "import.meta.env.VITE_PUBLIC_GAME_URL": "undefined",
    },
    external: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime"],
  });
  api = (await import(pathToFileURL(bundlePath).href)) as Api;
  api.socket.disconnect();
});

after(async () => {
  api?.socket.disconnect();
  api?.socket.close();
  await rm(bundlePath, { force: true });
});

beforeEach(() => {
  win = new Window({ url: "http://localhost/" });
  globalThis.window = win as unknown as Window & typeof globalThis.window;
  globalThis.document = win.document as unknown as Document;
  globalThis.HTMLElement = win.HTMLElement as unknown as typeof HTMLElement;
  globalThis.Node = win.Node as unknown as typeof Node;
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: win.navigator,
  });
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(win.navigator, "onLine", { configurable: true, get: () => true });

  manager = new EventEmitter();
  socketEmitter = new EventEmitter();
  connectCalls = 0;
  originalOn = api.socket.on.bind(api.socket);
  originalOff = api.socket.off.bind(api.socket);
  originalConnect = api.socket.connect.bind(api.socket);
  originalIoOn = api.socket.io.on.bind(api.socket.io);
  originalIoOff = api.socket.io.off.bind(api.socket.io);

  Object.defineProperty(api.socket, "connected", {
    configurable: true,
    get: () => false,
    set() {},
  });
  api.socket.on = ((event: string, handler: (...args: unknown[]) => void) => {
    socketEmitter.on(event, handler);
    return api.socket;
  }) as Api["socket"]["on"];
  api.socket.off = ((event: string, handler: (...args: unknown[]) => void) => {
    socketEmitter.off(event, handler);
    return api.socket;
  }) as Api["socket"]["off"];
  api.socket.connect = (() => {
    connectCalls += 1;
    Object.defineProperty(api.socket, "connected", {
      configurable: true,
      get: () => true,
      set() {},
    });
    socketEmitter.emit("connect");
    return api.socket;
  }) as Api["socket"]["connect"];
  api.socket.io.on = ((event: string, handler: (...args: unknown[]) => void) => {
    manager.on(event, handler);
    return api.socket.io;
  }) as Api["socket"]["io"]["on"];
  api.socket.io.off = ((event: string, handler: (...args: unknown[]) => void) => {
    manager.off(event, handler);
    return api.socket.io;
  }) as Api["socket"]["io"]["off"];

  host = win.document.createElement("div");
  win.document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  api.socket.on = originalOn;
  api.socket.off = originalOff;
  api.socket.connect = originalConnect;
  api.socket.io.on = originalIoOn;
  api.socket.io.off = originalIoOff;
  await win.happyDOM.close();
});

async function renderBanner(locale: "en" | "he" = "en") {
  await act(async () => {
    root.render(
      createElement(api.I18nProvider, { initial: locale }, createElement(api.ConnectionStatus)),
    );
  });
}

test("ConnectionStatus listens for offline, connect_error, and Retry via ensureConnected", () => {
  assert.match(source, /navigator\.onLine/);
  assert.match(source, /connect_error/);
  assert.match(source, /addEventListener\("offline"/);
  assert.match(source, /addEventListener\("online"/);
  assert.match(source, /ensureConnected/);
  assert.match(source, /className="btn connection-retry"/);
});

test("banner Retry button overrides global .btn width for a compact 360px row", () => {
  assert.match(css, /\.btn\.connection-retry/);
  const block = css.slice(css.indexOf(".connection-retry"), css.indexOf(".connection-retry:focus-visible"));
  assert.match(block, /width:\s*auto/);
  assert.match(block, /flex:\s*0\s+0\s+auto/);
  assert.match(block, /white-space:\s*nowrap/);
});

test("disconnected socket shows lost → reconnecting → unreachable with Retry", async () => {
  await renderBanner("en");
  assert.match(host.textContent ?? "", /Connection lost/);
  assert.equal(host.querySelector(".connection-retry"), null);

  await act(async () => {
    manager.emit("reconnect_attempt");
  });
  assert.match(host.textContent ?? "", /Reconnecting to server/);

  await act(async () => {
    manager.emit("reconnect_failed");
  });
  assert.match(host.textContent ?? "", /Unable to reach server/);
  const retry = host.querySelector(".connection-retry");
  assert.ok(retry);
  assert.match(retry.textContent ?? "", /Retry/);

  const before = connectCalls;
  await act(async () => {
    retry.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
  });
  assert.ok(connectCalls > before);
  // Mock ensureConnected emits connect immediately → banner clears (no "restored" flash).
  assert.equal(host.querySelector(".connection-banner.tone-ok"), null);
  assert.doesNotMatch(host.textContent ?? "", /Back online|החיבור חזר/);
});

test("socket connect hides the unreachable banner without a restored banner", async () => {
  await renderBanner("en");
  await act(async () => {
    manager.emit("reconnect_failed");
  });
  assert.ok(host.querySelector(".connection-banner.tone-bad"));

  await act(async () => {
    socketEmitter.emit("connect");
  });
  assert.equal(host.querySelector(".connection-banner"), null);
  assert.doesNotMatch(host.textContent ?? "", /Back online|החיבור חזר/);
});

test("red offline banner stays hidden while document is hidden", async () => {
  Object.defineProperty(win.document, "visibilityState", {
    configurable: true,
    get: () => "hidden",
  });
  await renderBanner("en");
  await act(async () => {
    manager.emit("reconnect_failed");
  });
  assert.equal(host.querySelector(".connection-banner.tone-bad"), null);
});

test("foreground resume uses a 4–5s grace before showing red offline", () => {
  assert.match(source, /4500/);
  assert.match(source, /visibilitychange/);
  assert.match(source, /appStateChange/);
  assert.doesNotMatch(source, /"back"|backOnline/);
});

test("navigator offline shows the unreachable banner in Hebrew RTL", async () => {
  Object.defineProperty(win.navigator, "onLine", { configurable: true, get: () => false });
  await renderBanner("he");
  assert.match(host.textContent ?? "", /אין גישה לשרת/);
  assert.match(host.querySelector(".connection-retry")?.textContent ?? "", /נסו שוב/);
  assert.equal(win.document.documentElement.lang, "he");
  assert.equal(win.document.documentElement.dir, "rtl");
});

test("browser offline event promotes the banner to unreachable with Retry", async () => {
  await renderBanner("en");
  await act(async () => {
    win.dispatchEvent(new win.Event("offline"));
  });
  assert.ok(host.querySelector(".connection-banner.tone-bad"));
  assert.ok(host.querySelector(".connection-retry"));
});
