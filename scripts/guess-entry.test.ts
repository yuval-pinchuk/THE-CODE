import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { build } from "esbuild";
import { Window } from "happy-dom";
import { createElement, act, type ComponentType, type ReactNode } from "react";
import { createRoot } from "react-dom/client";

function slots(host: HTMLElement): HTMLButtonElement[] {
  return [...host.querySelectorAll<HTMLButtonElement>(".guess-slot")];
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

test("guess slots accept digits in any order, clear on tap, and advance to the next empty slot", async () => {
  const bundlePath = path.join(import.meta.dirname, ".guess-entry-entry.mjs");
  await build({
    stdin: {
      contents: `
        export { default as GuessPanel } from "./client/src/components/GuessPanel.tsx";
        export { I18nProvider } from "./client/src/i18n/I18nProvider.tsx";
      `,
      resolveDir: path.join(import.meta.dirname, ".."),
      sourcefile: "guess-entry-entry.tsx",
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
  const GuessPanel = mod.GuessPanel as ComponentType<Record<string, unknown>>;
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
  let submitted: number[] | null = null;

  try {
    await act(async () => {
      root.render(
        createElement(GuessPanel, {
          myTurn: true,
          crossed: null,
          queued: null,
          onGuess: (_axis, _index, values) => {
            submitted = [...values];
          },
          onQueue: () => {},
          onCancelQueue: () => {},
          onOpenSolve: () => {},
        }),
      );
    });

    const submit = () => host.querySelector<HTMLButtonElement>("[data-guide='guess-submit']");
    assert.equal(submit()?.disabled, true);

    const grid = () => slots(host as unknown as HTMLElement);
    assert.equal(grid()[0]?.getAttribute("aria-selected"), "true");
    assert.ok(grid()[0]?.classList.contains("active"));
    assert.match(grid()[0]?.getAttribute("aria-label") ?? "", /Slot 1, empty, selected/);

    await click(grid()[2]);
    assert.equal(grid()[2]?.getAttribute("aria-selected"), "true");
    assert.ok(grid()[2]?.classList.contains("active"));
    await click(digit(host as unknown as HTMLElement, 9));
    assert.equal(grid()[2]?.textContent, "9");
    assert.equal(grid()[0]?.getAttribute("aria-selected"), "true");
    assert.equal(submit()?.disabled, true);

    await click(grid()[1]);
    await click(digit(host as unknown as HTMLElement, 4));
    assert.equal(grid()[1]?.textContent, "4");
    assert.equal(grid()[0]?.textContent, "·");
    assert.equal(grid()[0]?.getAttribute("aria-selected"), "true");
    assert.equal(submit()?.disabled, true);

    await click(grid()[1]);
    assert.equal(grid()[1]?.textContent, "·");
    assert.equal(grid()[0]?.getAttribute("aria-selected"), "true");

    await click(grid()[1]);
    await click(digit(host as unknown as HTMLElement, 4));
    assert.equal(grid()[1]?.textContent, "4");
    await click(digit(host as unknown as HTMLElement, 2));
    assert.deepEqual(
      grid().map((slot) => slot.textContent),
      ["2", "4", "9"],
    );
    assert.equal(submit()?.disabled, true);

    await click(host.querySelector<HTMLButtonElement>("[data-guide='line-X']")!);
    assert.equal(submit()?.disabled, false);
    await click(submit()!);
    assert.deepEqual(submitted, [2, 4, 9]);

    await act(async () => {
      root.render(
        createElement(
          I18nProvider,
          { initial: "he" },
          createElement(GuessPanel, {
            myTurn: true,
            crossed: null,
            queued: null,
            onGuess: () => {},
            onQueue: () => {},
            onCancelQueue: () => {},
            onOpenSolve: () => {},
          }),
        ),
      );
    });
    const hebrew = slots(host as unknown as HTMLElement);
    assert.equal(hebrew[0]?.getAttribute("aria-selected"), "true");
    assert.ok(hebrew[0]?.classList.contains("active"));
    assert.match(hebrew[0]?.getAttribute("aria-label") ?? "", /מקום 1, ריק, נבחר/);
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
