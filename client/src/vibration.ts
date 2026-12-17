import { safeLocalStorage } from "./safeStorage";

/** "0" is off. Missing or anything else is on, including when storage is blocked. */
export const VIBRATION_KEY = "ninelock_vibration";

/** Session value used only when storage did not accept the write. */
let vibrationMemory: boolean | null = null;

export function vibrationEnabled(): boolean {
  if (vibrationMemory !== null) return vibrationMemory;
  return safeLocalStorage.getItem(VIBRATION_KEY) !== "0";
}

export function setVibrationEnabled(on: boolean): void {
  safeLocalStorage.setItem(VIBRATION_KEY, on ? "1" : "0");
  const storedOn = safeLocalStorage.getItem(VIBRATION_KEY) !== "0";
  vibrationMemory = storedOn === on ? null : on;
}

export function pulseVibration(pattern: number | number[]): void {
  if (!vibrationEnabled()) return;
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    navigator.vibrate(pattern);
  }
}
