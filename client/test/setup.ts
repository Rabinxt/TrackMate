import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

// Pages load their route code lazily, and test files run in parallel: on a busy machine the first
// render can take over the default 1 s for findBy/waitFor. Real failures still fail (after 8 s).
configure({ asyncUtilTimeout: 8000 });

// jsdom has no matchMedia. Report "prefers reduced motion" so Motion renders final states
// immediately (tests check results, not animation frames, and this exercises the reduced path).
// Other queries (e.g. dark mode) don't match.
Object.defineProperty(window, 'matchMedia', {
  configurable: true,
  value: (query: string) => ({
    matches: query.includes('prefers-reduced-motion'),
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  }),
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
