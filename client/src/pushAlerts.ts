import { Capacitor } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
import { safeLocalStorage } from "./safeStorage";
import type { AckError } from "./i18n/presentError";
import { readSavedLocale, type Locale } from "./i18n/locale";
import {
  getPushKey,
  removePushSubscription,
  saveFcmToken,
  savePushSubscription,
} from "./socket";

const FLAG_KEY = "ofiny_turn_alerts";
const TURN_CHANNEL_ID = "turn";

export type AlertsStatus =
  | "unsupported"
  | "ios-needs-home-screen"
  | "blocked"
  | "off"
  | "on";

/**
 * What Settings shows for turn notifications.
 * iOS stays "native-unavailable" until APNs ships; Android uses native FCM (#86).
 * "denied" keeps the stored preference so granting again restores it.
 */
export type AlertsView =
  | { kind: "native-unavailable" }
  | { kind: "ios-install" }
  | { kind: "unsupported" }
  | { kind: "denied"; platform: "web" | "native" }
  | { kind: "not-asked" }
  | { kind: "granted"; on: boolean };

/** Session value used only when storage did not accept the write. Default off. */
let preferenceMemory: boolean | null = null;

/** Cached Android permission so alertsView stays sync for Settings. */
let androidPermission: "prompt" | "granted" | "denied" | null = null;

type NineLockNativeBridge = {
  setAppLocale?: (locale: string) => void;
  openNotificationSettings?: () => void;
};

function nativeBridge(): NineLockNativeBridge | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as unknown as { NineLockNative?: NineLockNativeBridge }).NineLockNative;
}

function isIos(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent);
}

function isStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as { standalone?: boolean }).standalone === true
  );
}

export function isAndroidNative(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
}

export function alertsSupported(): boolean {
  if (isAndroidNative()) return true;
  return !Capacitor.isNativePlatform() && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

export function turnAlertsWanted(): boolean {
  if (preferenceMemory !== null) return preferenceMemory;
  return safeLocalStorage.getItem(FLAG_KEY) === "1";
}

function rememberTurnAlerts(on: boolean): void {
  if (on) safeLocalStorage.setItem(FLAG_KEY, "1");
  else safeLocalStorage.removeItem(FLAG_KEY);
  preferenceMemory = (safeLocalStorage.getItem(FLAG_KEY) === "1") === on ? null : on;
}

/** Sync the in-app language into Android SharedPreferences for tray copy. */
export function syncNativeLocale(locale: Locale = readSavedLocale() ?? "en"): void {
  if (!isAndroidNative()) return;
  try {
    nativeBridge()?.setAppLocale?.(locale);
  } catch {
    // Bridge may not be bound yet; retried on the next locale write / enable.
  }
}

/** Open Android app notification settings (Denied → Open system settings). */
export function openNativeNotificationSettings(): void {
  if (!isAndroidNative()) return;
  try {
    nativeBridge()?.openNotificationSettings?.();
  } catch {
    // Best effort.
  }
}

async function readAndroidPermission(): Promise<"prompt" | "granted" | "denied"> {
  try {
    const status = await PushNotifications.checkPermissions();
    const receive = status.receive;
    if (receive === "granted") return "granted";
    if (receive === "denied") return "denied";
    return "prompt";
  } catch {
    return "prompt";
  }
}

/** Refresh cached Android permission (call on resume / before Settings paint). */
export async function refreshAndroidPermission(): Promise<void> {
  if (!isAndroidNative()) return;
  androidPermission = await readAndroidPermission();
}

export function alertsView(): AlertsView {
  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === "ios") {
    return { kind: "native-unavailable" };
  }
  if (isAndroidNative()) {
    const permission = androidPermission ?? "prompt";
    if (permission === "denied") return { kind: "denied", platform: "native" };
    if (permission !== "granted") return { kind: "not-asked" };
    return { kind: "granted", on: turnAlertsWanted() };
  }
  if (!alertsSupported()) {
    // iOS Safari only exposes web push after Add to Home Screen.
    return isIos() && !isStandalone() ? { kind: "ios-install" } : { kind: "unsupported" };
  }
  if (Notification.permission === "denied") return { kind: "denied", platform: "web" };
  if (Notification.permission !== "granted") return { kind: "not-asked" };
  return { kind: "granted", on: turnAlertsWanted() };
}

export function alertsStatus(): AlertsStatus {
  const view = alertsView();
  switch (view.kind) {
    case "native-unavailable":
    case "unsupported":
      return "unsupported";
    case "ios-install":
      return "ios-needs-home-screen";
    case "denied":
      return "blocked";
    case "not-asked":
      return "off";
    case "granted":
      return view.on ? "on" : "off";
  }
}

export type TurnAlertRequest = "on" | "denied" | "dismissed" | "failed";

async function ensureTurnChannel(locale: Locale): Promise<void> {
  const name = locale === "he" ? "התראות תור" : "Turn alerts";
  try {
    await PushNotifications.createChannel({
      id: TURN_CHANNEL_ID,
      name,
      description: locale === "he" ? "התראה כשמגיע תורך" : "Alert when it is your turn",
      importance: 5, // IMPORTANCE_HIGH
      visibility: 1,
      sound: "default",
      vibration: true,
    });
  } catch {
    // Channel may already exist; native service also ensures it.
  }
}

async function waitForFcmToken(timeoutMs = 12_000): Promise<string> {
  let settled = false;
  let resolveToken!: (value: string) => void;
  let rejectToken!: (reason: Error) => void;
  const tokenPromise = new Promise<string>((resolve, reject) => {
    resolveToken = resolve;
    rejectToken = reject;
  });

  const timer = window.setTimeout(() => {
    if (settled) return;
    settled = true;
    rejectToken(new Error("FCM token timeout"));
  }, timeoutMs);

  const regHandle = await PushNotifications.addListener("registration", (token) => {
    if (settled) return;
    settled = true;
    if (token?.value) resolveToken(token.value);
    else rejectToken(new Error("Empty FCM token"));
  });
  const errHandle = await PushNotifications.addListener("registrationError", (err) => {
    if (settled) return;
    settled = true;
    rejectToken(new Error(err?.error || "FCM registration error"));
  });

  try {
    await PushNotifications.register();
    return await tokenPromise;
  } catch (err) {
    if (!settled) {
      settled = true;
      rejectToken(err instanceof Error ? err : new Error("FCM register failed"));
    }
    return await tokenPromise;
  } finally {
    window.clearTimeout(timer);
    await regHandle.remove().catch(() => {});
    await errHandle.remove().catch(() => {});
  }
}

async function ensureAndroidToken(): Promise<AckError | null> {
  const locale = readSavedLocale() ?? "en";
  syncNativeLocale(locale);
  await ensureTurnChannel(locale);
  let token: string;
  try {
    token = await waitForFcmToken();
  } catch {
    return { error: "Couldn’t turn on alerts. Try again.", errorCode: "ALERTS_FAILED" };
  }
  const saved = await saveFcmToken(token);
  return saved.ok ? null : saved;
}

/** Ask for permission (Android 13+), then register the FCM token. */
async function requestAndroidTurnAlerts(): Promise<TurnAlertRequest> {
  try {
    const before = await readAndroidPermission();
    androidPermission = before;
    let permission = before;
    if (permission === "prompt") {
      const requested = await PushNotifications.requestPermissions();
      permission = requested.receive === "granted" ? "granted" : requested.receive === "denied" ? "denied" : "prompt";
      androidPermission = permission;
    }
    if (permission === "denied") return "denied";
    if (permission !== "granted") return "dismissed";
    const error = await ensureAndroidToken();
    if (error) return "failed";
    rememberTurnAlerts(true);
    return "on";
  } catch {
    return "failed";
  }
}

async function resumeAndroidTurnAlerts(): Promise<"on" | "failed"> {
  try {
    const permission = await readAndroidPermission();
    androidPermission = permission;
    if (permission !== "granted") return "failed";
    const error = await ensureAndroidToken();
    if (error) return "failed";
    rememberTurnAlerts(true);
    return "on";
  } catch {
    return "failed";
  }
}

/** Ask the browser, then subscribe. A dismissed prompt stays "not asked". */
export async function requestTurnAlerts(): Promise<TurnAlertRequest> {
  if (isAndroidNative()) return requestAndroidTurnAlerts();
  if (!alertsSupported()) return "failed";
  try {
    const permission = await Notification.requestPermission();
    if (permission === "denied") return "denied";
    if (permission !== "granted") return "dismissed";
    const error = await ensureSubscription();
    if (error) return "failed";
    rememberTurnAlerts(true);
    return "on";
  } catch {
    return "failed";
  }
}

/** Permission is already granted. No system prompt. */
export async function resumeTurnAlerts(): Promise<"on" | "failed"> {
  if (isAndroidNative()) return resumeAndroidTurnAlerts();
  if (!alertsSupported() || Notification.permission !== "granted") return "failed";
  try {
    const error = await ensureSubscription();
    if (error) return "failed";
    rememberTurnAlerts(true);
    return "on";
  } catch {
    return "failed";
  }
}

async function readyRegistration(): Promise<ServiceWorkerRegistration> {
  await navigator.serviceWorker.register("/sw.js");
  return navigator.serviceWorker.ready;
}

function urlBase64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const normalized = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(normalized);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function sameAppServerKey(sub: PushSubscription, key: Uint8Array): boolean {
  const current = sub.options?.applicationServerKey;
  if (!current) return false;
  const bytes = new Uint8Array(current);
  if (bytes.length !== key.length) return false;
  return bytes.every((b, i) => b === key[i]);
}

/** Make sure this browser has a subscription the server knows about. */
async function ensureSubscription(): Promise<AckError | null> {
  const keyRes = await getPushKey();
  if (!keyRes.ok) return keyRes;

  const appKey = urlBase64ToUint8Array(keyRes.publicKey);
  const reg = await readyRegistration();
  let sub = await reg.pushManager.getSubscription();
  // The server's VAPID key changed (e.g. restart without env keys): resubscribe.
  if (sub && !sameAppServerKey(sub, appKey)) {
    await sub.unsubscribe();
    sub = null;
  }
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: appKey,
    });
  }

  const saved = await savePushSubscription(sub.toJSON());
  return saved.ok ? null : saved;
}

/** Turn on alerts. Must be called from a user tap (asks for permission). */
export async function enableAlerts(): Promise<AckError | null> {
  const result = await requestTurnAlerts();
  if (result === "on") return null;
  if (result === "denied" || result === "dismissed") {
    return { error: "Allow notifications for this site to get turn alerts.", errorCode: "ALERTS_DENIED" };
  }
  if (!alertsSupported()) {
    return { error: "Turn alerts aren’t supported in this browser.", errorCode: "ALERTS_UNSUPPORTED" };
  }
  return { error: "Couldn’t turn on alerts. Try again.", errorCode: "ALERTS_FAILED" };
}

export async function disableAlerts(): Promise<void> {
  rememberTurnAlerts(false);
  if (isAndroidNative()) {
    try {
      await PushNotifications.unregister();
    } catch {
      // Best effort.
    }
    await removePushSubscription();
    return;
  }
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) await sub.unsubscribe();
  } catch {
    // Best effort: the server prunes dead subscriptions on its own.
  }
  await removePushSubscription();
}

/** Re-send the subscription/token after joining or reconnecting. Silent if alerts are off. */
export async function syncAlerts(): Promise<void> {
  if (!turnAlertsWanted()) return;
  if (isAndroidNative()) {
    try {
      const permission = await readAndroidPermission();
      androidPermission = permission;
      if (permission !== "granted") return;
      await ensureAndroidToken();
    } catch {
      // Retried on the next join or reconnect.
    }
    return;
  }
  if (!alertsSupported()) return;
  if (Notification.permission !== "granted") return;
  try {
    await ensureSubscription();
  } catch {
    // Retried on the next join or reconnect.
  }
}
