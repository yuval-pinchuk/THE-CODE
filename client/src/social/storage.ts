import { safeLocalStorage } from "../safeStorage";

const TOKEN_KEY = "ninelock_device_token";
const USER_KEY = "ninelock_social_user_id";

export function readDeviceToken(): string | null {
  return safeLocalStorage.getItem(TOKEN_KEY);
}

export function writeDeviceToken(token: string): void {
  safeLocalStorage.setItem(TOKEN_KEY, token);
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
