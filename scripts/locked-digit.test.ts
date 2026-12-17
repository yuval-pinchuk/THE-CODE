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
