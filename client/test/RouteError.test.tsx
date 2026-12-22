import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { isChunkLoadError } from '@/components/layout/RouteError';
import { json, mockApi, renderAt, user } from './utils';

// A page that crashes while rendering, and a page whose code chunk can't be fetched.
vi.mock('@/pages/OverviewPage', () => ({
  OverviewPage: () => {
    throw new Error('boom at render');
  },
}));
vi.mock('@/pages/TrackersListPage', () => {
  throw new TypeError(
    'Failed to fetch dynamically imported module: /assets/TrackersListPage-abc.js',
  );
});

const signedIn = { 'GET /api/auth/me': () => json(200, { data: user }) };

describe('route errors (Phase 10)', () => {
  it('a page that crashes shows a calm message inside the app layout, never the stack', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined); // React logs the error
    mockApi(signedIn);
    renderAt('/app');
    const alert = await screen.findByRole('alert');
    expect(
      within(alert).getByRole('heading', { name: 'Something went wrong on this page' }),
    ).toBeInTheDocument();
    expect(within(alert).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('boom at render');
    expect(document.body.textContent).not.toMatch(/at .*\.tsx/);
    // The sidebar is still there, so the user can go elsewhere.
    expect(screen.getAllByRole('link', { name: 'Trackers' }).length).toBeGreaterThan(0);
  });

  it('a chunk that fails to load (after a new release) offers a reload', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mockApi(signedIn);
    renderAt('/app/trackers');
    const alert = await screen.findByRole('alert');
    expect(
      within(alert).getByRole('heading', { name: 'A new version of TrackMate is available' }),
    ).toBeInTheDocument();
    expect(within(alert).getByRole('button', { name: 'Reload' })).toBeInTheDocument();
    expect(within(alert).getByText(/Nothing you saved is lost/)).toBeInTheDocument();
  });

  it('recognises chunk failures as Chrome, Firefox and Safari report them, and nothing else', () => {
    for (const m of [
      'Failed to fetch dynamically imported module: https://app.example/assets/Page-1.js',
      'error loading dynamically imported module: https://app.example/assets/Page-1.js',
      'Importing a module script failed.',
    ])
      expect(isChunkLoadError(new TypeError(m)), m).toBe(true);
    expect(
      isChunkLoadError(
        new Error('wrapper', { cause: new TypeError('Importing a module script failed.') }),
      ),
    ).toBe(true);
    expect(isChunkLoadError(new Error('Cannot read properties of undefined'))).toBe(false);
    expect(isChunkLoadError('Failed to fetch dynamically imported module')).toBe(false);
  });
});
