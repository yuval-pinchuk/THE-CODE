import { useSyncExternalStore } from "react";
import { soundEnabled, subscribeSound } from "./soundPref";

export function useSoundEnabled(): boolean {
  return useSyncExternalStore(subscribeSound, soundEnabled, () => true);
}
