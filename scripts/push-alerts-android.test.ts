/**
 * Client Android pushAlerts states / permissions / errors (issue #86).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { after, before, beforeEach, test } from "node:test";
import { build } from "esbuild";
import { Window } from "happy-dom";
import { copy } from "../client/src/copy.ts";
import { hebrew } from "../client/src/i18n/he.ts";
import { safeLocalStorage } from "../client/src/safeStorage.ts";

const repoRoot = path.join(import.meta.dirname, "..");
const bundlePath = path.join(import.meta.dirname, ".push-alerts-android-entry.mjs");
const FLAG = "ofiny_turn_alerts";

let win: Window;

type AlertsView =
  | { kind: "native-unavailable" }
  | { kind: "ios-install" }
  | { kind: "unsupported" }
  | { kind: "denied"; platform: "web" | "native" }
  | { kind: "not-asked" }
  | { kind: "granted"; on: boolean };

type Api = {
  alertsView: () => AlertsView;
  requestTurnAlerts: () => Promise<"on" | "denied" | "dismissed" | "failed">;
  resumeTurnAlerts: () => Promise<"on" | "failed">;
  disableAlerts: () => Promise<void>;
  turnAlertsWanted: () => boolean;
  refreshAndroidPermission: () => Promise<void>;
  isAndroidNative: () => boolean;
  socket: { disconnect: () => void; close: () => void };
};

let api: Api;
let permissionState: "prompt" | "granted" | "denied" = "prompt";
let registerShouldFail = false;
let lastSavedToken: string | null = null;
let platform = "web";

before(async () => {
  await build({
    stdin: {
      contents: `
        export {
          alertsView,
          requestTurnAlerts,
          resumeTurnAlerts,
          disableAlerts,
          turnAlertsWanted,
          refreshAndroidPermission,
          isAndroidNative,
        } from "./client/src/pushAlerts.ts";
        export { socket } from "./client/src/socket.ts";
      `,
      resolveDir: repoRoot,
      sourcefile: "push-alerts-android-entry.ts",
      loader: "ts",
    },
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    outfile: bundlePath,
    define: {
      "import.meta.env.PROD": "false",
      "import.meta.env.DEV": "true",
      "import.meta.env.VITE_GAME_SERVER_URL": "undefined",
      "import.meta.env.VITE_PUBLIC_GAME_URL": "undefined",
    },
    plugins: [
      {
        name: "mock-capacitor-and-socket",
        setup(buildApi) {
          buildApi.onResolve({ filter: /^@capacitor\/core$/ }, () => ({
            path: "capacitor-core-mock",
            namespace: "mock",
          }));
          buildApi.onResolve({ filter: /^@capacitor\/push-notifications$/ }, () => ({
            path: "capacitor-push-mock",
            namespace: "mock",
          }));
          buildApi.onResolve({ filter: /socket(\.ts)?$/ }, (args) => {
            if (args.path.includes("node_modules")) return null;
            return { path: "socket-mock", namespace: "mock" };
          });
          buildApi.onLoad({ filter: /^capacitor-core-mock$/, namespace: "mock" }, () => ({
            contents: `
              export const Capacitor = {
                isNativePlatform() { return globalThis.__NL_PLATFORM !== "web"; },
                getPlatform() { return globalThis.__NL_PLATFORM || "web"; },
              };
            `,
            loader: "js",
          }));
          buildApi.onLoad({ filter: /^capacitor-push-mock$/, namespace: "mock" }, () => ({
            contents: `
              export const PushNotifications = {
                async checkPermissions() {
                  return { receive: globalThis.__NL_PERM || "prompt" };
                },
                async requestPermissions() {
                  const next = globalThis.__NL_REQUEST_RESULT || "granted";
                  globalThis.__NL_PERM = next;
                  return { receive: next };
                },
                async createChannel() {},
                async register() {
                  if (globalThis.__NL_REGISTER_FAIL) throw new Error("register failed");
                  queueMicrotask(() => {
                    for (const fn of globalThis.__NL_REG_LISTENERS || []) fn({ value: "fcm_" + "B".repeat(140) });
                  });
                },
                async unregister() {},
                async addListener(event, cb) {
                  if (event === "registration") {
                    globalThis.__NL_REG_LISTENERS = globalThis.__NL_REG_LISTENERS || [];
                    globalThis.__NL_REG_LISTENERS.push(cb);
                  }
                  if (event === "registrationError") {
                    globalThis.__NL_ERR_LISTENERS = globalThis.__NL_ERR_LISTENERS || [];
                    globalThis.__NL_ERR_LISTENERS.push(cb);
                  }
                  return { remove: async () => {} };
                },
              };
            `,
            loader: "js",
          }));
          buildApi.onLoad({ filter: /^socket-mock$/, namespace: "mock" }, () => ({
            contents: `
              export const socket = { connected: true, disconnect() {}, close() {} };
              export async function getPushKey() { return { ok: true, publicKey: "x" }; }
              export async function savePushSubscription() { return { ok: true }; }
              export async function saveFcmToken(token) {
                globalThis.__NL_SAVED_TOKEN = token;
                if (globalThis.__NL_SAVE_FAIL) return { ok: false, error: "fail", errorCode: "ALERTS_FAILED" };
                return { ok: true };
              }
              export async function removePushSubscription() {
                globalThis.__NL_SAVED_TOKEN = null;
                return { ok: true };
              }
            `,
            loader: "js",
          }));
        },
      },
    ],
  });
  api = await import(pathToFileURL(bundlePath).href);
});

after(async () => {
  api?.socket.disconnect();
  api?.socket.close();
  await rm(bundlePath, { force: true });
  if (win) await win.happyDOM.close();
});

beforeEach(() => {
  if (win) {
    void win.happyDOM.close();
  }
  win = new Window({ url: "http://localhost/" });
  globalThis.window = win as unknown as Window & typeof globalThis.window;
  globalThis.document = win.document as unknown as Document;
  (globalThis as { __NL_SAVED_TOKEN?: string | null }).__NL_SAVED_TOKEN = null;
  (globalThis as { __NL_SAVE_FAIL?: boolean }).__NL_SAVE_FAIL = false;
  safeLocalStorage.removeItem(FLAG);
});

function setAndroid(perm: "prompt" | "granted" | "denied") {
  platform = "android";
  permissionState = perm;
  registerShouldFail = false;
  lastSavedToken = null;
  (globalThis as { __NL_PLATFORM?: string }).__NL_PLATFORM = "android";
  (globalThis as { __NL_PERM?: string }).__NL_PERM = perm;
  (globalThis as { __NL_REGISTER_FAIL?: boolean }).__NL_REGISTER_FAIL = false;
  (globalThis as { __NL_REQUEST_RESULT?: string }).__NL_REQUEST_RESULT = "granted";
  (globalThis as { __NL_REG_LISTENERS?: unknown[] }).__NL_REG_LISTENERS = [];
  (globalThis as { __NL_SAVE_FAIL?: boolean }).__NL_SAVE_FAIL = false;
  safeLocalStorage.removeItem(FLAG);
}

test("iOS native stays unavailable; Android is supported", async () => {
  (globalThis as { __NL_PLATFORM?: string }).__NL_PLATFORM = "ios";
  assert.equal(api.isAndroidNative(), false);
  assert.deepEqual(api.alertsView(), { kind: "native-unavailable" });

  setAndroid("prompt");
  assert.equal(api.isAndroidNative(), true);
  await api.refreshAndroidPermission();
  assert.deepEqual(api.alertsView(), { kind: "not-asked" });
});

test("Android denied shows Off + disabled Denied state and keeps preference", async () => {
  setAndroid("denied");
  safeLocalStorage.setItem(FLAG, "1");
  await api.refreshAndroidPermission();
  assert.deepEqual(api.alertsView(), { kind: "denied", platform: "native" });
  assert.equal(api.turnAlertsWanted(), true);
});

test("Android 12-style granted path turns on without a runtime prompt", async () => {
  setAndroid("granted");
  await api.refreshAndroidPermission();
  assert.deepEqual(api.alertsView(), { kind: "granted", on: false });
  const result = await api.requestTurnAlerts();
  assert.equal(result, "on");
  assert.equal(api.turnAlertsWanted(), true);
  assert.deepEqual(api.alertsView(), { kind: "granted", on: true });
  assert.match(String((globalThis as { __NL_SAVED_TOKEN?: string }).__NL_SAVED_TOKEN), /^fcm_B+/);

  assert.equal(copy.alertsFailed, "Couldn’t turn on alerts. Try again.");
  assert.equal(hebrew.alertsFailed, "לא הצלחנו להפעיל התראות. נסו שוב.");
  assert.equal(copy.alertsBlockedNative, "Notifications are turned off for Nine Lock.");
  assert.equal(hebrew.alertsBlockedNative, "ההתראות כבויות עבור Nine Lock.");
  assert.equal(copy.alertsOpenSettings, "Open system settings");
  assert.equal(hebrew.alertsOpenSettings, "פתחו את הגדרות המערכת");
});

test("permission denied from the prompt returns denied and does not store On", async () => {
  setAndroid("prompt");
  (globalThis as { __NL_REQUEST_RESULT?: string }).__NL_REQUEST_RESULT = "denied";
  await api.refreshAndroidPermission();
  const result = await api.requestTurnAlerts();
  assert.equal(result, "denied");
  assert.equal(api.turnAlertsWanted(), false);
  await api.refreshAndroidPermission();
  assert.deepEqual(api.alertsView(), { kind: "denied", platform: "native" });
});

test("token registration failure keeps the switch Off", async () => {
  setAndroid("granted");
  (globalThis as { __NL_REGISTER_FAIL?: boolean }).__NL_REGISTER_FAIL = true;
  await api.refreshAndroidPermission();
  const result = await api.requestTurnAlerts();
  assert.equal(result, "failed");
  assert.equal(api.turnAlertsWanted(), false);
});

test("Settings and native Android sources are wired for #86", () => {
  const settings = readFileSync(path.join(repoRoot, "client/src/components/SettingsScreen.tsx"), "utf8");
  assert.match(settings, /alertsOpenSettings/);
  assert.match(settings, /openNativeNotificationSettings/);
  assert.match(settings, /alertsBlockedNative/);
  assert.match(settings, /refreshAndroidPermission/);

  const push = readFileSync(path.join(repoRoot, "client/src/pushAlerts.ts"), "utf8");
  assert.match(push, /getPlatform\(\) === "android"/);
  assert.match(push, /PushNotifications/);
  assert.match(push, /saveFcmToken/);
  assert.match(push, /getPlatform\(\) === "ios"/);
  assert.match(push, /native-unavailable/);

  const manifest = readFileSync(path.join(repoRoot, "android/app/src/main/AndroidManifest.xml"), "utf8");
  assert.match(manifest, /POST_NOTIFICATIONS/);
  assert.match(manifest, /TurnMessagingService/);

  const service = readFileSync(
    path.join(repoRoot, "android/app/src/main/java/com/yuvalpinchuk/ninelock/TurnMessagingService.java"),
    "utf8",
  );
  assert.match(service, /CHANNEL_ID = "turn"/);
  assert.match(service, /Your turn in Nine Lock/);
  assert.match(service, /תורך ב-Nine Lock/);
  assert.match(service, /"room_join"/);
  assert.match(service, /Someone joined Nine Lock/);
  assert.match(service, /מישהו הצטרף ב-Nine Lock/);
  assert.match(service, /isActivityVisible/);
  assert.match(service, /ninelock:\/\/room\//);

  const icon = readFileSync(path.join(repoRoot, "android/app/src/main/res/drawable/ic_stat_ninelock.xml"), "utf8");
  assert.match(icon, /#FFFFFF/);

  const gitignore = readFileSync(path.join(repoRoot, ".gitignore"), "utf8");
  assert.match(gitignore, /google-services\.json/);
  assert.match(gitignore, /service-account/);
});

// Silence unused locals in the mock harness.
void permissionState;
void registerShouldFail;
void lastSavedToken;
void platform;
