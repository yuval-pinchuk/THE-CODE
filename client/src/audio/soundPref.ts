import { safeLocalStorage } from "../safeStorage";

/** "0" is off. Missing or anything else is on, including when storage is blocked. */
export const SOUND_KEY = "nl_sound_enabled";

/** Session value used only when storage did not accept the write. */
let soundMemory: boolean | null = null;
const listeners = new Set<(on: boolean) => void>();

export function soundEnabled(): boolean {
  if (soundMemory !== null) return soundMemory;
  return safeLocalStorage.getItem(SOUND_KEY) !== "0";
}

export function setSoundEnabled(on: boolean): void {
  safeLocalStorage.setItem(SOUND_KEY, on ? "1" : "0");
  const storedOn = safeLocalStorage.getItem(SOUND_KEY) !== "0";
  soundMemory = storedOn === on ? null : on;
  for (const listener of [...listeners]) listener(on);
}

/** The settings switch and every quick toggle stay in sync through this. */
export function subscribeSound(listener: (on: boolean) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
