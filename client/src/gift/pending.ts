import { safeLocalStorage } from "../safeStorage";

export const GIFT_PENDING_KEY = "ofiny_gift_pending_v1";

/** Save a pending gift code before POST; cleared on a final response. */
export function savePendingGiftCode(code: string): void {
  const normalized = code.trim();
  if (!normalized) {
    clearPendingGiftCode();
    return;
  }
  safeLocalStorage.setItem(GIFT_PENDING_KEY, normalized);
}

export function readPendingGiftCode(): string | null {
  const raw = safeLocalStorage.getItem(GIFT_PENDING_KEY);
  if (raw == null || !raw.trim()) return null;
  return raw.trim();
}

export function clearPendingGiftCode(): void {
  safeLocalStorage.removeItem(GIFT_PENDING_KEY);
}
