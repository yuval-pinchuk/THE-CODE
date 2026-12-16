import { safeLocalStorage } from "./safeStorage";

const DEVICE_KEY = "ofiny_device_id";
const DEVICE_ID = /^[A-Za-z0-9_-]{8,80}$/;

/** Stable per install. Storage failures return undefined and never throw. */
export function getDeviceId(): string | undefined {
  const existing = safeLocalStorage.getItem(DEVICE_KEY);
  if (existing && DEVICE_ID.test(existing)) return existing;
  const created = globalThis.crypto?.randomUUID?.();
  if (!created || !DEVICE_ID.test(created)) return undefined;
  safeLocalStorage.setItem(DEVICE_KEY, created);
  return safeLocalStorage.getItem(DEVICE_KEY) === created ? created : undefined;
}
