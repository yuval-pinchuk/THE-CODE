import { safeLocalStorage } from "../safeStorage";

export const DAILY_INTRO_SEEN_KEY = "ofiny_daily_intro_seen_v1";

export function dailyIntroSeen(): boolean {
  return safeLocalStorage.getItem(DAILY_INTRO_SEEN_KEY) === "1";
}

export function markDailyIntroSeen(): void {
  safeLocalStorage.setItem(DAILY_INTRO_SEEN_KEY, "1");
}
