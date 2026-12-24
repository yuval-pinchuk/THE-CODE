import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import { after, beforeEach, test } from "node:test";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Window } from "happy-dom";
import {
  INTRO_INSTALL_KEY,
  INTRO_SESSION_KEY,
  SPLASH_HOLD_AFTER_READY_MS,
  SPLASH_MAX_MS,
  hasSeenIntro,
  launchElapsedMs,
  markIntroSeen,
  shouldSkipSplash,
  splashHoldAfterReady,
  type StorageLike,
} from "../client/src/howToPlay.ts";
import { copy } from "../client/src/copy.ts";
import { freshRoomJoin } from "../client/src/freshRoom.ts";
import { hebrew } from "../client/src/i18n/he.ts";
import { translate } from "../client/src/i18n/translate.ts";
import { CODE_INVALID, NAME_REQUIRED, entryErrorField, validateHomeEntry } from "../client/src/homeEntry.ts";
import { consumeBack, resetBackStack } from "../client/src/backStack.ts";
import LaunchSequence from "../client/src/screens/LaunchSequence.tsx";
import IntroSplash from "../client/src/screens/IntroSplash.tsx";
import {
  clearRoomsForTests,
  getRoom,
  joinRoom,
} from "../server/rooms.ts";

const repoRoot = path.join(import.meta.dirname, "..");
const lobbyBundle = path.join(repoRoot, "scripts/.entry-exit-lobby.mjs");
let Lobby: (props: Record<string, unknown>) => unknown;
let BundleI18n: (props: { children?: unknown; initial?: "en" | "he" }) => unknown;
let BundleRichText: (props: { id: string; values?: Record<string, string | number> }) => unknown;

after(async () => {
  await rm(lobbyBundle, { force: true });
});

async function loadLobby() {
  if (Lobby) return Lobby;
  await build({
    stdin: {
      contents: `
        export { default } from "./client/src/screens/Lobby.tsx";
        export { I18nProvider } from "./client/src/i18n/I18nProvider.tsx";
        export { RichText } from "./client/src/i18n/RichText.tsx";
      `,
      resolveDir: repoRoot,
      sourcefile: "entry-exit-lobby.tsx",
      loader: "tsx",
    },
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    outfile: lobbyBundle,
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
  const mod = await import(pathToFileURL(lobbyBundle).href + `?t=${Date.now()}`);
  Lobby = mod.default as (props: Record<string, unknown>) => unknown;
  BundleI18n = mod.I18nProvider as typeof BundleI18n;
  BundleRichText = mod.RichText as typeof BundleRichText;
  return Lobby;
}

function memoryStorage(initial: Record<string, string> = {}): StorageLike {
  const data = { ...initial };
  return {
    getItem(key: string) {
      return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null;
    },
    setItem(key: string, value: string) {
      data[key] = value;
    },
    removeItem(key: string) {
      delete data[key];
    },
  };
}

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (/\.(ts|tsx)$/.test(name)) out.push(full);
  }
  return out;
}

function cssBlock(source: string, selector: string): string {
  const at = source.indexOf(selector);
  assert.ok(at >= 0, selector);
  const open = source.indexOf("{", at);
  const close = source.indexOf("}", open);
  return source.slice(open + 1, close);
}

test("cold start does not skip the intro for a room, a seat, or a seen flag", () => {
  assert.equal(SPLASH_MAX_MS, 1500);
  assert.equal(SPLASH_HOLD_AFTER_READY_MS, 500);
  assert.equal(launchElapsedMs(), 0);
  assert.equal(splashHoldAfterReady(0), 500);
  for (const opts of [
    { roomCode: "1234", savedSession: false, guide: false, seenIntro: false },
    { roomCode: null, savedSession: true, guide: false, seenIntro: false },
    { roomCode: null, savedSession: false, guide: true, seenIntro: false },
    { roomCode: null, savedSession: false, guide: false, seenIntro: true },
    { roomCode: null, savedSession: false, guide: false, seenIntro: false },
  ]) {
    assert.equal(shouldSkipSplash(opts), false);
  }
});

test("splash is remembered for the install and returns only after that flag is cleared", () => {
  const install = memoryStorage();
  const session = memoryStorage();
  assert.equal(hasSeenIntro(install, session), false);
  markIntroSeen(install, session);
  assert.equal(install.getItem(INTRO_INSTALL_KEY), "1");
  assert.equal(session.getItem(INTRO_SESSION_KEY), "1");
  const nextSession = memoryStorage();
  assert.equal(hasSeenIntro(install, nextSession), true);
  install.removeItem(INTRO_INSTALL_KEY);
  assert.equal(hasSeenIntro(install, nextSession), false);
  assert.equal(hasSeenIntro(install, session), true);
});

test("home entry errors stay on the matching field", () => {
  assert.deepEqual(validateHomeEntry("  ", "", "create"), {
    nameError: NAME_REQUIRED,
    codeError: null,
  });
  assert.deepEqual(validateHomeEntry("Ada", "", "create"), {
    nameError: null,
    codeError: null,
  });
  assert.equal(validateHomeEntry("Ada", "12ab", "join").codeError, CODE_INVALID);
  assert.equal(validateHomeEntry("Ada", "12", "create").codeError, CODE_INVALID);
  assert.equal(validateHomeEntry("Ada", "1234", "join").codeError, null);
  assert.equal(entryErrorField("Room not found."), "code");
  assert.equal(entryErrorField("Room not found. It may have expired."), "code");
  assert.equal(entryErrorField("That room already exists."), "code");
  assert.equal(entryErrorField("החדר לא נמצא.", "ROOM_NOT_FOUND"), "code");
  assert.equal(entryErrorField("החדר הזה כבר קיים.", "ROOM_EXISTS"), "code");
  assert.equal(entryErrorField("Room is full (max 8 players)."), "code");
  assert.equal(entryErrorField("Please enter a display name."), "name");
  assert.equal(entryErrorField("Not connected. Try again."), "form");
});

beforeEach(() => {
  clearRoomsForTests();
});

test("join refuses a missing room and create does not take an existing seat", () => {
  const missing = joinRoom("9191", "Ada", "sock-missing", undefined, undefined, "join");
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.error, "Room not found.");
  assert.equal(getRoom("9191"), undefined);

  const bad = joinRoom("12ab", "Ada", "sock-bad", undefined, undefined, "join");
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.equal(bad.error, "Room code must be exactly 4 digits.");

  const created = joinRoom("4242", "Ada", "sock-ada", undefined, undefined, "create");
  assert.equal(created.ok, true);
  if (created.ok) assert.equal(created.room.code, "4242");
  const clash = joinRoom("4242", "Bea", "sock-bea", undefined, undefined, "create");
  assert.equal(clash.ok, false);
  if (!clash.ok) assert.equal(clash.error, "That room already exists.");
  assert.equal(getRoom("4242")?.players.length, 1);

  const joined = joinRoom("4242", "Bea", "sock-bea");
  assert.equal(joined.ok, true);
  assert.equal(getRoom("4242")?.players.length, 2);
});

test("a blank create allocates a code and a full room reports that it is full", () => {
  const first = joinRoom("", "Ada", "sock-0", undefined, undefined, "create");
  assert.equal(first.ok, true);
  if (!first.ok) return;
  assert.match(first.room.code, /^[1-9]\d{3}$/);
  const roomsSource = readFileSync(path.join(repoRoot, "server/rooms.ts"), "utf8");
  const allocate = roomsSource.slice(
    roomsSource.indexOf("function allocateRoomCode"),
    roomsSource.indexOf("function validateName"),
  );
  assert.match(allocate, /randomInt\(1000, 10000\)/);
  assert.match(allocate, /for \(let n = 1000;/);
  assert.doesNotMatch(roomsSource, /randomInt\(\s*0\s*,\s*10000\s*\)/);
  const second = joinRoom("   ", "Bea", "sock-1", undefined, undefined, "create");
  assert.equal(second.ok, true);
  if (second.ok) assert.notEqual(second.room.code, first.room.code);

  const code = "8080";
  assert.equal(joinRoom(code, "P0", "fill-0").ok, true);
  for (let i = 1; i < 8; i++) {
    const seat = joinRoom(code, `P${i}`, `fill-${i}`);
    assert.equal(seat.ok, true);
  }
  const full = joinRoom(code, "Extra", "fill-x", undefined, undefined, "join");
  assert.equal(full.ok, false);
  if (!full.ok) assert.match(full.error, /^Room is full \(max \d+ players\)\.$/);
});

test("intro plays Botimon then the Nine Lock opening, with no Skip button, and is not cut at 1.5s", async () => {
  const css = readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8");
  assert.doesNotMatch(css, /\.launch-skip|\.intro-skip|#boot-skip/);
  const opening = css.slice(css.indexOf(".opening-brand {"), css.indexOf(".opening-mark {"));
  assert.match(opening, /position:\s*absolute/);
  assert.match(opening, /inset:\s*0/);
  assert.match(opening, /width:\s*100%/);
  assert.match(opening, /height:\s*100%/);
  assert.match(opening, /min-height:\s*100%/);
  const narrow = css.slice(css.indexOf("@media (max-width: 390px)"));
  assert.match(narrow, /object-fit:\s*contain/);
  assert.match(narrow, /object-position:\s*center center/);

  const indexHtml = readFileSync(path.join(repoRoot, "client/index.html"), "utf8");
  assert.match(indexHtml, /id="boot-splash"/);
  assert.doesNotMatch(indexHtml, /id="boot-skip"|__NINELOCK_SKIP_SPLASH|ninelock-skip-splash/);
  const splashAt = indexHtml.indexOf('id="boot-splash"');
  const guardAt = indexHtml.indexOf('<script src="/webview-guard.js">');
  const moduleAt = indexHtml.indexOf('<script type="module"');
  assert.ok(splashAt > 0 && guardAt > splashAt && moduleAt > guardAt);

  const launch = readFileSync(path.join(repoRoot, "client/src/screens/LaunchSequence.tsx"), "utf8");
  assert.doesNotMatch(launch, /SPLASH_MAX_MS|splashHoldAfterReady|launch-skip|t\("skip"\)|__NINELOCK_SKIP_SPLASH/);
  assert.match(launch, /INTRO_START_MS/);
  assert.match(launch, /aria-hidden="true"/);
  assert.match(launch, /playbackRate = 1/);
  assert.match(launch, /prefers-reduced-motion: reduce/);
  assert.match(launch, /OpeningBrand/);
  assert.match(launch, /showNineLock/);
  assert.match(launch, /useBackHandler\(\(\) => endLaunch\(\)/);
  assert.doesNotMatch(launch, /onClick=\{endLaunch\}/);
  assert.doesNotMatch(launch, /INTRO_STALL_MS|INTRO_PLACEHOLDER_MS/);
  const intro = readFileSync(path.join(repoRoot, "client/src/screens/IntroSplash.tsx"), "utf8");
  assert.match(intro, /SPLASH_MAX_MS/);
  assert.match(intro, /splashHoldAfterReady/);
  assert.doesNotMatch(intro, /t\("skip"\)|launch-skip/);
  assert.doesNotMatch(intro, /INTRO_PLACEHOLDER_MS \+ 4000/);

  const native = readFileSync(
    path.join(repoRoot, "android/app/src/main/java/com/yuvalpinchuk/ninelock/MainActivity.java"),
    "utf8",
  );
  const cap = native.match(/holdSplash = false,\s*(\d+)/);
  assert.ok(cap);
  assert.ok(Number(cap[1]) <= 1500);

  const win = new Window({ url: "http://localhost/", width: 390, height: 844 });
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    HTMLElement: globalThis.HTMLElement,
    HTMLButtonElement: globalThis.HTMLButtonElement,
    HTMLInputElement: globalThis.HTMLInputElement,
    Node: globalThis.Node,
  };
  globalThis.window = win as unknown as Window & typeof globalThis.window;
  globalThis.document = win.document as unknown as Document;
  globalThis.HTMLElement = win.HTMLElement as unknown as typeof HTMLElement;
  globalThis.HTMLButtonElement = win.HTMLButtonElement as unknown as typeof HTMLButtonElement;
  globalThis.HTMLInputElement = win.HTMLInputElement as unknown as typeof HTMLInputElement;
  globalThis.Node = win.Node as unknown as typeof Node;
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const delays: number[] = [];
  const realTimeout = win.setTimeout.bind(win);
  win.setTimeout = ((fn: TimerHandler, ms?: number, ...args: unknown[]) => {
    delays.push(Number(ms ?? 0));
    return realTimeout(fn, ms as number, ...args);
  }) as typeof win.setTimeout;
  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root = createRoot(host);
  let done = 0;
  let revealed = 0;
  resetBackStack();
  try {
    await act(async () => {
      root.render(createElement(LaunchSequence, {
        onRevealHome: () => {
          revealed += 1;
        },
        onDone: () => {
          done += 1;
        },
      }));
    });
    assert.equal(revealed, 1);
    assert.equal(host.querySelector(".launch-skip"), null);
    assert.equal(host.querySelector("button"), null);
    assert.match(host.innerHTML, /botimon-intro\.mp4/);
    assert.equal(host.querySelector("video")?.getAttribute("aria-hidden"), "true");
    assert.equal(host.querySelector("video")?.classList.contains("on"), false);
    assert.equal(host.querySelector(".intro-placeholder"), null);
    assert.equal(host.textContent?.includes("BOTIMON"), false);
    assert.ok(delays.some((ms) => ms === 1000));
    assert.ok(delays.every((ms) => ms !== 1500));
    const video = host.querySelector("video");
    assert.ok(video);
    await act(async () => {
      host.querySelector(".launch-root")?.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
    });
    assert.equal(done, 0, "a tap during the Botimon clip does not open home");
    assert.ok(host.querySelector("video"));
    await act(async () => {
      video.dispatchEvent(new win.Event("ended"));
    });
    assert.equal(done, 0);
    assert.match(host.textContent ?? "", /Nine Lock/);
    assert.equal(host.querySelector("video"), null);
    assert.ok(host.querySelector(".opening-brand"));
    assert.ok(delays.some((ms) => ms === 2400));
    await act(async () => {
      host.querySelector(".launch-root")?.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
      host.querySelector(".opening-brand")?.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
    });
    assert.equal(done, 0, "a tap during the Nine Lock opening does not open home");
    assert.ok(host.querySelector(".opening-brand"));
    await act(async () => {
      assert.equal(consumeBack(), true);
    });
    assert.equal(done, 1, "Android Back ends the intro");

    await act(async () => {
      root.unmount();
    });
    const failedRoot = createRoot(host);
    await act(async () => {
      failedRoot.render(createElement(LaunchSequence, {
        onRevealHome: () => {},
        onDone: () => {
          done += 1;
        },
      }));
    });
    const failed = host.querySelector("video");
    assert.ok(failed);
    await act(async () => {
      failed.dispatchEvent(new win.Event("error"));
    });
    assert.equal(done, 1);
    assert.equal(host.querySelector("video"), null);
    assert.ok(host.querySelector(".opening-brand"));

    await act(async () => {
      failedRoot.render(createElement(IntroSplash, { onDone: () => {} }));
    });
    assert.equal(host.querySelector(".launch-skip"), null);
    assert.equal(host.querySelector("button"), null);
    await act(async () => {
      failedRoot.unmount();
    });
  } finally {
    globalThis.window = previous.window;
    globalThis.document = previous.document;
    globalThis.HTMLElement = previous.HTMLElement;
    globalThis.HTMLButtonElement = previous.HTMLButtonElement;
    globalThis.HTMLInputElement = previous.HTMLInputElement;
    globalThis.Node = previous.Node;
    await win.happyDOM.close();
  }
});

function lobbyProps(onJoin: (name: string, code: string, intent: "create" | "join") => void, extra: Record<string, unknown> = {}) {
  return {
    state: null,
    playerId: null,
    busy: false,
    error: null,
    initialRoomCode: null,
    playerHandle: "Ada",
    onJoin,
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

async function withDom(run: (helpers: {
  host: HTMLDivElement;
  root: Root;
  win: Window;
  typeInto: (selector: string, value: string) => Promise<void>;
  click: (label: string) => Promise<void>;
}) => Promise<void>) {
  const win = new Window({ url: "http://localhost/" });
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    HTMLElement: globalThis.HTMLElement,
    HTMLButtonElement: globalThis.HTMLButtonElement,
    HTMLInputElement: globalThis.HTMLInputElement,
    Node: globalThis.Node,
  };
  globalThis.window = win as unknown as Window & typeof globalThis.window;
  globalThis.document = win.document as unknown as Document;
  globalThis.HTMLElement = win.HTMLElement as unknown as typeof HTMLElement;
  globalThis.HTMLButtonElement = win.HTMLButtonElement as unknown as typeof HTMLButtonElement;
  globalThis.HTMLInputElement = win.HTMLInputElement as unknown as typeof HTMLInputElement;
  globalThis.Node = win.Node as unknown as typeof Node;
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root = createRoot(host);
  try {
    await run({
      host: host as unknown as HTMLDivElement,
      root,
      win,
      async typeInto(selector, value) {
        const input = host.querySelector(selector) as HTMLInputElement | null;
        assert.ok(input);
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
        const tracked = input as HTMLInputElement & {
          _valueTracker?: { setValue: (next: string) => void };
        };
        const elementProto = win.HTMLElement.prototype as HTMLElement & {
          attachEvent?: (name: string, handler: () => void) => void;
          detachEvent?: (name: string, handler: () => void) => void;
        };
        if (typeof elementProto.attachEvent !== "function") elementProto.attachEvent = () => {};
        if (typeof elementProto.detachEvent !== "function") elementProto.detachEvent = () => {};
        await act(async () => {
          input.focus();
          input.dispatchEvent(new win.FocusEvent("focusin", { bubbles: true }));
          setter!.call(input, value);
          tracked._valueTracker?.setValue(value === "" ? "stale" : "");
          input.dispatchEvent(new win.InputEvent("input", { bubbles: true, data: value }));
          input.dispatchEvent(new win.KeyboardEvent("keyup", { bubbles: true }));
        });
      },
      async click(label) {
        const button = [...host.querySelectorAll("button")].find((el) => el.textContent?.trim() === label);
        assert.ok(button, label);
        await act(async () => {
          button.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
        });
      },
    });
    await act(async () => {
      root.unmount();
    });
  } finally {
    globalThis.window = previous.window;
    globalThis.document = previous.document;
    globalThis.HTMLElement = previous.HTMLElement;
    globalThis.HTMLButtonElement = previous.HTMLButtonElement;
    globalThis.HTMLInputElement = previous.HTMLInputElement;
    globalThis.Node = previous.Node;
    await win.happyDOM.close();
  }
}

test("home form distinguishes create from join and describes inline errors", async () => {
  const calls: Array<{ name: string; code: string; intent: string }> = [];
  const Home = await loadLobby();
  await withDom(async ({ host, root, typeInto, click }) => {
    await act(async () => {
      root.render(createElement(Home, lobbyProps((name, code, intent) => {
        calls.push({ name, code, intent });
      })));
    });
    const code = host.querySelector("#code") as HTMLInputElement;
    assert.equal(code.getAttribute("inputmode"), "numeric");
    assert.equal(code.hasAttribute("required"), false);
    assert.equal(code.hasAttribute("pattern"), false);
    assert.equal(host.querySelector("#name"), null, "Home no longer has a display-name field");
    assert.equal(host.querySelector("#code-hint"), null, "code-hint removed to shorten Home");
    assert.equal(host.querySelector("label[for='code']"), null, "visible Room code label removed");
    assert.equal(code.getAttribute("aria-label"), "Room code");
    assert.equal(code.getAttribute("placeholder"), "Enter 4-digit code");
    assert.equal(code.getAttribute("dir"), "auto");
    assert.equal(host.querySelector(".legal-links"), null);
    assert.equal(host.querySelector(".lang-picker"), null);
    assert.equal(host.querySelector("a[href='/privacy']"), null);
    assert.equal(host.querySelector("a[href='/terms']"), null);
    assert.equal([...host.querySelectorAll("button")].some((b) => b.textContent?.trim() === "Create room"), true);
    assert.equal([...host.querySelectorAll("button")].some((b) => b.textContent?.trim() === "Join with code"), true);
    assert.equal([...host.querySelectorAll("button")].some((b) => b.textContent?.trim() === "Create / join room"), false);

    await click("Create room");
    assert.deepEqual(calls, [{ name: "Ada", code: "", intent: "create" }]);

    await typeInto("#code", "12ab");
    assert.equal((host.querySelector("#code") as HTMLInputElement).value, "12ab");
    assert.equal(host.querySelector("#code")?.getAttribute("dir"), "ltr");
    await click("Join with code");
    assert.equal(calls.length, 1);
    assert.equal(host.querySelector("#code")?.getAttribute("aria-describedby"), "code-error");
    assert.match(host.querySelector("#code-error")?.textContent ?? "", /4 digits/);

    await typeInto("#code", "1234");
    // Typing 4 digits only updates the field; join is explicit via the button or Enter.
    assert.equal(calls.length, 1);
    assert.equal((host.querySelector("#code") as HTMLInputElement).value, "1234");
    await click("Join with code");
    assert.deepEqual(calls, [
      { name: "Ada", code: "", intent: "create" },
      { name: "Ada", code: "1234", intent: "join" },
    ]);

    await typeInto("#code", "");
    await click("Create room");
    assert.equal(calls.length, 3);
    assert.equal(calls[2]?.intent, "create");
    assert.equal(calls[2]?.code, "");
  });
});

test("an expired invite offers a new room, and a taken code says the room exists", async () => {
  assert.equal(copy.roomNotFoundExpired, "Room not found. It may have expired.");
  assert.equal(copy.createNewRoom, "Create a new room");
  assert.equal(copy.roomExists, "That room already exists.");
  assert.equal(hebrew.roomNotFoundExpired, "החדר לא נמצא. ייתכן שתוקפו פג.");
  assert.equal(hebrew.createNewRoom, "צרו חדר חדש");
  assert.equal(hebrew.roomExists, "החדר הזה כבר קיים.");
  assert.equal(hebrew.createRoom, "צרו חדר");
  assert.equal(hebrew.joinRoom, "הצטרפו לחדר");
  assert.equal(hebrew.createNewRoom.startsWith("צרו "), true);
  assert.equal(hebrew.createNewRoom.includes("ליצור"), false);
  assert.equal(translate("he", "roomNotFoundExpired"), hebrew.roomNotFoundExpired);
  assert.equal(translate("he", "createNewRoom"), hebrew.createNewRoom);
  assert.equal(translate("he", "roomExists"), hebrew.roomExists);
  assert.equal(translate("en", "roomExists"), copy.roomExists);
  const bidi = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/;
  assert.doesNotMatch(hebrew.roomNotFoundExpired, bidi);
  assert.doesNotMatch(hebrew.createNewRoom, bidi);
  assert.doesNotMatch(hebrew.roomExists, bidi);
  const lri = "\u2066";
  const pdi = "\u2069";
  assert.equal(
    translate("he", "lobbyRatio", { connected: 2, max: 8 }),
    `2/8 שחקנים · ההתחלה מ-2 ומעלה.`.replace("2/8", `${lri}2/8${pdi}`),
  );
  const css = readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8");
  const inviteActions = cssBlock(css, ".invite-missing-actions .btn {");
  assert.match(inviteActions, /min-height:\s*48px/);
  assert.match(inviteActions, /min-width:\s*48px/);

  const Home = await loadLobby();
  const joins: Array<{ name: string; code: string; intent: string }> = [];
  const created: string[] = [];
  await withDom(async ({ host, root, win, typeInto, click }) => {
    await act(async () => {
      root.render(createElement(Home, lobbyProps((name, code, intent) => {
        joins.push({ name, code, intent });
      }, {
        error: "Room not found.",
        initialRoomCode: "9191",
        onCreateNewRoom: (name: string) => {
          created.push(name);
        },
      })));
    });
    const missing = host.querySelector("#invite-room-missing");
    assert.equal(missing?.textContent, copy.roomNotFoundExpired);
    assert.equal(document.activeElement, missing);
    assert.equal(host.querySelector("#code-error"), null);
    const actionLabels = [...host.querySelectorAll(".invite-missing-actions > *")].map(
      (el) => el.textContent?.trim(),
    );
    assert.deepEqual(actionLabels, [
      "Room not found. It may have expired.",
      "Create a new room",
      "Join room",
    ]);
    const createButton = [...host.querySelectorAll("button")].find(
      (button) => button.textContent?.trim() === "Create a new room",
    );
    const joinButton = [...host.querySelectorAll("button")].find(
      (button) => button.textContent?.trim() === "Join room",
    );
    assert.ok(createButton);
    assert.ok(joinButton);
    assert.equal(createButton.getAttribute("type"), "button");
    assert.match(createButton.className, /btn-primary/);
    assert.match(joinButton.className, /btn-ghost/);
    assert.doesNotMatch(joinButton.className, /btn-primary/);
    const labels = [...host.querySelectorAll("button")].map((button) => button.textContent?.trim());
    assert.ok(labels.indexOf("Create a new room") < labels.indexOf("Join room"));
    assert.equal(host.querySelector("#name"), null, "invite Home has no display-name field");
    assert.equal(host.querySelectorAll(".invite-missing-actions .btn-primary").length, 1);
    const style = win.document.createElement("style");
    style.textContent = `.invite-missing-actions .btn {${inviteActions}}`;
    win.document.head.appendChild(style);
    for (const button of [createButton, joinButton]) {
      const box = win.getComputedStyle(button);
      assert.ok(Number.parseFloat(box.minHeight) >= 48, button.textContent ?? "");
      assert.ok(Number.parseFloat(box.minWidth) >= 48, button.textContent ?? "");
    }

    await click("Create a new room");
    assert.deepEqual(created, ["Ada"]);
    assert.deepEqual(joins, []);

    await act(async () => {
      root.render(createElement(Home, lobbyProps((name, code, intent) => {
        joins.push({ name, code, intent });
      }, {
        error: null,
        initialRoomCode: null,
        onCreateNewRoom: (name: string) => {
          created.push(name);
        },
      })));
    });
    assert.equal((host.querySelector("#code") as HTMLInputElement).value, "");

    await act(async () => {
      root.render(createElement(Home, lobbyProps((name, code, intent) => {
        joins.push({ name, code, intent });
      }, {
        error: "That room already exists.",
        initialRoomCode: null,
      })));
    });
    assert.equal(host.querySelector("#code-error")?.textContent, "That room already exists.");
    assert.equal(host.querySelector("#invite-room-missing"), null);
    assert.equal(
      [...host.querySelectorAll("button")].some((button) => button.textContent?.trim() === "Create a new room"),
      false,
    );
    assert.equal(host.querySelector("#code")?.getAttribute("aria-invalid"), "true");
    assert.equal(host.querySelector("#code")?.getAttribute("dir"), "auto");

    await act(async () => {
      root.render(createElement(BundleI18n, { initial: "he" }, createElement("div", null,
        createElement(Home, lobbyProps(() => {}, {
          error: "החדר לא נמצא.",
          errorCode: "ROOM_NOT_FOUND",
          initialRoomCode: "9191",
        })),
        createElement(BundleRichText, { id: "lobbyRatio", values: { connected: 2, max: 8 } }),
        createElement(BundleRichText, { id: "guideKicker", values: { step: 1, total: 8 } }),
      )));
    });
    assert.equal(win.document.documentElement.lang, "he");
    assert.equal(win.document.documentElement.dir, "rtl");
    assert.equal(host.querySelector("#invite-room-missing")?.textContent, hebrew.roomNotFoundExpired);
    const ratioText = [...host.querySelectorAll("bdi[dir='ltr']")]
      .map((node) => node.textContent)
      .filter((text) => text?.includes("/"));
    assert.deepEqual(ratioText, ["2/8", "1/8"]);
    assert.equal([...host.querySelectorAll("bdi")].some((node) => node.textContent === "2"), false);
    assert.equal([...host.querySelectorAll("bdi")].some((node) => node.textContent === "8"), false);
    const hebrewCreate = [...host.querySelectorAll("button")].find(
      (button) => button.textContent?.trim() === hebrew.createNewRoom,
    );
    const hebrewJoin = [...host.querySelectorAll("button")].find(
      (button) => button.textContent?.trim() === hebrew.joinRoom,
    );
    assert.ok(hebrewCreate);
    assert.ok(hebrewJoin);
    assert.match(hebrewCreate.className, /btn-primary/);
    assert.match(hebrewJoin.className, /btn-ghost/);
    assert.doesNotMatch(hebrewJoin.className, /btn-primary/);
    assert.equal(host.querySelectorAll(".invite-missing-actions .btn-primary").length, 1);
    for (const button of [hebrewCreate, hebrewJoin]) {
      const box = win.getComputedStyle(button);
      assert.ok(Number.parseFloat(box.minHeight) >= 48, button.textContent ?? "");
      assert.ok(Number.parseFloat(box.minWidth) >= 48, button.textContent ?? "");
    }
    const hebrewOrder = [...host.querySelectorAll(".invite-missing-actions > *")].map(
      (el) => el.textContent?.trim(),
    );
    assert.deepEqual(hebrewOrder, [
      hebrew.roomNotFoundExpired,
      hebrew.createNewRoom,
      hebrew.joinRoom,
    ]);

    await act(async () => {
      root.render(createElement(BundleI18n, { initial: "he" }, createElement(Home, lobbyProps(() => {}, {
        error: "That room already exists.",
        errorCode: "ROOM_EXISTS",
        initialRoomCode: null,
      }))));
    });
    assert.equal(host.querySelector("#code-error")?.textContent, hebrew.roomExists);
    assert.equal(host.querySelector("#code")?.getAttribute("dir"), "auto");
    assert.equal(win.document.documentElement.dir, "rtl");
    assert.equal(host.querySelector("#invite-room-missing"), null);
  });

  const seat = memoryStorage({
    ofiny_room_code: "5555",
    ofiny_session_token: "abc",
  });
  const payload = freshRoomJoin(seat, "Ada", "ofiny_room_code", "ofiny_session_token");
  assert.deepEqual(payload, {
    name: "Ada",
    roomCode: "",
    intent: "create",
    sessionToken: undefined,
  });
  assert.equal(seat.getItem("ofiny_room_code"), null);
  assert.equal(seat.getItem("ofiny_session_token"), null);
});

test("room not found and room full are inline on the code field", async () => {
  const Home = await loadLobby();
  await withDom(async ({ host, root }) => {
    await act(async () => {
      root.render(createElement(Home, lobbyProps(() => {}, { error: "Room not found." })));
    });
    assert.equal(host.querySelector("#code-error")?.textContent, "Room not found.");
    assert.match(host.querySelector("#code")?.getAttribute("aria-describedby") ?? "", /code-error/);

    await act(async () => {
      root.render(createElement(Home, lobbyProps(() => {}, { error: "Room is full (max 8 players)." })));
    });
    assert.match(host.querySelector("#code-error")?.textContent ?? "", /Room is full/);
    assert.match(host.querySelector("#code")?.getAttribute("aria-describedby") ?? "", /code-error/);
  });
});

test("client source has no window confirm or alert, and Android Back closes the dialog first", () => {
  for (const file of walk(path.join(repoRoot, "client/src"))) {
    const text = readFileSync(file, "utf8");
    assert.doesNotMatch(text, /window\.confirm\s*\(/, file);
    assert.doesNotMatch(text, /window\.alert\s*\(/, file);
  }
  const app = readFileSync(path.join(repoRoot, "client/src/App.tsx"), "utf8");
  const back = app.slice(app.indexOf("const handleBackButton"), app.indexOf("useBackButton(handleBackButton)"));
  const confirmAt = back.indexOf("if (confirmRef.current)");
  assert.ok(confirmAt >= 0);
  assert.ok(confirmAt < back.indexOf("leaveAppAsk"));
  assert.ok(confirmAt < back.indexOf("handleLeave"));
  assert.match(app, /askConfirm\([\s\S]*t\("removeAsk"/);
  const handleRestartBlock = app.slice(app.indexOf("async function handleRestart()"), app.indexOf("async function handleLeave()"));
  assert.match(handleRestartBlock, /state\?\.vsComputer \? t\("restartAskVsComputer"\) : t\("restartAsk"\)/);
  assert.match(handleRestartBlock, /askConfirm\(prompt, t\("restart"\)\)/);
  assert.match(app, /askConfirm\(t\("leaveAsk"\)/);
  assert.match(app, /askConfirm\(t\("leaveAppAsk"\)/);
  const skip = app.slice(app.indexOf("function shouldSkipLaunch"), app.indexOf("export default function App"));
  assert.match(skip, /return false/);
  assert.doesNotMatch(skip, /shouldSkipSplash|hasSeenIntro|readRoomFromUrl/);
  // A saved-name invite auto-joins. It must not pass "create", so a dead room is not recreated.
  const deepLink = app.slice(
    app.indexOf("if (!Capacitor.isNativePlatform()) return;"),
    app.indexOf("Once we have a room"),
  );
  assert.match(deepLink, /joinRef\.current\(name, code\)/);
  assert.doesNotMatch(deepLink, /"create"/);
  assert.match(app, /intent: "create" \| "join" = "join"/);

  const game = readFileSync(path.join(repoRoot, "client/src/screens/Game.tsx"), "utf8");
  const restartMatch = game.match(/className="restart-actions"[\s\S]*?<\/div>/);
  assert.ok(restartMatch, "Game restart-actions block");
  const restart = restartMatch[0];
  assert.match(restart, /exitGame/);
  assert.match(restart, /leaveRoom/);
  assert.doesNotMatch(restart, /restartNote/);
  assert.match(restart, /restart-btn/);
  const strings = readFileSync(path.join(repoRoot, "client/src/copy.ts"), "utf8");
  assert.doesNotMatch(strings, /Everyone needs to agree\./);
  assert.doesNotMatch(strings, /Leave the code empty to create a new room/);
  assert.doesNotMatch(strings, /codeHint:/);
  assert.match(strings, /roomCodePlaceholder: "Enter 4-digit code"/);
  const celebration = readFileSync(path.join(repoRoot, "client/src/components/SolveCelebration.tsx"), "utf8");
  const celebrationActions = celebration.slice(
    celebration.indexOf('className="celebration-actions"'),
    celebration.indexOf("{leaveLabel}"),
  );
  assert.match(celebrationActions, /btn-ghost/);
  assert.doesNotMatch(celebrationActions, /btn-coral/);
  assert.match(celebration, /t\("continue"\)/);
  assert.match(strings, /continue: "Continue"/);
  assert.match(restart, /btn-ghost restart-btn/);
  assert.doesNotMatch(restart, /btn-coral/);

  const smoke = readFileSync(path.join(repoRoot, "scripts/android-emulator-smoke.mjs"), "utf8");
  const beforeCreate = smoke.slice(0, smoke.indexOf('clickButton("Create room")'));
  assert.match(beforeCreate, /waitForTextAfterIntro\("Enter a room"/);
  assert.match(beforeCreate, /querySelector\("\.launch-root"\)/);
  assert.match(smoke, /waitForTextAfterIntro\("Exit"/);
  assert.match(smoke, /clickButtonExpectingDialog\("Exit"\)/);
  assert.match(smoke, /clickButton\("Create room"\)/);
  assert.doesNotMatch(smoke, /Create \/ join room/);
  assert.match(smoke, /data-testid="confirm-yes"/);
  assert.doesNotMatch(smoke, /tapLabeled\([^)]*"Confirm"\)/);
  const dialog = readFileSync(path.join(repoRoot, "client/src/components/ConfirmDialog.tsx"), "utf8");
  assert.match(dialog, /data-testid="confirm-yes"/);
  assert.doesNotMatch(dialog, />\s*Confirm\s*</);
});

test("intro video uses transparent poster, stays hidden until first frame, and Android MainActivity overrides getDefaultVideoPoster", async () => {
  const mainActivity = readFileSync(
    path.join(repoRoot, "android/app/src/main/java/com/yuvalpinchuk/ninelock/MainActivity.java"),
    "utf8",
  );
  assert.match(mainActivity, /new BridgeWebChromeClient\(getBridge\(\)\)/);
  assert.match(mainActivity, /public Bitmap getDefaultVideoPoster\(\)/);
  assert.match(mainActivity, /Bitmap\.createBitmap\(1,\s*1,\s*Bitmap\.Config\.ARGB_8888\)/);
  const onCreateIdx = mainActivity.indexOf("protected void onCreate");
  const installCallIdx = mainActivity.indexOf("installVideoPosterClient();", onCreateIdx);
  const onStartIdx = mainActivity.indexOf("public void onStart");
  assert.ok(onCreateIdx > 0 && installCallIdx > onCreateIdx && installCallIdx < onStartIdx);

  const win = new Window({ url: "http://localhost/" });
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    HTMLElement: globalThis.HTMLElement,
    Node: globalThis.Node,
  };
  globalThis.window = win as unknown as Window & typeof globalThis.window;
  globalThis.document = win.document as unknown as Document;
  globalThis.HTMLElement = win.HTMLElement as unknown as typeof HTMLElement;
  globalThis.Node = win.Node as unknown as typeof Node;
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root = createRoot(host);
  try {
    await act(async () => {
      root.render(createElement(LaunchSequence, { onRevealHome: () => {}, onDone: () => {} }));
    });
    const video = host.querySelector("video");
    assert.ok(video);
    assert.match(video.getAttribute("poster") ?? "", /^data:image\/gif;base64,/);
    assert.equal(video.classList.contains("on"), false, "video stays hidden until first frame/playing");

    await act(async () => {
      video.dispatchEvent(new win.Event("loadeddata"));
    });
    assert.equal(video.classList.contains("on"), true, "video reveals once first frame is ready");

    await act(async () => {
      root.render(createElement(IntroSplash, { onDone: () => {} }));
    });
    const splashVideo = host.querySelector("video");
    assert.ok(splashVideo);
    assert.match(splashVideo.getAttribute("poster") ?? "", /^data:image\/gif;base64,/);
  } finally {
    await act(async () => {
      root.unmount();
    });
    await win.happyDOM.close();
    globalThis.window = previous.window;
    globalThis.document = previous.document;
    globalThis.HTMLElement = previous.HTMLElement;
    globalThis.Node = previous.Node;
  }
});

test("vs-computer restart confirmation uses short copy in Hebrew and English without changing multiplayer copy", async () => {
  const { copy } = await import("../client/src/copy.ts");
  const { hebrew } = await import("../client/src/i18n/he.ts");
  assert.equal(copy.restartAskVsComputer, "Start a new game?");
  assert.equal(hebrew.restartAskVsComputer, "להתחיל משחק חדש?");
  assert.equal(copy.restartAsk, "Restart this game? You’ll wait until everyone restarts or leaves.");
  assert.equal(hebrew.restartAsk, "להתחיל מחדש? ההמתנה נמשכת עד להתחלה מחדש או ליציאה של כולם.");
});

test("celebration and results leave skip leaveAsk; mid-game leave still confirms", () => {
  const app = readFileSync(path.join(repoRoot, "client/src/App.tsx"), "utf8");
  const leave = app.slice(app.indexOf("async function handleLeave"), app.indexOf("function handleGoHome"));
  assert.match(leave, /async function handleLeave\(skipConfirm\?: boolean\)/);
  assert.match(leave, /!skipConfirm && !state\?\.results/);
  assert.match(leave, /askConfirm\(t\("leaveAsk"\), t\("leave"\)\)/);

  const game = readFileSync(path.join(repoRoot, "client/src/screens/Game.tsx"), "utf8");
  assert.match(game, /onLeave=\{\(\) => onLeave\(true\)\}/);
  assert.match(game, /onClick=\{\(\) => onLeave\(\)\}/);
  assert.match(game, /t\(state\.vsComputer \? "exitGame" : "leaveRoom"\)/);

  const celebration = readFileSync(path.join(repoRoot, "client/src/components/SolveCelebration.tsx"), "utf8");
  assert.match(celebration, /vsComputer \? t\("exitGame"\) : t\("leaveRoom"\)/);

  const waiting = readFileSync(path.join(repoRoot, "client/src/screens/WaitingRoom.tsx"), "utf8");
  assert.match(waiting, /t\(state\.vsComputer \? "exitGame" : "leaveRoom"\)/);

  const roster = readFileSync(path.join(repoRoot, "client/src/components/RoomRoster.tsx"), "utf8");
  assert.match(roster, /t\(state\.vsComputer \? "inGameCount" : "inRoom"/);
  assert.match(roster, /t\(state\.vsComputer \? "playersInGame" : "playersInRoom"\)/);
});

test("vs-computer exit copy has no room/חדר while multiplayer leaveRoom stays unchanged", async () => {
  const { copy } = await import("../client/src/copy.ts");
  const { hebrew } = await import("../client/src/i18n/he.ts");
  assert.equal(copy.exitGame, "Exit");
  assert.equal(hebrew.exitGame, "יציאה");
  assert.doesNotMatch(copy.exitGame, /room/i);
  assert.doesNotMatch(hebrew.exitGame, /חדר/);
  assert.equal(copy.leaveRoom, "Leave room");
  assert.equal(hebrew.leaveRoom, "יציאה מהחדר");
  assert.equal(copy.leave, "Leave");
  assert.equal(hebrew.leave, "יציאה");
  assert.equal(copy.inGameCount, "{count} playing");
  assert.equal(hebrew.inGameCount, "{count} במשחק");
  assert.doesNotMatch(copy.inGameCount, /room/i);
  assert.doesNotMatch(hebrew.inGameCount, /חדר/);
  assert.doesNotMatch(copy.playersInGame, /room/i);
  assert.doesNotMatch(hebrew.playersInGame, /חדר/);
  assert.equal(copy.inRoom, "{count} in room");
  assert.equal(hebrew.inRoom, "{count} בחדר");
  assert.equal(copy.playersInRoom, "Players in this room");
  assert.equal(hebrew.playersInRoom, "שחקנים בחדר");
});
