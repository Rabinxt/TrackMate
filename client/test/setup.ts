import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

// Pages load their route code lazily, and test files run in parallel: on a busy machine the first
// render can take over the default 1 s for findBy/waitFor. Real failures still fail (after 8 s).
configure({ asyncUtilTimeout: 8000 });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
