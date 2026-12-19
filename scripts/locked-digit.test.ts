import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { build } from "esbuild";
import { Window } from "happy-dom";
import { createElement, act, type ComponentType, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";

const css = readFileSync(path.join(import.meta.dirname, "../client/src/styles/global.css"), "utf8");

async function click(node: Element | null | undefined) {
  assert.ok(node instanceof window.HTMLElement);
  await act(async () => {
    node.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  });
}

test("a locked cell is one large digit in vs-computer and against a person", async () => {
  const bigRule = css.slice(css.indexOf(".deduction-cell.locked .deduction-big-digit"));
  assert.match(bigRule, /font-size:\s*2\.75rem/);
  assert.match(bigRule, /width:\s*100%/);
  assert.match(bigRule, /height:\s*100%/);
  assert.doesNotMatch(css, /\.deduction-mini-digit\.is-locked/);

  const bundlePath = path.join(import.meta.dirname, ".locked-digit-entry.mjs");
  await build({
    stdin: {
      contents: `
        export { default as DeductionMatrix, NotesIntro } from "./client/src/components/DeductionMatrix.tsx";
        export { I18nProvider } from "./client/src/i18n/I18nProvider.tsx";
      `,
      resolveDir: path.join(import.meta.dirname, ".."),
      sourcefile: "locked-digit-entry.tsx",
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
  const DeductionMatrix = mod.DeductionMatrix as ComponentType<{ storageKey: string }>;
  const NotesIntro = mod.NotesIntro as ComponentType<{ name: string | null; bot?: boolean }>;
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
  const root: Root = createRoot(host);

  async function render(node: ReactNode) {
    await act(async () => {
      root.render(node);
    });
  }

  try {
    const modes = [
      { bot: true, name: "Computer", key: "locked-digit-bot" },
      { bot: false, name: "Dana", key: "locked-digit-human" },
    ] as const;
    for (const mode of modes) {
      await render(
        createElement(
          I18nProvider,
          { initial: "en" },
          createElement(
            "div",
            null,
            createElement(NotesIntro, { name: mode.name, bot: mode.bot }),
            createElement(DeductionMatrix, { storageKey: mode.key }),
          ),
        ),
      );
      const digits = () => [...host.querySelectorAll<HTMLButtonElement>("[data-cell='A-X'] .deduction-mini-digit")];
      for (let i = 0; i < 8; i++) await click(digits()[i]);
      const cell = host.querySelector("[data-cell='A-X']");
      const big = cell?.querySelector(".deduction-big-digit");
      assert.equal(big?.textContent, "9", mode.key);
      assert.equal(cell?.querySelector(".deduction-mini"), null, mode.key);
      assert.equal(cell?.querySelectorAll(".deduction-mini-digit").length, 0, mode.key);
      assert.equal(cell?.querySelectorAll(".deduction-big-digit").length, 1, mode.key);
      assert.equal(host.querySelectorAll("[data-cell='B-X'] .deduction-mini-digit").length, 9, mode.key);
    }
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

import { emptyNotes, lockDigit } from "../client/src/notesBoard.ts";

test("lockDigit locks a cell directly, auto-crosses other cells, and cascades sole survivors", () => {
  const base = emptyNotes();
  const res = lockDigit(base, 0, 0, 4); // digit 5 in A-X
  assert.equal(res.notes.locked[0][0], 5);
  assert.deepEqual(res.event, { type: "lock", digit: 5, col: "A", row: "X" });
  for (let d = 0; d < 9; d++) {
    assert.equal(res.notes.crossed[0][0][d], d !== 4);
  }
  // Auto-crossed in every other cell
  assert.equal(res.notes.crossed[0][1][4], true);
  assert.equal(res.notes.auto[0][1][4], true);
});

test("1000ms long-press locks a mini digit into a big digit; short press and cancel/move do not", async () => {
  const repoRoot = path.join(import.meta.dirname, "..");
  const bundlePath = path.join(repoRoot, "scripts/.locked-digit-longpress-entry.mjs");
  await build({
    stdin: {
      contents: `
        export { default as DeductionMatrix, LONG_PRESS_LOCK_MS } from "./client/src/components/DeductionMatrix.tsx";
        export { I18nProvider } from "./client/src/i18n/I18nProvider.tsx";
      `,
      resolveDir: repoRoot,
      sourcefile: "locked-digit-longpress-entry.tsx",
      loader: "tsx",
    },
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    outfile: bundlePath,
    jsx: "automatic",
    alias: { "@shared": path.join(repoRoot, "shared") },
    external: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime"],
  });

  const mod = await import(pathToFileURL(bundlePath).href + `?lp=${Date.now()}`);
  const DeductionMatrix = mod.DeductionMatrix as (props: Record<string, unknown>) => unknown;
  const I18nProvider = mod.I18nProvider as (props: Record<string, unknown>) => unknown;
  assert.equal(mod.LONG_PRESS_LOCK_MS, 1000);

  const win = new Window({ url: "http://localhost/" });
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    HTMLElement: globalThis.HTMLElement,
    Node: globalThis.Node,
    MouseEvent: globalThis.MouseEvent,
    PointerEvent: globalThis.PointerEvent,
    navigator: globalThis.navigator,
  };
  globalThis.window = win as unknown as Window & typeof globalThis.window;
  globalThis.document = win.document as unknown as Document;
  globalThis.HTMLElement = win.HTMLElement as unknown as typeof HTMLElement;
  globalThis.Node = win.Node as unknown as typeof Node;
  globalThis.MouseEvent = win.MouseEvent as unknown as typeof MouseEvent;
  globalThis.PointerEvent = win.PointerEvent as unknown as typeof PointerEvent;
  Object.defineProperty(globalThis, "navigator", { value: win.navigator, configurable: true });
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root: Root = createRoot(host);

  try {
    await act(async () => {
      root.render(
        createElement(
          I18nProvider,
          { initial: "en" },
          createElement(DeductionMatrix, { storageKey: "locked-digit-longpress-test" }),
        ),
      );
    });

    const miniDigit = (cell: string, index: number) =>
      host.querySelectorAll<HTMLButtonElement>(`[data-cell='${cell}'] .deduction-mini-digit`)[index];

    // 1. Short press (< 1000ms) must NOT lock
    await act(async () => {
      miniDigit("A-X", 2).dispatchEvent(new win.PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "touch", clientX: 10, clientY: 10 }));
      await new Promise((r) => setTimeout(r, 300));
      miniDigit("A-X", 2).dispatchEvent(new win.PointerEvent("pointerup", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 800));
    });
    assert.equal(host.querySelector("[data-cell='A-X'] .deduction-big-digit"), null);

    // 2. Pointer move > 10px cancels long-press
    await act(async () => {
      miniDigit("B-X", 3).dispatchEvent(new win.PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "touch", clientX: 10, clientY: 10 }));
      await new Promise((r) => setTimeout(r, 200));
      miniDigit("B-X", 3).dispatchEvent(new win.PointerEvent("pointermove", { bubbles: true, clientX: 30, clientY: 10 }));
      await new Promise((r) => setTimeout(r, 900));
    });
    assert.equal(host.querySelector("[data-cell='B-X'] .deduction-big-digit"), null);

    // 3. Pointer cancel cancels long-press
    await act(async () => {
      miniDigit("C-X", 4).dispatchEvent(new win.PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "touch", clientX: 10, clientY: 10 }));
      await new Promise((r) => setTimeout(r, 200));
      miniDigit("C-X", 4).dispatchEvent(new win.PointerEvent("pointercancel", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 900));
    });
    assert.equal(host.querySelector("[data-cell='C-X'] .deduction-big-digit"), null);

    // 4. Full 1000ms continuous press locks digit 7 in A-X into a big digit
    await act(async () => {
      miniDigit("A-X", 6).dispatchEvent(new win.PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "touch", clientX: 10, clientY: 10 }));
      await new Promise((r) => setTimeout(r, 1100));
    });
    const big = host.querySelector<HTMLButtonElement>("[data-cell='A-X'] .deduction-big-digit");
    assert.equal(big?.textContent, "7");
    assert.equal(host.querySelector("[role='status']")?.textContent, "7 locked in cell A X");

    // Trailing click from the same long-press gesture must NOT immediately unlock it
    await act(async () => {
      big?.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
    });
    assert.equal(host.querySelector("[data-cell='A-X'] .deduction-big-digit")?.textContent, "7");

    // A fresh tap (pointerdown + click) unlocks as expected
    await act(async () => {
      big?.dispatchEvent(new win.PointerEvent("pointerdown", { bubbles: true, button: 0 }));
      big?.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
    });
    assert.equal(host.querySelector("[data-cell='A-X'] .deduction-big-digit"), null);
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
    globalThis.PointerEvent = previous.PointerEvent;
    Object.defineProperty(globalThis, "navigator", { value: previous.navigator, configurable: true });
  }
});
