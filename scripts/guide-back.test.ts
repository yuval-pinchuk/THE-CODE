import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { Window } from "happy-dom";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

const domGlobals = [
  "document",
  "navigator",
  "HTMLElement",
  "HTMLButtonElement",
  "HTMLInputElement",
  "HTMLFormElement",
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
  "PointerEvent",
  "DOMParser",
  "Range",
  "DOMRect",
  "getComputedStyle",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "matchMedia",
  "performance",
  "ResizeObserver",
  "sessionStorage",
  "localStorage",
] as const;

let dom: Window;
let GuidePlay: (props: { onFinish: () => void }) => unknown;
let socket: { io: { reconnection: (on: boolean) => void }; disconnect: () => void; close: () => void };
let finished = 0;

function installBox() {
  const box = {
    x: 8,
    y: 80,
    top: 80,
    left: 8,
    right: 56,
    bottom: 128,
    width: 48,
    height: 48,
    toJSON() {
      return {};
    },
  };
  HTMLElement.prototype.getBoundingClientRect = () => box;
  const scroll = () => {};
  if (typeof window.scrollBy !== "function") window.scrollBy = scroll;
  if (typeof HTMLElement.prototype.scrollBy !== "function") {
    HTMLElement.prototype.scrollBy = scroll;
  }
  if (typeof HTMLElement.prototype.scrollIntoView !== "function") {
    HTMLElement.prototype.scrollIntoView = scroll;
  }
}

function coachTitle() {
  return document.querySelector("#coach-title")?.textContent ?? "";
}

function coachBody() {
  return document.querySelector(".coach-card .lobby-lead")?.textContent ?? "";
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

async function waitFor(pred: () => boolean, label: string) {
  const start = Date.now();
  while (Date.now() - start < 5000) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 40));
    });
    if (pred()) return;
  }
  throw new Error(`timed out waiting for ${label}\n---\n${document.body.textContent?.slice(0, 500)}`);
}

function button(label: string): HTMLButtonElement | undefined {
  return [...document.querySelectorAll("button")].find(
    (el) => el.textContent?.trim() === label,
  ) as HTMLButtonElement | undefined;
}

async function clickLabel(label: string) {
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

async function clickSelector(selector: string) {
  await waitFor(() => document.querySelector(selector) instanceof HTMLElement, selector);
  const el = document.querySelector(selector);
  assert.ok(el instanceof HTMLElement, selector);
  await act(async () => {
    el.click();
  });
}

before(async () => {
  dom = new Window({ url: "http://localhost:5173/#howto", width: 390, height: 844 });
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
  installBox();

  const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const outfile = path.join(projectRoot, "scripts/.guide-back-entry.mjs");
  await build({
    stdin: {
      contents: `
        export { default as GuidePlay } from "./client/src/screens/GuidePlay.tsx";
        export { socket } from "./client/src/socket.ts";
      `,
      resolveDir: projectRoot,
      sourcefile: "guide-back-entry.tsx",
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
  GuidePlay = mod.GuidePlay;
  socket = mod.socket;
  socket.io.reconnection(false);
  socket.disconnect();
});

after(async () => {
  socket?.disconnect();
  socket?.close();
  await dom?.happyDOM?.close();
  const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  await rm(path.join(projectRoot, "scripts/.guide-back-entry.mjs"), { force: true });
});

test("Back walks the guide, including elim to guess to elim, without skipping or auto-advancing", async () => {
  finished = 0;
  const mounted = await mount(createElement(GuidePlay, { onFinish: () => { finished += 1; } }));
  try {
    await waitFor(() => coachTitle() === "Hide your 3×3 lock", "step 1");
    assert.equal(button("Back"), undefined);
    assert.ok(document.querySelector(".coach-top .coach-skip"));
    assert.equal(document.querySelector(".coach-nav .coach-skip"), null);
    const skip = document.querySelector(".coach-skip");
    assert.ok(skip instanceof HTMLElement);
    assert.equal(skip.textContent?.trim(), "Skip");

    await clickLabel("Next");
    await waitFor(() => coachTitle() === "Fill the grid", "step 2");
    assert.deepEqual(
      [...document.querySelectorAll(".coach-nav button")].map((el) => el.textContent?.trim()),
      ["Back"],
    );
    assert.ok(document.querySelector(".coach-hint"));

    await clickLabel("Back");
    await waitFor(() => coachTitle() === "Hide your 3×3 lock", "back to step 1");
    assert.equal(button("Back"), undefined);
    assert.equal(finished, 0);

    await clickLabel("Next");
    await waitFor(() => coachTitle() === "Fill the grid", "step 2 again");
    await clickSelector('[data-guide="setup-random"]');
    await waitFor(() => coachTitle() === "Lock it in", "step 3");
    await clickLabel("Back");
    await waitFor(() => coachTitle() === "Fill the grid", "back to fill");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 500));
    });
    assert.equal(coachTitle(), "Fill the grid");
    assert.ok(document.querySelector(".coach-card"));
    assert.deepEqual(
      [...document.querySelectorAll(".coach-nav button")].map((el) => el.textContent?.trim()),
      ["Back", "Next"],
    );

    await clickLabel("Next");
    await waitFor(() => coachTitle() === "Lock it in", "forward to lock");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 350));
    });
    assert.equal(coachTitle(), "Lock it in");

    await clickSelector('[data-guide="setup-lock"]');
    await waitFor(() => coachTitle() === "Guess a line", "step 4");
    await clickLabel("Back");
    await waitFor(() => coachTitle() === "Lock it in", "back to lock after playing");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 350));
    });
    assert.equal(coachTitle(), "Lock it in");
    assert.ok(document.querySelector(".coach-card"));
    await clickLabel("Next");
    await waitFor(() => coachTitle() === "Guess a line", "forward to guess");

    await clickLabel("Back");
    await waitFor(() => coachTitle() === "Lock it in", "back once after lock");
    await clickLabel("Back");
    await waitFor(() => coachTitle() === "Fill the grid", "back twice after lock");
    assert.equal(document.querySelector('[data-guide="setup-random"]'), null);
    assert.equal(finished, 0);
    const backBtn = button("Back");
    assert.ok(backBtn?.classList.contains("coach-back"));
    assert.equal(backBtn?.classList.contains("btn-primary"), false);
    await clickLabel("Next");
    await waitFor(() => coachTitle() === "Lock it in", "next after double back continues");
    assert.equal(finished, 0);
    assert.equal(document.querySelector('[data-guide="setup-lock"]'), null);
    await clickLabel("Next");
    await waitFor(() => coachTitle() === "Guess a line", "next from lock stays in the guide");
    assert.equal(finished, 0);
    assert.ok(document.querySelector(".coach-card"));

    await clickSelector('[data-guide="line-X"]');
    for (const digit of ["1", "2", "3"]) {
      const tray = [...document.querySelectorAll('[data-guide="guess-panel"] .digit-chip')].find(
        (el) => el.textContent?.trim() === digit,
      );
      assert.ok(tray instanceof HTMLElement, digit);
      await act(async () => {
        tray.click();
      });
    }
    await clickSelector('[data-guide="guess-submit"]');
    await clickLabel("Continue");
    await waitFor(() => coachTitle() === "One silver", "step 5");
    assert.match(coachBody(), /0 gold, 1 silver/);
    assert.match(coachBody(), /silver medal/);
    assert.match(coachBody(), /Tap 1 in AX/);
    assert.equal(finished, 0);

    await clickLabel("Back");
    await waitFor(() => coachTitle() === "Guess a line", "step 5 back to step 4");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
    assert.equal(coachTitle(), "Guess a line");
    assert.ok(document.querySelector(".coach-card"));

    await clickLabel("Next");
    await waitFor(() => coachTitle() === "One silver", "step 4 next to step 5");
    assert.match(coachBody(), /Tap 1 in AX/);
    assert.match(coachBody(), /not in this position/);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
    assert.equal(coachTitle(), "One silver");
    assert.ok(document.querySelector(".coach-hole"));
    assert.equal(finished, 0);

    await clickSelector('[data-guide="note-XA-1"]');
    await waitFor(() => coachTitle() === "History", "step 6");
    assert.equal(
      coachBody(),
      "Every guess and its coins live here. Tap a guess to mark or cross out what you decide from your other guesses.",
    );
    assert.doesNotMatch(coachBody(), /reveal which digit earned the medal/);

    await clickLabel("Back");
    await waitFor(() => coachTitle() === "One silver", "history back to elim");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
    assert.equal(coachTitle(), "One silver");
    assert.ok(document.querySelector(".coach-card"));
    await clickLabel("Next");
    await waitFor(() => coachTitle() === "History", "elim next to history");

    await clickLabel("Next");
    await waitFor(() => coachTitle() === "Solve", "step 7");
    await clickLabel("Back");
    await waitFor(() => coachTitle() === "History", "back to history");
    await clickLabel("Next");
    await waitFor(() => coachTitle() === "Solve", "forward to solve");
    await clickLabel("Finish");
    await waitFor(() => coachTitle().includes("ready"), "step 8");
    await clickLabel("Back");
    await waitFor(() => coachTitle() === "Solve", "back from done");
    assert.equal(finished, 0);
    assert.ok(document.querySelector(".coach-card"));
    assert.equal(mounted.seen.length, 0, String(mounted.seen[0]));
  } finally {
    await mounted.unmount();
  }
});
