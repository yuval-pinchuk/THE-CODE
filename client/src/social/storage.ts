import { safeLocalStorage } from "../safeStorage";
import type { AchievementsMeResponse, MyStatsResponse } from "./api";

const TOKEN_KEY = "ninelock_device_token";
const USER_KEY = "ninelock_social_user_id";
const STATS_CACHE_KEY = "ninelock_stats_cache_v1";
const ACHIEVEMENTS_CACHE_KEY = "ninelock_achievements_cache_v1";

export function readDeviceToken(): string | null {
  return safeLocalStorage.getItem(TOKEN_KEY);
}

export function writeDeviceToken(token: string): void {
  safeLocalStorage.setItem(TOKEN_KEY, token);
}

/**
 * Persist a bootstrap-issued device token without clobbering a different token
 * already saved in this browser. Recovery/delete must clearDeviceToken() first.
 * Returns true when the local token matches `token` after the call.
 */
export function persistBootstrapDeviceToken(token: string): boolean {
  const existing = readDeviceToken();
  if (existing && existing !== token) {
    return false;
  }
  writeDeviceToken(token);
  return readDeviceToken() === token;
}

export function clearDeviceToken(): void {
  safeLocalStorage.removeItem(TOKEN_KEY);
  safeLocalStorage.removeItem(USER_KEY);
}

export function readSocialUserId(): string | null {
  return safeLocalStorage.getItem(USER_KEY);
}

export function writeSocialUserId(userId: string): void {
  safeLocalStorage.setItem(USER_KEY, userId);
}

export function readCachedMyStats(): MyStatsResponse | null {
  const raw = safeLocalStorage.getItem(STATS_CACHE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as MyStatsResponse;
  } catch {
    return null;
  }
}

export function writeCachedMyStats(stats: MyStatsResponse): void {
  safeLocalStorage.setItem(STATS_CACHE_KEY, JSON.stringify(stats));
}

export function clearCachedMyStats(): void {
  safeLocalStorage.removeItem(STATS_CACHE_KEY);
}

export function readCachedAchievements(): AchievementsMeResponse | null {
  const raw = safeLocalStorage.getItem(ACHIEVEMENTS_CACHE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AchievementsMeResponse;
  } catch {
    return null;
  }
}

export function writeCachedAchievements(data: AchievementsMeResponse): void {
  safeLocalStorage.setItem(ACHIEVEMENTS_CACHE_KEY, JSON.stringify(data));
}

export function clearCachedAchievements(): void {
  safeLocalStorage.removeItem(ACHIEVEMENTS_CACHE_KEY);
}
