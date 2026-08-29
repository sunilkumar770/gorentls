import Cookies from 'js-cookie';

/**
 * safeStorage.ts
 * Lightweight wrapper for localStorage with graceful fallback to standard cookie storage.
 */
export const safeStorage = {
  getItem(key: string): string | null {
    if (typeof window === 'undefined') return null;
    try {
      return window.localStorage.getItem(key) ?? Cookies.get(key) ?? null;
    } catch {
      return Cookies.get(key) ?? null;
    }
  },

  setItem(key: string, value: string): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(key, value);
    } catch {
      Cookies.set(key, value, { expires: 7, path: '/', sameSite: 'strict' });
    }
  },

  removeItem(key: string): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.removeItem(key);
    } catch {}
    Cookies.remove(key, { path: '/' });
  },
};

