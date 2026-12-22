/**
 * Light / dark / system theme. Applied before React renders (no flash), remembered in this browser,
 * and synced with the account preference once signed in (the server value wins on load).
 */
import { useSyncExternalStore } from 'react';
import type { Theme } from '@trackmate/shared';

const KEY = 'tm-theme';
const listeners = new Set<() => void>();
// Optional: very old browsers (and test DOMs) have no matchMedia; they get the light theme.
const media = (): MediaQueryList | undefined => window.matchMedia?.('(prefers-color-scheme: dark)');

function read(): Theme {
  try {
    const v = window.localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' || v === 'system' ? v : 'system';
  } catch {
    return 'system'; // storage blocked: follow the system
  }
}

let current: Theme = 'system';

function apply(): void {
  const dark = current === 'dark' || (current === 'system' && !!media()?.matches);
  document.documentElement.classList.toggle('dark', dark);
}

export function initTheme(): void {
  current = read();
  apply();
  media()?.addEventListener('change', () => current === 'system' && apply());
}

export function setTheme(theme: Theme): void {
  if (theme === current) return;
  current = theme;
  try {
    window.localStorage.setItem(KEY, theme);
  } catch {
    /* storage blocked: the theme still applies for this visit */
  }
  apply();
  listeners.forEach((l) => l());
}

export function useTheme(): Theme {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}
