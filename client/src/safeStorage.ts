/**
 * localStorage that never throws.
 *
 * Blocked WebViews throw SecurityError when `window.localStorage` itself is
 * read, before getItem/setItem run. setItem can also throw QuotaExceededError.
 * Either one during render or an effect unmounts #root.
 * Methods look storage up on each call so a failure is not cached at import.
 */
function readLocalStorage(): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

export const safeLocalStorage: Storage = {
  get length() {
    try {
      return readLocalStorage()?.length ?? 0;
    } catch {
      return 0;
    }
  },
  clear() {
    try {
      readLocalStorage()?.clear();
    } catch {
      /* blocked */
    }
  },
  getItem(key: string): string | null {
    try {
      return readLocalStorage()?.getItem(key) ?? null;
    } catch {
      return null;
    }
  },
  key(index: number): string | null {
    try {
      return readLocalStorage()?.key(index) ?? null;
    } catch {
      return null;
    }
  },
  removeItem(key: string): void {
    try {
      readLocalStorage()?.removeItem(key);
    } catch {
      /* blocked */
    }
  },
  setItem(key: string, value: string): void {
    try {
      readLocalStorage()?.setItem(key, value);
    } catch {
      /* quota or blocked */
    }
  },
};
