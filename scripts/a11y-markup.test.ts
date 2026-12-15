import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { after, before, describe, test } from "node:test";
import { build } from "esbuild";
import { Window } from "happy-dom";
import { createElement, act, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { useDialogA11y } from "../client/src/useDialogA11y.ts";

const css = readFileSync(path.join(import.meta.dirname, "../client/src/styles/global.css"), "utf8");

describe("accessibility markup", () => {
  let win: Window;
  let host: HTMLDivElement;
  let root: Root;
  let COL_LABELS: readonly string[];
  let ROW_LABELS: readonly string[];
  let HOLD_LOCK_HINT_KEY: string;
  let ConfirmDialog: ComponentType<{
    message: string;
    confirmLabel: "Leave" | "Restart" | "Remove";
    onCancel: () => void;
    onConfirm: () => void;
  }>;
  let DeductionMatrix: ComponentType<{ storageKey: string; editorCell?: { row: number; col: number } | null }>;
  let HistoryCoinMarksModal: ComponentType<Record<string, unknown>>;
  let LabeledGrid: ComponentType<{ values: (number | null)[][] }>;
  let SolveCelebration: ComponentType<Record<string, unknown>>;
  let LearnPrompt: ComponentType<{ onYes: () => void; onNo: () => void }>;
  let bundledUseDialogA11y: typeof useDialogA11y;
  let Coach: ComponentType<{
    step: number;
    total: number;
    title: string;
    body: string;
    target: string | null;
    onSkip: () => void;
  }>;
  const bundlePath = path.join(import.meta.dirname, ".a11y-markup-entry.mjs");
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    HTMLElement: globalThis.HTMLElement,
    Node: globalThis.Node,
    KeyboardEvent: globalThis.KeyboardEvent,
    MouseEvent: globalThis.MouseEvent,
    PointerEvent: globalThis.PointerEvent,
    getComputedStyle: globalThis.getComputedStyle,
    navigator: globalThis.navigator,
  };

  before(async () => {
    await build({
      stdin: {
        contents: `
          export { default as ConfirmDialog } from "./client/src/components/ConfirmDialog.tsx";
          export { default as DeductionMatrix, HOLD_LOCK_HINT_KEY } from "./client/src/components/DeductionMatrix.tsx";
          export { default as HistoryCoinMarksModal } from "./client/src/components/HistoryCoinMarksModal.tsx";
          export { default as LabeledGrid } from "./client/src/components/LabeledGrid.tsx";
          export { default as SolveCelebration } from "./client/src/components/SolveCelebration.tsx";
          export { default as LearnPrompt } from "./client/src/screens/LearnPrompt.tsx";
          export { default as Coach } from "./client/src/screens/Coach.tsx";
          export { useDialogA11y } from "./client/src/useDialogA11y.ts";
          export { COL_LABELS, ROW_LABELS } from "./shared/types.ts";
        `,
        resolveDir: path.join(import.meta.dirname, ".."),
        sourcefile: "a11y-markup-entry.tsx",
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
    COL_LABELS = mod.COL_LABELS;
    ROW_LABELS = mod.ROW_LABELS;
    HOLD_LOCK_HINT_KEY = mod.HOLD_LOCK_HINT_KEY;
    ConfirmDialog = mod.ConfirmDialog;
    DeductionMatrix = mod.DeductionMatrix;
    HistoryCoinMarksModal = mod.HistoryCoinMarksModal;
    LabeledGrid = mod.LabeledGrid;
    SolveCelebration = mod.SolveCelebration;
    LearnPrompt = mod.LearnPrompt;
    Coach = mod.Coach;
    bundledUseDialogA11y = mod.useDialogA11y;
    win = new Window({ url: "http://localhost/" });
    globalThis.window = win as unknown as Window & typeof globalThis.window;
    globalThis.document = win.document as unknown as Document;
    globalThis.HTMLElement = win.HTMLElement as unknown as typeof HTMLElement;
    globalThis.Node = win.Node as unknown as typeof Node;
    globalThis.KeyboardEvent = win.KeyboardEvent as unknown as typeof KeyboardEvent;
    globalThis.MouseEvent = win.MouseEvent as unknown as typeof MouseEvent;
    globalThis.PointerEvent = win.PointerEvent as unknown as typeof PointerEvent;
    globalThis.getComputedStyle = win.getComputedStyle.bind(win) as typeof getComputedStyle;
    Object.defineProperty(globalThis, "navigator", { value: win.navigator, configurable: true });
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = win.document.createElement("div");
    win.document.body.appendChild(host);
    root = createRoot(host);
  });

  after(async () => {
    await act(async () => {
      root.unmount();
    });
    await win.happyDOM.close();
    globalThis.window = previous.window;
    globalThis.document = previous.document;
    globalThis.HTMLElement = previous.HTMLElement;
    globalThis.Node = previous.Node;
    globalThis.KeyboardEvent = previous.KeyboardEvent;
    globalThis.MouseEvent = previous.MouseEvent;
    globalThis.PointerEvent = previous.PointerEvent;
    globalThis.getComputedStyle = previous.getComputedStyle;
    Object.defineProperty(globalThis, "navigator", { value: previous.navigator, configurable: true });
    await rm(bundlePath, { force: true });
  });

  async function render(node: ReturnType<typeof createElement>) {
    await act(async () => {
      root.render(node);
    });
  }

  test("grid cells name the column, row, and value", async () => {
    await render(createElement(LabeledGrid, {
      values: [
        [5, null, null],
        [null, null, null],
        [null, null, null],
      ],
    }));
    const buttons = [...host.querySelectorAll("button")];
    assert.equal(buttons.length, 9);
    assert.equal(buttons[0].getAttribute("aria-label"), `Cell ${COL_LABELS[0]}-${ROW_LABELS[0]}: 5`);
    assert.equal(buttons[1].getAttribute("aria-label"), `Cell ${COL_LABELS[1]}-${ROW_LABELS[0]}, empty`);
    assert.ok(buttons.every((button) => (button.getAttribute("aria-label") ?? "").length > 0));
  });

  test("hold-to-lock hint dismisses once through safe storage", async () => {
    win.localStorage.removeItem(HOLD_LOCK_HINT_KEY);
    await render(createElement(DeductionMatrix, { storageKey: "a11y-notes" }));
    const hint = host.querySelector("[data-hold-hint='open']");
    assert.ok(hint);
    assert.match(hint.textContent ?? "", /Long press = lock/);
    const dismiss = [...host.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Dismiss");
    assert.ok(dismiss);
    await act(async () => {
      dismiss.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
    });
    assert.equal(host.querySelector("[data-hold-hint='open']"), null);
    assert.equal(win.localStorage.getItem(HOLD_LOCK_HINT_KEY), "1");
    await render(createElement(DeductionMatrix, { storageKey: "a11y-notes-2" }));
    assert.equal(host.querySelector("[data-hold-hint='open']"), null);
  });

  test("opening a cell keeps mark and does not drop the nine digits", async () => {
    win.localStorage.setItem(HOLD_LOCK_HINT_KEY, "1");
    await render(createElement(DeductionMatrix, { storageKey: "a11y-notes-mark" }));
    const cell = [...host.querySelectorAll("button")].find((button) =>
      button.getAttribute("aria-label") === "123456789 Cell A-X: all digits. Tap to edit notes.",
    );
    assert.ok(cell);
    const minis = cell.querySelectorAll(".deduction-mini-digit");
    assert.deepEqual([...minis].map((node) => node.textContent), ["1", "2", "3", "4", "5", "6", "7", "8", "9"]);
    await act(async () => {
      cell.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
    });
    const digits = [...host.querySelectorAll(".deduction-editor-grid .deduction-digit")];
    assert.equal(digits.length, 9);
    assert.equal(digits[0].getAttribute("aria-label"), "Toggle 1 in A-X. Hold to lock.");
    await act(async () => {
      digits[0].dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
    });
    const crossed = host.querySelector(".deduction-editor-grid .deduction-digit");
    assert.ok(crossed?.classList.contains("out"));
    const marked = [...host.querySelectorAll("button")].find((button) =>
      button.getAttribute("aria-label") ===
        "123456789 Cell A-X: 2, 3, 4, 5, 6, 7, 8, 9 remaining. Tap to edit notes.",
    );
    assert.ok(marked);
  });

  test("a second tap on the selected cell closes the editor", async () => {
    win.localStorage.setItem(HOLD_LOCK_HINT_KEY, "1");
    await render(createElement(DeductionMatrix, { storageKey: "a11y-notes-toggle" }));
    const cellLabel = "123456789 Cell A-X: all digits. Tap to edit notes.";
    const cell = () =>
      [...host.querySelectorAll("button")].find((button) => button.getAttribute("aria-label") === cellLabel);
    assert.ok(cell());
    await act(async () => {
      cell()?.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
    });
    assert.equal(host.querySelectorAll(".deduction-editor-grid .deduction-digit").length, 9);
    await act(async () => {
      cell()?.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
    });
    assert.equal(host.querySelector(".deduction-editor"), null);
    const closed = cell();
    assert.ok(closed);
    assert.equal(closed.getAttribute("aria-expanded"), "false");
    assert.equal(closed.querySelectorAll(".deduction-mini-digit.out").length, 0);
  });

  test("opening the digit editor scrolls the minimum and leaves focus on the cell", async () => {
    win.localStorage.setItem(HOLD_LOCK_HINT_KEY, "1");
    const proto = win.HTMLElement.prototype;
    const previousScroll = proto.scrollIntoView;
    const previousRect = proto.getBoundingClientRect;
    const previousViewport = win.visualViewport;
    const previousMatch = win.matchMedia;
    let seen: ScrollIntoViewOptions | undefined;
    let calls = 0;
    const queries = { reduce: true };
    proto.scrollIntoView = function (arg?: boolean | ScrollIntoViewOptions) {
      if (this.id !== "deduction-editor" || !arg || typeof arg !== "object") return;
      calls += 1;
      seen = arg;
    };
    proto.getBoundingClientRect = function () {
      if (this.id === "deduction-editor") return new win.DOMRect(0, 900, 320, 180);
      return previousRect.call(this);
    };
    win.matchMedia = ((query: string) => ({
      matches: query.includes("reduce") ? queries.reduce : false,
      media: query,
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() { return false; },
      onchange: null,
      addListener() {},
      removeListener() {},
    })) as typeof win.matchMedia;
    Object.defineProperty(win, "visualViewport", {
      configurable: true,
      value: { offsetTop: 0, height: 400, addEventListener() {}, removeEventListener() {} },
    });
    const cellLabel = "123456789 Cell A-X: all digits. Tap to edit notes.";
    try {
      await render(createElement(DeductionMatrix, { storageKey: "a11y-notes-scroll" }));
      const cell = () =>
        [...host.querySelectorAll("button")].find((button) => button.getAttribute("aria-label") === cellLabel);
      assert.ok(cell());
      cell()?.focus();
      await act(async () => {
        cell()?.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
      });
      assert.equal(seen?.block, "nearest");
      assert.equal(seen?.behavior, "auto");
      assert.equal(document.activeElement, cell());

      queries.reduce = false;
      calls = 0;
      seen = undefined;
      await act(async () => {
        cell()?.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
      });
      await act(async () => {
        cell()?.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
      });
      assert.equal(seen?.behavior, "smooth");
      assert.equal(document.activeElement, cell());

      proto.getBoundingClientRect = function () {
        if (this.id === "deduction-editor") return new win.DOMRect(0, 40, 320, 180);
        return previousRect.call(this);
      };
      calls = 0;
      await act(async () => {
        cell()?.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
      });
      await act(async () => {
        cell()?.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
      });
      assert.equal(calls, 0);
    } finally {
      proto.scrollIntoView = previousScroll;
      proto.getBoundingClientRect = previousRect;
      win.matchMedia = previousMatch;
      Object.defineProperty(win, "visualViewport", { configurable: true, value: previousViewport });
    }
  });

  test("pinned editor cell exposes the guide target", async () => {
    win.localStorage.setItem(HOLD_LOCK_HINT_KEY, "1");
    await render(createElement(DeductionMatrix, {
      storageKey: "a11y-notes-guide",
      editorCell: { row: 1, col: 2 },
    }));
    const target = host.querySelector("[data-guide='note-YC-4']");
    assert.ok(target);
    assert.equal(target.getAttribute("aria-label"), "Toggle 4 in C-Y. Hold to lock.");
  });

  test("confirm dialog restores focus and closes on Escape", async () => {
    const opener = win.document.createElement("button");
    opener.textContent = "Restart";
    win.document.body.appendChild(opener);
    opener.focus();
    let closed = false;
    await render(createElement(ConfirmDialog, {
      message: "Restart this game?",
      confirmLabel: "Restart",
      onCancel: () => {
        closed = true;
      },
      onConfirm: () => {},
    }));
    const dialog = host.querySelector("[role='dialog']");
    assert.equal(dialog?.getAttribute("aria-labelledby"), "confirm-dialog-title");
    assert.equal(document.activeElement, host.querySelector("button"));
    dialog?.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    assert.equal(closed, true);
    await render(createElement("div"));
    assert.equal(document.activeElement, opener);
    opener.remove();
  });

  test("Escape closes Leave-confirm and leaves the Solve dialog open", async () => {
    let solveClosed = 0;
    let confirmClosed = 0;
    function SolveDialog() {
      const ref = bundledUseDialogA11y(true, () => {
        solveClosed += 1;
      });
      return createElement(
        "div",
        { ref, className: "modal-backdrop", role: "dialog", "aria-label": "Solve" },
        createElement("button", { type: "button" }, "Close"),
      );
    }
    await render(createElement(
      "div",
      null,
      createElement(SolveDialog),
      createElement(ConfirmDialog, {
        message: "Leave this game?",
        confirmLabel: "Leave",
        onCancel: () => {
          confirmClosed += 1;
        },
        onConfirm: () => {},
      }),
    ));
    document.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    assert.equal(confirmClosed, 1);
    assert.equal(solveClosed, 0);
    assert.ok(host.querySelector("[aria-label='Solve']"));
  });

  test("the confirm dialog is painted after the game so it is the top layer", () => {
    const app = readFileSync(path.join(import.meta.dirname, "../client/src/App.tsx"), "utf8");
    const game = app.lastIndexOf("<Game");
    const confirm = app.lastIndexOf("<ConfirmDialog");
    assert.ok(game > 0 && confirm > game, "ConfirmDialog must follow Game in the document");
  });

  test("hardware Back does not close the dialog the way Escape does", async () => {
    let answer: string | null = null;
    await render(createElement(LearnPrompt, {
      onYes: () => {
        answer = "yes";
      },
      onNo: () => {
        answer = "no";
      },
    }));
    document.dispatchEvent(new win.KeyboardEvent("keydown", {
      key: "BrowserBack",
      keyCode: 4,
      bubbles: true,
      cancelable: true,
    }));
    assert.equal(answer, null);
    document.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    assert.equal(answer, "no");
  });

  test("learn prompt traps Tab and Escape declines", async () => {
    let answer: string | null = null;
    await render(createElement(LearnPrompt, {
      onYes: () => {
        answer = "yes";
      },
      onNo: () => {
        answer = "no";
      },
    }));
    const dialog = host.querySelector("[role='dialog']");
    assert.equal(dialog?.getAttribute("aria-labelledby"), "learn-title");
    const [noButton, yesButton] = [...host.querySelectorAll("button")];
    yesButton.focus();
    document.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
    assert.equal(document.activeElement, noButton);
    document.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    assert.equal(answer, "no");
  });

  test("coin mark dialog is named", async () => {
    await render(createElement(HistoryCoinMarksModal, {
      entry: {
        id: "g1",
        playerId: "p1",
        playerName: "Ada",
        axis: "row",
        index: 0,
        label: "X",
        values: [1, 2, 3],
        gold: 1,
        silver: 1,
      },
      marks: { gold: [null], silver: [2] },
      onChange: () => {},
      onClose: () => {},
    }));
    const dialog = host.querySelector("[role='dialog']");
    assert.equal(dialog?.getAttribute("aria-labelledby"), "coin-marks-title");
    assert.equal(host.querySelector("#coin-marks-title")?.textContent, "Line X: 1 2 3");
  });

  test("Escape skips the coach unless a modal is open", async () => {
    let skips = 0;
    await render(createElement(Coach, {
      step: 1,
      total: 3,
      title: "Notes",
      body: "Cross out digits.",
      target: null,
      onSkip: () => {
        skips += 1;
      },
    }));
    document.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    assert.equal(skips, 1);
    await render(createElement("div", null,
      createElement("div", { className: "modal-backdrop", role: "dialog", "aria-modal": "true" }),
      createElement(Coach, {
        step: 1,
        total: 3,
        title: "Notes",
        body: "Cross out digits.",
        target: null,
        onSkip: () => {
          skips += 1;
        },
      }),
    ));
    document.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    assert.equal(skips, 1);
  });

  test("Escape closes the dialog painted on top when a parent effect runs later", async () => {
    let behind = 0;
    let front = 0;
    function Parent() {
      const ref = useDialogA11y(true, () => {
        behind += 1;
      });
      return createElement("div", null,
        createElement("div", { ref, className: "modal-backdrop", role: "dialog" },
          createElement("button", { type: "button" }, "Behind"),
        ),
        createElement(LearnPrompt, {
          onYes: () => {},
          onNo: () => {
            front += 1;
          },
        }),
      );
    }
    await render(createElement(Parent));
    document.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    assert.equal(front, 1);
    assert.equal(behind, 0);
  });

  test("Escape closes only the dialog on top", async () => {
    let learn = 0;
    let marks = 0;
    const marksProps = {
      entry: {
        id: "g1",
        playerId: "p1",
        playerName: "Ada",
        axis: "row" as const,
        index: 0,
        label: "X",
        values: [1, 2, 3],
        gold: 1,
        silver: 1,
      },
      marks: { gold: [null], silver: [2] },
      onChange: () => {},
      onClose: () => {
        marks += 1;
      },
    };
    await render(createElement("div", null,
      createElement(LearnPrompt, {
        onYes: () => {},
        onNo: () => {
          learn += 1;
        },
      }),
      createElement(HistoryCoinMarksModal, marksProps),
    ));
    document.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    assert.equal(marks, 1);
    assert.equal(learn, 0);
    await render(createElement(LearnPrompt, {
      onYes: () => {},
      onNo: () => {
        learn += 1;
      },
    }));
    document.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    assert.equal(learn, 1);
    assert.equal(marks, 1);
  });

  test("solved turn banner stays the win style", () => {
    const game = readFileSync(path.join(import.meta.dirname, "../client/src/screens/Game.tsx"), "utf8");
    assert.match(
      game,
      /state\.paused\s*\?\s*"banner warn"\s*:\s*hasSolved\s*\?\s*"banner win"\s*:\s*myTurn\s*\?\s*"banner"\s*:\s*"banner warn"/,
    );
  });

  test("reduced motion skips the celebration canvas", async () => {
    let frames = 0;
    win.requestAnimationFrame = (() => {
      frames += 1;
      return frames;
    }) as typeof win.requestAnimationFrame;
    const media = win.matchMedia.bind(win);
    win.matchMedia = ((query: string) => {
      if (query.includes("prefers-reduced-motion")) {
        return {
          matches: true,
          media: query,
          onchange: null,
          addEventListener() {},
          removeEventListener() {},
          addListener() {},
          removeListener() {},
          dispatchEvent() {
            return false;
          },
        } as unknown as MediaQueryList;
      }
      return media(query);
    }) as typeof win.matchMedia;
    await render(createElement(SolveCelebration, {
      celebration: {
        id: "c1",
        solverId: "p1",
        solverName: "Ada",
        targetId: "p2",
        targetName: "Bob",
      },
      viewerId: "p1",
      busy: false,
      canContinue: true,
      onContinue: () => {},
      onRestart: () => {},
      onLeave: () => {},
    }));
    assert.equal(frames, 0);
    assert.equal(host.querySelector("[role='dialog']")?.getAttribute("aria-labelledby"), "celebration-title");
    assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
    assert.match(css, /\.confetti-canvas \{\s*display: none !important;/);
    assert.match(css, /clip-path: polygon/);
    assert.match(css, /\.coin\.silver[\s\S]*linear-gradient/);
  });

  test("winning a solo game against the computer hides Continue", async () => {
    const props = {
      celebration: { id: "c2", solverId: "p1", solverName: "Ada", targetId: "bot", targetName: "Computer" },
      viewerId: "p1",
      busy: false,
      onContinue: () => {},
      onRestart: () => {},
      onLeave: () => {},
    };
    const buttons = () => Array.from(host.querySelectorAll("button")).map((b) => b.textContent?.trim());
    let continued = 0;
    await render(createElement(SolveCelebration, { ...props, onContinue: () => { continued += 1; }, canContinue: false, soloWin: true }));
    assert.ok(!buttons().includes("Continue"), String(buttons()));
    assert.match(host.textContent ?? "", /You beat the computer/);
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    assert.equal(continued, 0, "Escape must not dismiss into watching the computer");
    await render(createElement(SolveCelebration, { ...props, canContinue: true, soloWin: false }));
    assert.ok(buttons().includes("Continue"), String(buttons()));
  });
});
