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
  SKIP_TARGET_PX,
  SPLASH_HOLD_AFTER_READY_MS,
  SPLASH_MAX_MS,
  hasSeenIntro,
  launchElapsedMs,
  markIntroSeen,
  shouldSkipSplash,
  splashHoldAfterReady,
  type StorageLike,
} from "../client/src/howToPlay.ts";
import { copy, copyHe, roomPhrase } from "../client/src/copy.ts";
import { freshRoomJoin } from "../client/src/freshRoom.ts";
import { CODE_INVALID, NAME_REQUIRED, entryErrorField, validateHomeEntry } from "../client/src/homeEntry.ts";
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

after(async () => {
  await rm(lobbyBundle, { force: true });
});

async function loadLobby() {
  if (Lobby) return Lobby;
  await build({
    stdin: {
      contents: `export { default } from "./client/src/screens/Lobby.tsx";`,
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

test("splash is at most 1.5s and invite links skip it", () => {
  assert.equal(SPLASH_MAX_MS, 1500);
  assert.ok(SPLASH_MAX_MS <= 1500);
  assert.equal(SPLASH_HOLD_AFTER_READY_MS, 500);
  assert.equal(launchElapsedMs(), 0);
  assert.equal(splashHoldAfterReady(0), 500);
  assert.equal(splashHoldAfterReady(1000), 500);
  assert.equal(splashHoldAfterReady(1200), 300);
  assert.equal(splashHoldAfterReady(1500), 0);
  assert.equal(splashHoldAfterReady(3922), 0);
  assert.equal(splashHoldAfterReady(Number.NaN), 500);
  assert.equal(SKIP_TARGET_PX, 44);
  assert.equal(
    shouldSkipSplash({ roomCode: "1234", savedSession: false, guide: false, seenIntro: false }),
    true,
  );
  assert.equal(
    shouldSkipSplash({ roomCode: null, savedSession: false, guide: false, seenIntro: false }),
    false,
  );
  assert.equal(
    shouldSkipSplash({ roomCode: null, savedSession: true, guide: false, seenIntro: false }),
    true,
  );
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

test("splash skip is visible, at least 44px, and the overlay ends by 1.5s", async () => {
  const css = readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8");
  const skip = cssBlock(css, ".launch-skip {");
  assert.match(skip, /min-width:\s*44px/);
  assert.match(skip, /min-height:\s*44px/);
  const narrow = css.slice(css.indexOf("@media (max-width: 390px)"));
  assert.match(narrow, /object-fit:\s*contain/);
  assert.match(narrow, /object-position:\s*center center/);

  const indexHtml = readFileSync(path.join(repoRoot, "client/index.html"), "utf8");
  assert.match(indexHtml, /id="boot-splash"/);
  assert.match(indexHtml, /id="boot-skip"/);
  assert.match(indexHtml, /min-width:\s*44px/);
  assert.match(indexHtml, /min-height:\s*44px/);
  const skipAt = indexHtml.indexOf('id="boot-skip"');
  const moduleAt = indexHtml.indexOf('<script type="module"');
  assert.ok(skipAt > 0 && moduleAt > skipAt);

  const launch = readFileSync(path.join(repoRoot, "client/src/screens/LaunchSequence.tsx"), "utf8");
  assert.match(launch, /SPLASH_MAX_MS/);
  assert.match(launch, /splashHoldAfterReady/);
  assert.doesNotMatch(launch, /setTimeout\(\s*endLaunch,\s*SPLASH_MAX_MS\s*\)/);
  assert.doesNotMatch(launch, /INTRO_STALL_MS|OPENING_BRAND_MS|INTRO_PLACEHOLDER_MS/);
  const intro = readFileSync(path.join(repoRoot, "client/src/screens/IntroSplash.tsx"), "utf8");
  assert.match(intro, /SPLASH_MAX_MS/);
  assert.match(intro, /splashHoldAfterReady/);
  assert.match(intro, /copy\.skip/);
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
  const style = win.document.createElement("style");
  style.textContent = `.launch-skip{min-width:44px;min-height:44px;}`;
  win.document.head.appendChild(style);
  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root = createRoot(host);
  let done = 0;
  let revealed = 0;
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
    assert.match(host.innerHTML, /botimon-intro\.mp4/);
    const button = host.querySelector(".launch-skip");
    assert.ok(button);
    assert.equal(button.textContent?.trim(), "Skip");
    const measured = win.getComputedStyle(button as unknown as Element);
    const minHeight = Number.parseFloat(measured.minHeight);
    const minWidth = Number.parseFloat(measured.minWidth);
    assert.ok(minHeight >= SKIP_TARGET_PX, `skip min-height ${measured.minHeight}`);
    assert.ok(minWidth >= SKIP_TARGET_PX, `skip min-width ${measured.minWidth}`);
    assert.ok(delays.some((ms) => ms === SPLASH_HOLD_AFTER_READY_MS));
    assert.ok(delays.every((ms) => ms <= SPLASH_HOLD_AFTER_READY_MS));
    await act(async () => {
      button.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
    });
    assert.equal(done, 1);

    await act(async () => {
      root.render(createElement(IntroSplash, { onDone: () => {} }));
    });
    const introSkip = host.querySelector(".launch-skip");
    assert.equal(introSkip?.textContent?.trim(), "Skip");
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
});

function lobbyProps(onJoin: (name: string, code: string, intent: "create" | "join") => void, extra: Record<string, unknown> = {}) {
  return {
    state: null,
    playerId: null,
    busy: false,
    error: null,
    initialRoomCode: null,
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
    assert.equal(host.querySelector("#name")?.hasAttribute("required"), false);
    assert.equal(host.querySelector("#code-hint")?.textContent?.trim(), "Leave the code empty to create a new room, or enter a 4-digit code and tap Join with code.");
    assert.equal([...host.querySelectorAll("button")].some((b) => b.textContent?.trim() === "Create room"), true);
    assert.equal([...host.querySelectorAll("button")].some((b) => b.textContent?.trim() === "Join with code"), true);
    assert.equal([...host.querySelectorAll("button")].some((b) => b.textContent?.trim() === "Create / join room"), false);

    await click("Create room");
    assert.equal(calls.length, 0);
    const name = host.querySelector("#name") as HTMLInputElement;
    assert.equal(name.getAttribute("aria-describedby"), "name-error");
    assert.equal(name.getAttribute("aria-invalid"), "true");
    assert.equal(host.querySelector("#name-error")?.textContent, NAME_REQUIRED);

    await typeInto("#name", "Ada");
    await typeInto("#code", "12ab");
    assert.equal((host.querySelector("#code") as HTMLInputElement).value, "12ab");
    await click("Join with code");
    assert.equal(calls.length, 0);
    assert.equal(host.querySelector("#code")?.getAttribute("aria-describedby"), "code-hint code-error");
    assert.match(host.querySelector("#code-error")?.textContent ?? "", /4 digits/);

    await typeInto("#code", "1234");
    await click("Join with code");
    assert.deepEqual(calls, [{ name: "Ada", code: "1234", intent: "join" }]);

    await typeInto("#code", "");
    await click("Create room");
    assert.equal(calls[1]?.intent, "create");
    assert.equal(calls[1]?.code, "");
  });
});

test("an expired invite offers a new room, and a taken code says the room exists", async () => {
  assert.equal(copy.roomNotFoundExpired, "Room not found. It may have expired.");
  assert.equal(copy.createNewRoom, "Create a new room");
  assert.equal(copy.roomAlreadyExists, "That room already exists.");
  assert.equal(copyHe.roomNotFoundExpired, "החדר לא נמצא. ייתכן שתוקפו פג.");
  assert.equal(copyHe.createNewRoom, "צור חדר חדש");
  assert.equal(copyHe.roomAlreadyExists, "החדר הזה כבר קיים.");
  assert.equal(roomPhrase("createNewRoom", "he"), copyHe.createNewRoom);
  assert.equal(roomPhrase("createNewRoom", "he-IL"), copyHe.createNewRoom);
  assert.equal(roomPhrase("roomAlreadyExists", "en"), copy.roomAlreadyExists);
  const bidi = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/;
  assert.doesNotMatch(copyHe.roomNotFoundExpired, bidi);
  assert.doesNotMatch(copyHe.createNewRoom, bidi);
  assert.doesNotMatch(copyHe.roomAlreadyExists, bidi);
  const css = readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8");
  const inviteActions = cssBlock(css, ".invite-missing-actions .btn {");
  assert.match(inviteActions, /min-height:\s*48px/);
  assert.match(inviteActions, /min-width:\s*48px/);

  const Home = await loadLobby();
  const joins: Array<{ name: string; code: string; intent: string }> = [];
  const created: string[] = [];
  await withDom(async ({ host, root, typeInto, click }) => {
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
    assert.equal(host.querySelector("#name")?.getAttribute("aria-invalid"), null);

    await click("Create a new room");
    assert.deepEqual(created, []);
    assert.equal(joins.length, 0);
    assert.equal(host.querySelector("#name-error")?.textContent, NAME_REQUIRED);

    await typeInto("#name", "Ada");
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

    host.ownerDocument.documentElement.lang = "he";
    await act(async () => {
      root.render(createElement(Home, lobbyProps(() => {}, {
        error: "Room not found.",
        initialRoomCode: "9191",
      })));
    });
    assert.equal(host.querySelector("#invite-room-missing")?.textContent, "החדר לא נמצא. ייתכן שתוקפו פג.");
    const hebrewCreate = [...host.querySelectorAll("button")].find(
      (button) => button.textContent?.trim() === "צור חדר חדש",
    );
    const hebrewJoin = [...host.querySelectorAll("button")].find(
      (button) => button.textContent?.trim() === "Join room",
    );
    assert.ok(hebrewCreate);
    assert.ok(hebrewJoin);
    assert.match(hebrewCreate.className, /btn-primary/);
    assert.match(hebrewJoin.className, /btn-ghost/);
    const hebrewOrder = [...host.querySelectorAll(".invite-missing-actions > *")].map(
      (el) => el.textContent?.trim(),
    );
    assert.deepEqual(hebrewOrder, [
      "החדר לא נמצא. ייתכן שתוקפו פג.",
      "צור חדר חדש",
      "Join room",
    ]);

    await act(async () => {
      root.render(createElement(Home, lobbyProps(() => {}, {
        error: "That room already exists.",
        initialRoomCode: null,
      })));
    });
    assert.equal(host.querySelector("#code-error")?.textContent, "החדר הזה כבר קיים.");
    host.ownerDocument.documentElement.lang = "en";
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
  assert.ok(confirmAt < back.indexOf("leave the app"));
  assert.ok(confirmAt < back.indexOf("handleLeave"));
  assert.match(app, /askConfirm\(`Remove [^`]+`, copy\.remove\)/);
  assert.match(app, /askConfirm\("Restart this game\?[^"]*", copy\.restart\)/);
  assert.match(app, /askConfirm\("Leave this game\?", copy\.leave\)/);
  assert.match(app, /leave the app\?", copy\.leave\)/);
  const skip = app.slice(app.indexOf("function shouldSkipLaunch"), app.indexOf("export default function App"));
  assert.match(skip, /shouldSkipSplash/);
  assert.match(skip, /readRoomFromUrl\(\)/);
  // A saved-name invite auto-joins. It must not pass "create", so a dead room is not recreated.
  const deepLink = app.slice(
    app.indexOf("if (!Capacitor.isNativePlatform()) return;"),
    app.indexOf("Once we have a room"),
  );
  assert.match(deepLink, /joinRef\.current\(name, code\)/);
  assert.doesNotMatch(deepLink, /"create"/);
  assert.match(app, /intent: "create" \| "join" = "join"/);

  const game = readFileSync(path.join(repoRoot, "client/src/screens/Game.tsx"), "utf8");
  const restart = game.slice(game.indexOf('className="restart-actions"'), game.indexOf("Leave room"));
  assert.match(restart, /copy\.restartNote/);
  const strings = readFileSync(path.join(repoRoot, "client/src/copy.ts"), "utf8");
  assert.match(strings, /Everyone needs to agree\./);
  assert.match(strings, /Leave the code empty to create a new room/);
  const celebration = readFileSync(path.join(repoRoot, "client/src/components/SolveCelebration.tsx"), "utf8");
  const celebrationRestart = celebration.slice(celebration.indexOf("onRestart"), celebration.indexOf("Leave room"));
  assert.match(celebrationRestart, /btn-ghost/);
  assert.doesNotMatch(celebrationRestart, /btn-coral/);
  assert.match(celebration, /Continue/);
  assert.match(restart, /btn-ghost restart-btn/);
  assert.doesNotMatch(restart, /btn-coral/);

  const smoke = readFileSync(path.join(repoRoot, "scripts/android-emulator-smoke.mjs"), "utf8");
  assert.match(smoke, /clickButton\("Create room"\)/);
  assert.doesNotMatch(smoke, /Create \/ join room/);
  assert.match(smoke, /data-testid="confirm-yes"/);
  assert.doesNotMatch(smoke, /tapLabeled\([^)]*"Confirm"\)/);
  const dialog = readFileSync(path.join(repoRoot, "client/src/components/ConfirmDialog.tsx"), "utf8");
  assert.match(dialog, /data-testid="confirm-yes"/);
  assert.doesNotMatch(dialog, />\s*Confirm\s*</);
});
