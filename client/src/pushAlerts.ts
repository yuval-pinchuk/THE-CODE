import { Capacitor } from "@capacitor/core";
import { safeLocalStorage } from "./safeStorage";
import type { AckError } from "./i18n/presentError";
import { getPushKey, removePushSubscription, savePushSubscription } from "./socket";

const FLAG_KEY = "ofiny_turn_alerts";

export type AlertsStatus =
  | "unsupported"
  | "ios-needs-home-screen"
  | "blocked"
  | "off"
  | "on";

/**
 * What Settings shows for turn notifications.
 * Native stays "native-unavailable" until native push ships (#86).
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

function isIos(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent);
}

function isStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as { standalone?: boolean }).standalone === true
  );
}

export function alertsSupported(): boolean {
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

export function alertsView(): AlertsView {
  if (Capacitor.isNativePlatform()) return { kind: "native-unavailable" };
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

/** Ask the browser, then subscribe. A dismissed prompt stays "not asked". */
export async function requestTurnAlerts(): Promise<TurnAlertRequest> {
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
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) await sub.unsubscribe();
  } catch {
    // Best effort: the server prunes dead subscriptions on its own.
  }
  await removePushSubscription();
}

/** Re-send the subscription after joining or reconnecting. Silent if alerts are off. */
export async function syncAlerts(): Promise<void> {
  if (!alertsSupported()) return;
  if (!turnAlertsWanted()) return;
  if (Notification.permission !== "granted") return;
  try {
    await ensureSubscription();
  } catch {
    // Retried on the next join or reconnect.
  }
}
