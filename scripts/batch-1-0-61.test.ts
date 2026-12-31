import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import { after, test } from "node:test";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Window } from "happy-dom";
import {
  CODE_INVALID,
  hasSavedDisplayName,
} from "../client/src/homeEntry.ts";
import { APP_VERSION_CODE, APP_VERSION_NAME } from "../client/src/appVersion.ts";

const repoRoot = path.join(import.meta.dirname, "..");
const bundle = path.join(repoRoot, "scripts/.batch-1061-lobby.mjs");
const read = (rel: string) => readFileSync(path.join(repoRoot, rel), "utf8");

let Lobby: (props: Record<string, unknown>) => unknown;
let I18n: (props: { children?: unknown; initial?: "en" | "he" }) => unknown;

after(async () => {
  await rm(bundle, { force: true });
});

async function loadLobby() {
  if (Lobby) return;
  await build({
    stdin: {
      contents: `
        export { default } from "./client/src/screens/Lobby.tsx";
        export { I18nProvider } from "./client/src/i18n/I18nProvider.tsx";
      `,
      resolveDir: repoRoot,
      sourcefile: "batch-lobby.tsx",
      loader: "tsx",
    },
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    outfile: bundle,
    jsx: "automatic",
    alias: { "@shared": path.join(repoRoot, "shared") },
    external: [
      "react",
      "react-dom",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "@capacitor/core",
      "@capacitor/clipboard",
      "@capacitor/share",
    ],
  });
  const mod = await import(pathToFileURL(bundle).href + `?t=${Date.now()}`);
  Lobby = mod.default;
  I18n = mod.I18nProvider;
}

type Call = { name: string; code: string; intent: string };
type Dom = {
  host: HTMLDivElement;
  root: Root;
  win: Window;
  type: (selector: string, value: string) => Promise<void>;
  enter: (selector: string) => Promise<boolean>;
  click: (label: string) => Promise<void>;
  active: () => string | undefined;
  rerender: (extra: Record<string, unknown>) => Promise<void>;
};

function props(calls: Call[], extra: Record<string, unknown> = {}) {
  return {
    state: null,
    playerId: null,
    busy: false,
    error: null,
    initialRoomCode: null,
    playerHandle: "Ada",
    onJoin: (name: string, code: string, intent: string) => calls.push({ name, code, intent }),
    onCreateNewRoom: () => {},
    onStart: () => {},
    onKick: () => {},
    onLeave: () => {},
    onGoHome: () => {},
    onVsComputer: () => {},
    onFindMatch: () => {},
    onStartVsRound: () => {},
    onSetTurnLimit: () => {},
    onHowToPlay: () => {},
    ...extra,
  };
}

async function withLobby(
  savedName: string | null,
  extra: Record<string, unknown>,
  run: (dom: Dom, calls: Call[]) => Promise<void>,
) {
  await loadLobby();
  const win = new Window({ url: "http://localhost/" });
  const g = globalThis as Record<string, unknown>;
  const keys = ["window", "document", "HTMLElement", "HTMLButtonElement", "HTMLInputElement", "Node", "KeyboardEvent"];
  const previous = new Map(keys.map((k) => [k, g[k]]));
  for (const k of keys) g[k] = (win as unknown as Record<string, unknown>)[k];
  g.window = win;
  g.IS_REACT_ACT_ENVIRONMENT = true;
  if (savedName !== null) win.localStorage.setItem("ofiny_name", savedName);
  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root = createRoot(host as unknown as Element);
  const calls: Call[] = [];
  let current = extra;
  const render = async (next: Record<string, unknown>) => {
    current = { ...current, ...next };
    await act(async () => {
      root.render(createElement(I18n, { initial: "en" }, createElement(Lobby, props(calls, current))));
    });
  };
  try {
    await render({});
    await run(
      {
        host: host as unknown as HTMLDivElement,
        root,
        win,
        async type(selector, value) {
          const input = host.querySelector(selector) as HTMLInputElement | null;
          assert.ok(input, selector);
          let proto: object | null = input;
          let setter: ((this: HTMLInputElement, next: string) => void) | undefined;
          while (proto) {
            const found = Object.getOwnPropertyDescriptor(proto, "value")?.set;
            if (found) {
              setter = found as (this: HTMLInputElement, next: string) => void;
              break;
            }
            proto = Object.getPrototypeOf(proto);
          }
          assert.ok(setter);
          const tracked = input as HTMLInputElement & { _valueTracker?: { setValue: (n: string) => void } };
          const ep = win.HTMLElement.prototype as unknown as Record<string, unknown>;
          if (typeof ep.attachEvent !== "function") ep.attachEvent = () => {};
          if (typeof ep.detachEvent !== "function") ep.detachEvent = () => {};
          await act(async () => {
            input.focus();
            input.dispatchEvent(new win.FocusEvent("focusin", { bubbles: true }));
            setter!.call(input, value);
            tracked._valueTracker?.setValue(value === "" ? "stale" : "");
            input.dispatchEvent(new win.InputEvent("input", { bubbles: true, data: value }));
            input.dispatchEvent(new win.KeyboardEvent("keyup", { bubbles: true }));
          });
        },
        async enter(selector) {
          const input = host.querySelector(selector) as HTMLInputElement | null;
          assert.ok(input, selector);
          let notPrevented = true;
          await act(async () => {
            input.focus();
            notPrevented = input.dispatchEvent(
              new win.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
            );
            const form = input.form;
            // happy-dom does not submit implicitly; emulate the browser when not prevented.
            if (notPrevented && form) {
              form.dispatchEvent(new win.Event("submit", { bubbles: true, cancelable: true }));
            }
          });
          return notPrevented;
        },
        async click(label) {
          const button = [...host.querySelectorAll("button")].find((el) => el.textContent?.trim() === label);
          assert.ok(button, label);
          await act(async () => {
            button.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
          });
        },
        active: () => (win.document.activeElement as HTMLElement | null)?.id || undefined,
        rerender: render,
      },
      calls,
    );
  } finally {
    await act(async () => {
      root.unmount();
    });
    for (const k of keys) g[k] = previous.get(k);
    await win.happyDOM.close();
  }
}

// ---------- Spec #102 helper logic ----------

test("#102 hasSavedDisplayName: non-empty trimmed saved name only", () => {
  assert.equal(hasSavedDisplayName("Ada"), true);
  assert.equal(hasSavedDisplayName("  "), false);
  assert.equal(hasSavedDisplayName(""), false);
  assert.equal(hasSavedDisplayName(null), false);
});

// ---------- Spec #102 component behavior ----------

test("#102 Home: no display-name field; @handle is the identity", async () => {
  await withLobby(null, {}, async (dom, calls) => {
    assert.equal(dom.host.querySelector("#name"), null);
    assert.equal(dom.host.querySelector("label[for='name']"), null);
    await dom.click("Create room");
    assert.deepEqual(calls, [{ name: "Ada", code: "", intent: "create" }]);
  });
});

test("#102: typing or pasting 4 digits never auto-joins; Join with code submits once", async () => {
  await withLobby(null, {}, async (dom, calls) => {
    const code = dom.host.querySelector("#code") as HTMLInputElement;
    assert.equal(code.getAttribute("enterkeyhint"), "go");
    assert.equal(code.getAttribute("inputmode"), "numeric");
    assert.equal(code.getAttribute("dir"), "auto");
    assert.equal(code.getAttribute("maxlength"), "4");
    await dom.type("#code", "1");
    await dom.type("#code", "12");
    await dom.type("#code", "123");
    await dom.type("#code", "1234");
    assert.equal(calls.length, 0, "4 digits alone never join");
    assert.equal((dom.host.querySelector("#code") as HTMLInputElement).value, "1234");
    assert.equal(dom.active(), "code", "code field keeps focus");
    const join = [...dom.host.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Join with code");
    assert.ok(join, "Join with code stays visible");
    await dom.click("Join with code");
    assert.deepEqual(calls, [{ name: "Ada", code: "1234", intent: "join" }]);
  });
  const css = read("client/src/styles/global.css");
  const btn = css.slice(css.indexOf(".btn {"), css.indexOf("}", css.indexOf(".btn {")));
  assert.match(btn, /min-height:\s*44px/);
});

test("#102: pasting 1234 with a handle does not auto-join", async () => {
  await withLobby("Ada", {}, async (dom, calls) => {
    await dom.type("#code", "1234");
    assert.equal(calls.length, 0);
    assert.equal((dom.host.querySelector("#code") as HTMLInputElement).value, "1234");
    await dom.click("Join with code");
    assert.deepEqual(calls, [{ name: "Ada", code: "1234", intent: "join" }]);
  });
});

test("#102: no-handle play actions open the handle gate once and keep the room code", async () => {
  const needs: string[] = [];
  await withLobby(null, { playerHandle: null, onNeedHandle: () => needs.push("need") }, async (dom, calls) => {
    await dom.type("#code", "1234");
    await dom.click("Join with code");
    assert.equal(calls.length, 0);
    assert.deepEqual(needs, ["need"]);
    assert.equal((dom.host.querySelector("#code") as HTMLInputElement).value, "1234");
    await dom.rerender({ resumePlayHandle: "pikachu" });
    assert.deepEqual(calls, [{ name: "pikachu", code: "1234", intent: "join" }]);
  });
});

test("#102: Later (resume without handle) proceeds with the pending create-room action", async () => {
  const needs: string[] = [];
  await withLobby(null, { playerHandle: null, onNeedHandle: () => needs.push("need") }, async (dom, calls) => {
    await dom.click("Create room");
    assert.equal(calls.length, 0);
    assert.deepEqual(needs, ["need"]);
    await dom.rerender({ handleModalOpen: true });
    // Simulate HandleModal "אחר כך": close modal while providing a guest resume identity.
    await dom.rerender({ handleModalOpen: false, resumePlayHandle: "Player" });
    assert.deepEqual(calls, [{ name: "Player", code: "", intent: "create" }]);
  });
});

test("#102: canceling the handle modal (no resume) drops the pending play action", async () => {
  const needs: string[] = [];
  await withLobby(null, { playerHandle: null, onNeedHandle: () => needs.push("need") }, async (dom, calls) => {
    await dom.click("Create room");
    assert.equal(calls.length, 0);
    await dom.rerender({ handleModalOpen: true });
    await dom.rerender({ handleModalOpen: false, resumePlayHandle: null });
    assert.equal(calls.length, 0, "backdrop/Escape cancel must not fire the pending action");
  });
});

test("#102: failed join retries need a manual tap or Enter; typing never joins", async () => {
  await withLobby("Ada", {}, async (dom, calls) => {
    await dom.type("#code", "1234");
    assert.equal(calls.length, 0, "no auto-join");
    await dom.click("Join with code");
    assert.equal(calls.length, 1);
    // Parent reports the request in flight, then a failure.
    await dom.rerender({ busy: true });
    assert.equal(dom.host.querySelector("form")?.getAttribute("aria-busy"), "true");
    await dom.rerender({ busy: false, error: "Room not found.", errorCode: "ROOM_NOT_FOUND" });
    assert.equal(dom.host.querySelector("form")?.hasAttribute("aria-busy"), false);
    assert.match(dom.host.querySelector("#code-error")?.textContent ?? "", /Room not found/);
    assert.equal(dom.host.querySelector("#code-error")?.getAttribute("role"), "alert");
    assert.equal(calls.length, 1, "no automatic retry");

    // Retyping the same or a new code still does not join.
    await dom.type("#code", "123");
    await dom.type("#code", "1234");
    assert.equal(calls.length, 1);
    await dom.type("#code", "123");
    await dom.type("#code", "1235");
    assert.equal(calls.length, 1);

    // Manual "Join with code" submits the new code.
    const join = [...dom.host.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Join with code") as HTMLButtonElement;
    assert.equal(join.disabled, false);
    await dom.click("Join with code");
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[1], { name: "Ada", code: "1235", intent: "join" });
  });
});

test("#102: a fast failure that never renders busy still lets the manual retry through", async () => {
  await withLobby("Ada", {}, async (dom, calls) => {
    await dom.type("#code", "1234");
    assert.equal(calls.length, 0);
    await dom.click("Join with code");
    assert.equal(calls.length, 1);
    await dom.rerender({ error: "Room not found.", errorCode: "ROOM_NOT_FOUND" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    await dom.click("Join with code");
    assert.equal(calls.length, 2);
  });
});

test("#102: short codes and 4 chars with non-digits never join; manual join shows codeInvalid", async () => {
  for (const value of ["123", "12ab", "12 3"]) {
    await withLobby("Ada", {}, async (dom, calls) => {
      await dom.type("#code", value);
      assert.equal(calls.length, 0, value);
      assert.equal((dom.host.querySelector("#code") as HTMLInputElement).value, value, "kept as typed");
      await dom.click("Join with code");
      assert.equal(calls.length, 0);
      assert.equal(dom.host.querySelector("#code-error")?.textContent, CODE_INVALID);
    });
  }
});

test("#102: while busy, edits and button taps send nothing and the form is aria-busy", async () => {
  await withLobby("Ada", { busy: true }, async (dom, calls) => {
    assert.equal(dom.host.querySelector("form")?.getAttribute("aria-busy"), "true");
    await dom.type("#code", "1234");
    await dom.click("Join with code");
    await dom.click("Create room");
    assert.equal(calls.length, 0);
  });
  await withLobby("Ada", {}, async (dom, calls) => {
    assert.equal(dom.host.querySelector("form")?.hasAttribute("aria-busy"), false);
    await dom.type("#code", "1234");
    assert.equal(calls.length, 0, "typing never joins");
    // Two taps in the same tick send one request.
    const join = [...dom.host.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Join with code")!;
    await act(async () => {
      join.dispatchEvent(new dom.win.MouseEvent("click", { bubbles: true }));
      join.dispatchEvent(new dom.win.MouseEvent("click", { bubbles: true }));
    });
    assert.equal(calls.length, 1);
  });
});

test("#102: Create room, Enter in Room code, and the invite-link screen behave as before", async () => {
  await withLobby("Ada", {}, async (dom, calls) => {
    await dom.click("Create room");
    assert.deepEqual(calls, [{ name: "Ada", code: "", intent: "create" }]);
  });
  await withLobby("Ada", {}, async (dom, calls) => {
    await dom.type("#code", "1234");
    assert.equal(calls.length, 0, "typing never joins");
    await dom.enter("#code");
    assert.equal(calls.length, 1, "Enter in Room code joins");
    assert.deepEqual(calls[0], { name: "Ada", code: "1234", intent: "join" });
    await dom.rerender({ busy: true });
    await dom.rerender({ busy: false, error: "Room not found.", errorCode: "ROOM_NOT_FOUND" });
    await dom.enter("#code");
    assert.equal(calls.length, 2, "Enter in Room code still joins after failure");
    assert.deepEqual(calls[1], { name: "Ada", code: "1234", intent: "join" });
  });
  await withLobby("Ada", {}, async (dom, calls) => {
    const form = dom.host.querySelector("form")!;
    await act(async () => {
      form.dispatchEvent(new dom.win.Event("submit", { bubbles: true, cancelable: true }));
    });
    assert.deepEqual(calls, [{ name: "Ada", code: "", intent: "create" }], "submitting with an empty code creates");
  });
  await withLobby(null, { initialRoomCode: "1234" }, async (dom, calls) => {
    assert.equal(dom.host.querySelector("#code"), null, "invite screen hides the code field");
    assert.equal(dom.host.querySelector("#name"), null, "invite screen has no display-name field");
    await dom.click("Join room");
    assert.deepEqual(calls, [{ name: "Ada", code: "1234", intent: "join" }], "Join room uses @handle");
  });
  await withLobby("Ada", { initialRoomCode: "1234" }, async (dom, calls) => {
    assert.notEqual(dom.active(), "code");
    assert.equal(calls.length, 0);
  });
});

test("#102 AC11: returning players get Room code focus once; first-time players get none", async () => {
  await withLobby("Ada", {}, async (dom) => {
    assert.equal(dom.active(), "code");
  });
  await withLobby(null, { playerHandle: null }, async (dom) => {
    assert.notEqual(dom.active(), "code");
  });
  await withLobby("   ", { playerHandle: null }, async (dom) => {
    assert.notEqual(dom.active(), "code");
  });
  // Blocked by the intro or a dialog on open: wait, then focus once unblocked.
  await withLobby("Ada", { homeFocusBlocked: true }, async (dom) => {
    assert.notEqual(dom.active(), "code");
    await dom.rerender({ homeFocusBlocked: false });
    assert.equal(dom.active(), "code");
  });
  // If the player focused How to play while blocked, do not steal focus afterwards.
  await withLobby("Ada", { homeFocusBlocked: true }, async (dom) => {
    await act(async () => {
      const how = [...dom.host.querySelectorAll("button")].find((b) => b.textContent?.trim() === "How to play");
      how?.focus();
    });
    await dom.rerender({ homeFocusBlocked: false });
    assert.notEqual(dom.active(), "code");
  });
  const app = read("client/src/App.tsx");
  const lobbyAt = app.indexOf("<Lobby");
  const lobbyBlock = app.slice(lobbyAt, app.indexOf("/>", lobbyAt));
  assert.match(lobbyBlock, /homeFocusBlocked=\{/);
  for (const flag of ["!launchDone", "learnPrompt", "settingsOpen", "confirmRequest", "playUpdate.restartVisible"]) {
    assert.ok(lobbyBlock.includes(flag), flag);
  }
  const lobby = read("client/src/screens/Lobby.tsx");
  assert.doesNotMatch(lobby, /window\.localStorage|[^e]localStorage\.getItem/, "storage goes through safeLocalStorage");
});

// ---------- Approved UX polish ----------

function cssBlock(css: string, selector: string): string {
  const at = css.indexOf(selector + " {");
  assert.ok(at >= 0, selector);
  return css.slice(at, css.indexOf("}", at));
}

test("polish M-07: settings navigation rows get a chevron, switches and back excluded", () => {
  const css = read("client/src/styles/global.css");
  const block = cssBlock(css, 'button.settings-row:not([role="switch"]):not(.settings-back)::after');
  assert.match(css, /a\.settings-row::after,\s*\nbutton\.settings-row:not\(\[role="switch"\]\):not\(\.settings-back\)::after/);
  assert.match(block, /border-inline-end: 3px solid #3a5862/);
  assert.match(block, /border-bottom: 3px solid #3a5862/);
  assert.match(block, /margin-inline-start: auto/);
  assert.match(block, /transform: rotate\(-45deg\)/);
  const rtl = cssBlock(css, '[dir="rtl"] button.settings-row:not([role="switch"]):not(.settings-back)::after');
  assert.match(rtl, /transform: rotate\(45deg\)/);
  const settings = read("client/src/components/SettingsScreen.tsx");
  assert.match(settings, /role="switch"/);
});

test("polish M-05: #1f8a7a is gone and teal is #1a7f6e", () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(path.join(repoRoot, dir), { withFileTypes: true })) {
      const rel = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(rel);
      else if (/\.(css|tsx?|html)$/.test(entry.name)) files.push(rel);
    }
  };
  for (const dir of ["client/src", "client"]) {
    if (dir === "client") {
      for (const f of readdirSync(path.join(repoRoot, "client"))) if (f.endsWith(".html")) files.push(path.join("client", f));
    } else walk(dir);
  }
  for (const f of files) assert.doesNotMatch(read(f), /#1f8a7a/i, f);
  const css = read("client/src/styles/global.css");
  assert.match(css, /--teal: #1a7f6e;/);
  assert.match(cssBlock(css, ".deduction-cell.locked"), /border: 3px solid #1a7f6e;/);
});

test("polish M-01 + M-03: global focus-visible ring, and guess dialog opens focus on its heading", () => {
  const css = read("client/src/styles/global.css");
  const rule = cssBlock(css, ':where(button, a, [role="switch"], input:not(.field), select):focus-visible');
  assert.match(rule, /outline: 3px solid #0b3d4a/);
  assert.match(rule, /outline-offset: 2px/);
  assert.match(cssBlock(css, ":where(.digit-chip, .chip.selected):focus-visible"), /outline-color: #ffffff/);
  assert.match(cssBlock(css, ".guess-result-title:focus"), /outline: none/);
  const game = read("client/src/screens/Game.tsx");
  assert.match(game, /<h2 id="guess-result-title" className="guess-result-title" tabIndex=\{-1\} data-dialog-initial-focus=""/);
  assert.match(read("client/src/useDialogA11y.ts"), /\[data-dialog-initial-focus\]/);
});

test("polish M-04: settings title is tabindex -1 with no focus frame", () => {
  const settings = read("client/src/components/SettingsScreen.tsx");
  assert.match(settings, /<h2 id="settings-title" className="settings-title" tabIndex=\{-1\}/);
  assert.doesNotMatch(settings, /id="settings-title"[^>]*tabIndex=\{0\}/);
  const css = read("client/src/styles/global.css");
  assert.match(cssBlock(css, ".settings-title:focus"), /outline: none/);
  assert.doesNotMatch(css, /\.settings-row:focus-visible,\s*\.settings-title:focus/);
});

test("rejected H-03/H-04: .field border and focus ring stay exactly as in 1.0.60", () => {
  const css = read("client/src/styles/global.css");
  const field = cssBlock(css, ".field");
  assert.match(field, /border: 2px solid rgba\(11, 61, 74, 0\.15\);/);
  const focus = cssBlock(css, ".field:focus");
  assert.match(focus, /outline: 3px solid rgba\(45, 184, 162, 0\.35\);/);
  assert.match(focus, /border-color: var\(--teal-bright\);/);
  assert.doesNotMatch(css, /\.field:focus,\s*\.field:focus-visible/);
  assert.doesNotMatch(css, /\.field \{[^}]*#5f6b75/);
});

test("polish M-08: bilingual legal header lines are split by language with explicit dir", async () => {
  const { legalPageHtml } = (await import("../server/legalPage.ts")) as { legalPageHtml: (f: string) => string };
  for (const f of ["privacy-policy.md", "terms-of-service.md"]) {
    const html = legalPageHtml(f);
    const head = html.slice(html.indexOf("<main>"), html.indexOf("<hr>"));
    assert.doesNotMatch(head, /Effective date \/ תאריך תחולה/, f);
    if (f === "privacy-policy.md") {
      assert.match(head, /<p dir="ltr"><strong>Effective date:<\/strong> 31\.12\.2026<\/p>/, f);
      assert.match(head, /<p lang="he" dir="rtl"><strong>תאריך תחולה:<\/strong> 31\.12\.2026<\/p>/, f);
    } else {
      assert.match(head, /<p dir="ltr"><strong>Effective date:<\/strong> 15 December 2026<\/p>/, f);
      assert.match(head, /<p lang="he" dir="rtl"><strong>תאריך תחולה:<\/strong> 15 בדצמבר 2026<\/p>/, f);
    }
    for (const p of head.match(/<p[^>]*>.*?<\/p>/g) ?? []) {
      const text = p.replace(/<[^>]*>/g, "");
      // The label of each header line is in one language only, and the line has that language's dir.
      const label = (/<strong>(.*?)<\/strong>/.exec(p)?.[1] ?? "");
      const labelMixed = /[\u0590-\u05FF]/.test(label) && /[A-Za-z]/.test(label);
      assert.equal(labelMixed, false, `${f}: ${p}`);
      if (/[\u0590-\u05FF]/.test(label)) assert.match(p, /^<p lang="he" dir="rtl">/, `${f}: ${p}`);
      else assert.match(p, /^<p dir="ltr">/, `${f}: ${p}`);
      assert.match(p, /^<p (dir="ltr"|lang="he" dir="rtl")>/, `${f}: ${p}`);
    }
    assert.match(html, /<span dir="ltr">Privacy policy<\/span> \/ <span lang="he" dir="rtl">מדיניות הפרטיות<\/span>/);
  }
  for (const f of ["privacy-policy.md", "terms-of-service.md"]) {
    assert.doesNotMatch(read(`docs/legal/${f}`), /Effective date \/ תאריך תחולה/);
  }
});

test("version is 1.0.61 (versionCode 61) in web and Android defaults", () => {
  assert.equal(APP_VERSION_NAME, "1.0.61");
  assert.equal(APP_VERSION_CODE, "61");
  const gradle = read("android/app/build.gradle");
  assert.match(gradle, /ANDROID_VERSION_CODE"\) \?: "61"\)/);
  assert.match(gradle, /ANDROID_VERSION_NAME"\) \?: "1\.0\.61"/);
});
