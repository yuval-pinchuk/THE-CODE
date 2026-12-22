import { safeLocalStorage } from "../safeStorage";

/** Saved with safeLocalStorage. The pre-bundle splash reads the same key. */
export const LOCALE_KEY = "ninelock_locale";

export type Locale = "en" | "he";

/**
 * he and he-* are Hebrew. en and every other tag, including the legacy "iw"
 * code, are English. Only navigator.language is consulted, not languages[].
 */
export function localeFromNavigator(language: string | null | undefined): Locale {
  const primary = (language ?? "").trim().toLowerCase().split("-")[0];
  return primary === "he" ? "he" : "en";
}

export function readSavedLocale(): Locale | null {
  const saved = safeLocalStorage.getItem(LOCALE_KEY);
  return saved === "he" || saved === "en" ? saved : null;
}

export function writeSavedLocale(locale: Locale): void {
  safeLocalStorage.setItem(LOCALE_KEY, locale);
  // Best-effort sync for Android turn notification copy (no-op on web / iOS).
  try {
    const bridge = (typeof window !== "undefined"
      ? (window as unknown as { NineLockNative?: { setAppLocale?: (value: string) => void } }).NineLockNative
      : undefined);
    bridge?.setAppLocale?.(locale);
  } catch {
    // Native bridge may not be ready yet.
  }
}

/** Saved choice wins. Otherwise the device language. Missing navigator → English. */
export function initialLocale(): Locale {
  return readSavedLocale() ?? localeFromNavigator(typeof navigator === "undefined" ? undefined : navigator.language);
}

export function applyDocumentLocale(locale: Locale): void {
  if (typeof document === "undefined") return;
  document.documentElement.lang = locale === "he" ? "he" : "en";
  document.documentElement.dir = locale === "he" ? "rtl" : "ltr";
  try {
    const bridge = (window as unknown as { NineLockNative?: { setAppLocale?: (value: string) => void } }).NineLockNative;
    bridge?.setAppLocale?.(locale);
  } catch {
    // Native bridge may not be ready yet.
  }
}
