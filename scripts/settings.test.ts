/**
 * Settings screen (issue #85): surface, alerts, vibration, and the sheet markup.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { before, after, test } from "node:test";
import { build } from "esbuild";
import { Window } from "happy-dom";
import { createElement, act, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import { copy } from "../client/src/copy.ts";
import { hebrew } from "../client/src/i18n/he.ts";
import { LOCALE_KEY } from "../client/src/i18n/locale.ts";
import { safeLocalStorage } from "../client/src/safeStorage.ts";
import { registerSettingsSheet, settingsSheetOpen } from "../client/src/settingsGate.ts";
import {
  isPlayerTurn,
  settingsMode,
  settingsPanelVisible,
} from "../client/src/settingsSurface.ts";
import { APP_VERSION_CODE, APP_VERSION_NAME } from "../client/src/appVersion.ts";
import { setVibrationEnabled, vibrationEnabled, VIBRATION_KEY } from "../client/src/vibration.ts";

const bundlePath = path.join(import.meta.dirname, ".settings-entry.mjs");

type AlertsView =
  | { kind: "native-unavailable" }
  | { kind: "ios-install" }
  | { kind: "unsupported" }
  | { kind: "denied"; platform: "web" | "native" }
  | { kind: "not-asked" }
  | { kind: "granted"; on: boolean };

type SettingsApi = {
  alertsView: () => AlertsView;
  disableAlerts: () => Promise<void>;
  requestTurnAlerts: () => Promise<"on" | "denied" | "dismissed" | "failed">;
  resumeTurnAlerts: () => Promise<"on" | "failed">;
  turnAlertsWanted: () => boolean;
  SettingsScreen: ComponentType<{
    mode: "home" | "screen" | "sheet";
    myTurn: boolean;
    onClose: () => void;
    onHowToPlay: () => void;
  }>;
  socket: { disconnect: () => void; close: () => void };
  I18nProvider: ComponentType<{ initial?: "he" | "en"; children?: unknown }>;
};

let api: SettingsApi;

before(async () => {
  await build({
    stdin: {
      contents: `
        export {
          alertsView,
          disableAlerts,
          requestTurnAlerts,
          resumeTurnAlerts,
          turnAlertsWanted,
        } from "./client/src/pushAlerts.ts";
        export { default as SettingsScreen } from "./client/src/components/SettingsScreen.tsx";
        export { I18nProvider } from "./client/src/i18n/I18nProvider.tsx";
        export { socket } from "./client/src/socket.ts";
      `,
      resolveDir: path.join(import.meta.dirname, ".."),
      sourcefile: "settings-entry.tsx",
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
      __APP_VERSION__: JSON.stringify("1.0.61"),
      __APP_VERSION_CODE__: JSON.stringify("61"),
    },
    external: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime"],
  });
  api = await import(pathToFileURL(bundlePath).href);
});

after(async () => {
  api?.socket.disconnect();
  api?.socket.close();
  await rm(bundlePath, { force: true });
});

const alertsView = () => api.alertsView();
const disableAlerts = () => api.disableAlerts();
const requestTurnAlerts = () => api.requestTurnAlerts();
const resumeTurnAlerts = () => api.resumeTurnAlerts();
const turnAlertsWanted = () => api.turnAlertsWanted();
const SettingsScreen = (props: {
  mode: "home" | "screen" | "sheet";
  myTurn: boolean;
  onClose: () => void;
  onHowToPlay: () => void;
}) => createElement(api.SettingsScreen, props);

const repoRoot = path.join(import.meta.dirname, "..");
const FLAG = "ofiny_turn_alerts";

test("settings gear is on home, the lobby, setup, play, and results", () => {
  const home = { launchDone: true, guide: false, reconnecting: false, inRoom: false, phase: undefined, showResults: false, showWaiting: false };
  assert.equal(settingsMode(home), "home");
  assert.equal(settingsMode({ ...home, inRoom: true, phase: "lobby" }), "screen");
  assert.equal(settingsMode({ ...home, inRoom: true, phase: "setup" }), "sheet");
  assert.equal(settingsMode({ ...home, inRoom: true, phase: "playing" }), "sheet");
  assert.equal(settingsMode({ ...home, inRoom: true, phase: "playing", showResults: true }), "sheet");
  assert.equal(settingsMode({ ...home, guide: true }), null);
  assert.equal(settingsMode({ ...home, reconnecting: true }), null);
  assert.equal(settingsMode({ ...home, showWaiting: true, inRoom: true, phase: "playing" }), null);
  assert.equal(settingsMode({ ...home, launchDone: false }), null);
});

test("settings stays open across the guide and closes when the round ends", () => {
  assert.equal(settingsPanelVisible({
    open: true,
    guide: true,
    mode: null,
    showResults: false,
    openedOnResults: false,
  }), false);
  assert.equal(settingsPanelVisible({
    open: true,
    guide: false,
    mode: "screen",
    showResults: false,
    openedOnResults: false,
  }), true);
  assert.equal(settingsPanelVisible({
    open: true,
    guide: false,
    mode: "sheet",
    showResults: true,
    openedOnResults: false,
  }), false);
  assert.equal(settingsPanelVisible({
    open: true,
    guide: false,
    mode: "sheet",
    showResults: true,
    openedOnResults: true,
  }), true);
});

test("the turn banner follows a transition onto this player's turn", () => {
  const base = {
    phase: "playing",
    paused: false,
    results: null,
    turnPlayerId: "other",
    players: [{ id: "me", hasSolved: false, wantsRestart: false }],
  };
  assert.equal(isPlayerTurn(base, "me"), false);
  assert.equal(isPlayerTurn({ ...base, turnPlayerId: "me" }, "me"), true);
  assert.equal(isPlayerTurn({ ...base, turnPlayerId: "me", paused: true }, "me"), false);
  assert.equal(isPlayerTurn({ ...base, turnPlayerId: "me", results: {} }, "me"), false);
  assert.equal(isPlayerTurn({ ...base, turnPlayerId: "me", players: [{ id: "me", hasSolved: true }] }, "me"), false);
});

test("turn alerts stay off until granted, and a revoke keeps the preference", async () => {
  const win = new Window({ url: "http://localhost/" });
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  globalThis.window = win as unknown as Window & typeof globalThis.window;
  globalThis.document = win.document as unknown as Document;
  const notification = {
    permission: "default" as NotificationPermission,
    requestPermission: async () => "default" as NotificationPermission,
  };
  const previous = {
    Notification: Object.getOwnPropertyDescriptor(globalThis, "Notification"),
    PushManager: Object.getOwnPropertyDescriptor(globalThis, "PushManager"),
  };
  Object.defineProperty(globalThis, "Notification", { configurable: true, value: notification });
  Object.defineProperty(win, "Notification", { configurable: true, value: notification });
  Object.defineProperty(globalThis, "PushManager", { configurable: true, value: function PushManager() {} });
  Object.defineProperty(win, "PushManager", { configurable: true, value: function PushManager() {} });
  Object.defineProperty(globalThis.navigator, "serviceWorker", { configurable: true, value: {} });
  safeLocalStorage.removeItem(FLAG);

  assert.deepEqual(alertsView(), { kind: "not-asked" });
  notification.requestPermission = async () => {
    notification.permission = "default";
    return "default";
  };
  assert.equal(await requestTurnAlerts(), "dismissed");
  assert.equal(turnAlertsWanted(), false);
  assert.deepEqual(alertsView(), { kind: "not-asked" });

  notification.requestPermission = async () => {
    notification.permission = "denied";
    return "denied";
  };
  assert.equal(await requestTurnAlerts(), "denied");
  assert.deepEqual(alertsView(), { kind: "denied", platform: "web" });

  notification.permission = "granted";
  safeLocalStorage.setItem(FLAG, "1");
  assert.deepEqual(alertsView(), { kind: "granted", on: true });
  notification.permission = "denied";
  assert.deepEqual(alertsView(), { kind: "denied", platform: "web" });
  assert.equal(turnAlertsWanted(), true);
  notification.permission = "granted";
  assert.deepEqual(alertsView(), { kind: "granted", on: true });

  notification.permission = "granted";
  await disableAlerts();
  assert.equal(turnAlertsWanted(), false);
  assert.deepEqual(alertsView(), { kind: "granted", on: false });
  assert.equal(await resumeTurnAlerts(), "failed");
  assert.equal(turnAlertsWanted(), false);

  if (previous.Notification) Object.defineProperty(globalThis, "Notification", previous.Notification);
  else delete (globalThis as { Notification?: unknown }).Notification;
  if (previous.PushManager) Object.defineProperty(globalThis, "PushManager", previous.PushManager);
  else delete (globalThis as { PushManager?: unknown }).PushManager;
  globalThis.window = previousWindow;
  globalThis.document = previousDocument;
  await win.happyDOM.close();
});

test("vibration defaults on and survives a blocked write for the session", async () => {
  const win = new Window({ url: "http://localhost/" });
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  globalThis.window = win as unknown as Window & typeof globalThis.window;
  globalThis.document = win.document as unknown as Document;
  try {
    safeLocalStorage.removeItem(VIBRATION_KEY);
    assert.equal(vibrationEnabled(), true);
    setVibrationEnabled(false);
    assert.equal(safeLocalStorage.getItem(VIBRATION_KEY), "0");
    assert.equal(vibrationEnabled(), false);
    setVibrationEnabled(true);
    assert.equal(vibrationEnabled(), true);

    const real = Object.getOwnPropertyDescriptor(win, "localStorage");
    Object.defineProperty(win, "localStorage", {
      configurable: true,
      get() {
        throw new DOMException("blocked", "SecurityError");
      },
    });
    setVibrationEnabled(false);
    assert.equal(vibrationEnabled(), false);
    if (real) Object.defineProperty(win, "localStorage", real);
    setVibrationEnabled(true);
    assert.equal(vibrationEnabled(), true);
  } finally {
    globalThis.window = previousWindow;
    globalThis.document = previousDocument;
    await win.happyDOM.close();
  }
});

test("a settings sheet holds incoming dialogs until it closes", () => {
  assert.equal(settingsSheetOpen(), false);
  const close = registerSettingsSheet();
  assert.equal(settingsSheetOpen(), true);
  close();
  assert.equal(settingsSheetOpen(), false);
});

test("settings copy is bilingual and the screen matches the spec", async () => {
  assert.equal(copy.settings, "Settings");
  assert.equal(hebrew.settings, "הגדרות");
  assert.equal(copy.settingsClose, "Close");
  assert.equal(hebrew.settingsClose, "סגירה");
  assert.equal(copy.settingsNotify, "Notify me when it’s my turn");
  assert.equal(hebrew.settingsNotify, "הודיעו לי כשתורי");
  assert.equal(hebrew.settingsAlertsExplain, "נשלח התראה רק כשמגיע תורך.");
  assert.equal(hebrew.settingsAlertsLater, "התראות תור עדיין לא זמינות באפליקציה.");
  assert.equal(hebrew.settingsLanguageHome, "אפשר לשנות שפה ממסך הבית");
  assert.equal(hebrew.settingsGuideHome, "זמין ממסך הבית");
  assert.equal(hebrew.settingsYourTurn, "תורך");
  assert.equal(hebrew.backToGame, "חזרה למשחק");
  assert.equal(hebrew.contactUs, "צרו קשר");
  assert.equal(copy.settingsVersion, "Version {version} ({build})");
  assert.equal(hebrew.settingsVersion, "גרסה {version} ({build})");
  assert.equal(APP_VERSION_NAME, "1.0.61");
  assert.equal(APP_VERSION_CODE, "61");
  assert.equal(`Version ${APP_VERSION_NAME} (${APP_VERSION_CODE})`, "Version 1.0.61 (61)");

  // About must not hardcode the version string in the Settings UI source.
  const settingsSrc = readFileSync(
    path.join(repoRoot, "client/src/components/SettingsScreen.tsx"),
    "utf8",
  );
  assert.doesNotMatch(settingsSrc, /1\.0\.61/);
  assert.match(settingsSrc, /useInstalledVersion/);
  assert.match(settingsSrc, /settingsVersion/);
  const appVersionSrc = readFileSync(path.join(repoRoot, "client/src/appVersion.ts"), "utf8");
  assert.match(appVersionSrc, /__APP_VERSION__/);
  assert.match(appVersionSrc, /App\.getInfo/);
  const viteSrc = readFileSync(path.join(repoRoot, "client/vite.config.ts"), "utf8");
  assert.match(viteSrc, /__APP_VERSION__/);
  assert.match(viteSrc, /ANDROID_VERSION_NAME/);

  const app = readFileSync(path.join(repoRoot, "client/src/App.tsx"), "utf8");
  assert.match(app, /<SettingsGear /);
  assert.doesNotMatch(app, /TurnAlertsToggle/);
  const gradle = readFileSync(path.join(repoRoot, "android/app/build.gradle"), "utf8");
  assert.match(gradle, /"61"/);
  assert.match(gradle, /"1\.0\.61"/);
  const css = readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8");
  assert.match(css, /\.settings-gear[\s\S]*min-width:\s*48px/);
  assert.match(css, /\.settings-gear[\s\S]*min-height:\s*48px/);
  assert.match(css, /max-height:\s*85dvh/);
  {
    const start = css.indexOf(".settings-helper");
    const end = css.indexOf(".nl-invite-banner", start);
    const settingsCss = css.slice(start, end === -1 ? start + 2500 : end);
    assert.doesNotMatch(settingsCss, /opacity:\s*0(?!\.)/);
  }
  const game = readFileSync(path.join(repoRoot, "client/src/screens/Game.tsx"), "utf8");
  assert.match(game, /useSettingsSheetOpen/);
  assert.match(game, /!settingsSheet/);

  const win = new Window({ url: "http://localhost/" });
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    HTMLElement: globalThis.HTMLElement,
    Node: globalThis.Node,
    KeyboardEvent: globalThis.KeyboardEvent,
  };
  globalThis.window = win as unknown as Window & typeof globalThis.window;
  globalThis.document = win.document as unknown as Document;
  globalThis.HTMLElement = win.HTMLElement as unknown as typeof HTMLElement;
  globalThis.Node = win.Node as unknown as typeof Node;
  globalThis.KeyboardEvent = win.KeyboardEvent as unknown as typeof KeyboardEvent;
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const notification = {
    permission: "default" as NotificationPermission,
    requestPermission: async () => "default" as NotificationPermission,
  };
  let prompted = 0;
  notification.requestPermission = async () => {
    prompted += 1;
    return "default";
  };
  Object.defineProperty(win, "Notification", { configurable: true, value: notification });
  Object.defineProperty(globalThis, "Notification", { configurable: true, value: notification });
  Object.defineProperty(win, "PushManager", { configurable: true, value: function PushManager() {} });
  Object.defineProperty(globalThis, "PushManager", { configurable: true, value: function PushManager() {} });
  Object.defineProperty(win.navigator, "serviceWorker", { configurable: true, value: {} });
  Object.defineProperty(globalThis.navigator, "serviceWorker", { configurable: true, value: {} });

  const host = win.document.createElement("div");
  win.document.body.appendChild(host);
  const root = createRoot(host);
  let closed = 0;
  let guides = 0;
  let myTurn = false;
  function render(mode: "home" | "screen" | "sheet", turn = myTurn) {
    myTurn = turn;
    return createElement(api.I18nProvider, { initial: "en" }, createElement(SettingsScreen, {
      mode,
      myTurn: turn,
      onClose: () => {
        closed += 1;
      },
      onHowToPlay: () => {
        guides += 1;
      },
    }));
  }

  try {
    await act(async () => {
      root.render(render("screen"));
    });
    assert.equal(host.querySelector(".settings-screen")?.getAttribute("role"), "dialog");
    assert.equal(win.document.activeElement?.id, "settings-title");
    assert.match(host.textContent ?? "", /Version 1\.0.61 \(61\)/);
    assert.match(host.textContent ?? "", /Notify me when it’s my turn/);
    assert.equal(host.querySelector("[role='switch']")?.getAttribute("aria-checked"), "false");
    assert.equal(host.textContent?.includes("Leave room") ?? false, false);
    assert.equal(host.textContent?.includes("intro") ?? false, false);
    const privacy = host.querySelector("a[href='/privacy']");
    const terms = host.querySelector("a[href='/terms']");
    assert.equal(privacy?.getAttribute("target"), "_blank");
    assert.equal(terms?.getAttribute("target"), "_blank");
    assert.equal(host.querySelector("a[href='mailto:ninelock.app@gmail.com']")?.textContent?.includes("ninelock.app@gmail.com"), true);

    const notify = host.querySelector<HTMLButtonElement>("[role='switch']");
    assert.ok(notify);
    await act(async () => {
      notify.click();
    });
    assert.equal(prompted, 0);
    assert.match(host.textContent ?? "", /We’ll send a notification only when it’s your turn/);
    const notNow = [...host.querySelectorAll("button")].find((button) => button.textContent === "Not now");
    assert.ok(notNow);
    await act(async () => {
      notNow.click();
    });
    assert.equal(prompted, 0);
    assert.equal(host.textContent?.includes("We’ll send a notification"), false);

    await act(async () => {
      notify.click();
    });
    const cont = [...host.querySelectorAll("button")].find((button) => button.textContent === "Continue");
    assert.ok(cont);
    await act(async () => {
      cont.click();
    });
    assert.equal(prompted, 1);
    assert.equal(host.querySelector("[role='switch']")?.getAttribute("aria-checked"), "false");

    const he = [...host.querySelectorAll("button")].find((button) => button.textContent === "עברית");
    assert.ok(he);
    await act(async () => {
      he.click();
    });
    assert.equal(win.document.documentElement.dir, "rtl");
    assert.equal(win.localStorage.getItem(LOCALE_KEY), "he");
    assert.match(host.textContent ?? "", /הגדרות/);
    assert.equal(host.querySelector(".settings-screen"), host.querySelector("[role='dialog']"));

    const how = [...host.querySelectorAll("button")].find((button) => button.textContent?.includes("איך משחקים"));
    assert.ok(how);
    await act(async () => {
      how.click();
    });
    assert.equal(guides, 1);

    await act(async () => {
      root.render(render("sheet", false));
    });
    assert.ok(host.querySelector(".settings-scrim"));
    assert.equal(host.querySelector(".settings-sheet")?.getAttribute("role"), null);
    const lang = [...host.querySelectorAll("button")].find((button) => button.textContent === "English");
    assert.equal(lang?.getAttribute("aria-disabled"), "true");
    assert.match(host.textContent ?? "", /אפשר לשנות שפה ממסך הבית/);
    const guide = [...host.querySelectorAll("button")].find((button) => button.textContent?.includes("איך משחקים"));
    assert.equal(guide?.getAttribute("aria-disabled"), "true");
    const guidesBefore = guides;
    await act(async () => {
      guide?.click();
      lang?.click();
    });
    assert.equal(guides, guidesBefore);
    assert.equal(win.document.documentElement.dir, "rtl");
    assert.equal(host.querySelector("[role='status']"), null);

    await act(async () => {
      root.render(render("sheet", true));
    });
    const status = host.querySelector("[role='status']");
    assert.match(status?.textContent ?? "", /תורך/);
    assert.equal(status?.querySelector("svg")?.getAttribute("aria-hidden"), "true");
    const backToGame = [...host.querySelectorAll("button")].find((button) => button.textContent === "חזרה למשחק");
    assert.ok(backToGame);
    await act(async () => {
      backToGame.click();
    });
    assert.equal(closed, 1);

    await act(async () => {
      win.document.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    assert.ok(closed >= 2);
  } finally {
    await act(async () => {
      root.unmount();
    });
    globalThis.window = previous.window;
    globalThis.document = previous.document;
    globalThis.HTMLElement = previous.HTMLElement;
    globalThis.Node = previous.Node;
    globalThis.KeyboardEvent = previous.KeyboardEvent;
    delete (globalThis as { Notification?: unknown }).Notification;
    delete (globalThis as { PushManager?: unknown }).PushManager;
    await win.happyDOM.close();
  }
});
