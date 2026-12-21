import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/app/queryClient';
import { routes } from '@/app/router';

const health = {
  status: 'ok',
  version: '0.1.0',
  uptimeSeconds: 12,
  time: '2026-12-22T10:00:00.000Z',
};
const ready = {
  status: 'ready',
  db: { ok: true, replicaSet: true, latencyMs: 3 },
  ai: { provider: 'fake', configured: true },
};

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe('SystemStatusPage', () => {
  it('shows live API, database and AI status', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve(json(200, { data: url.endsWith('/ready') ? ready : health })),
      ),
    );
    renderAt('/');
    expect(
      await within(screen.getByTestId('status-API')).findByText(/v0\.1\.0/),
    ).toBeInTheDocument();
    expect(
      await within(screen.getByTestId('status-Database')).findByText(/Replica set · 3 ms/),
    ).toBeInTheDocument();
    expect(within(screen.getByTestId('status-AI provider')).getByText(/Fake/)).toBeInTheDocument();
  });

  it('shows the server message when the database is unavailable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve(
          url.endsWith('/ready')
            ? json(503, {
                error: {
                  code: 'SERVICE_UNAVAILABLE',
                  message: 'The database is temporarily unavailable.',
                },
              })
            : json(200, { data: health }),
        ),
      ),
    );
    renderAt('/');
    expect(
      await within(screen.getByTestId('status-Database')).findByText(
        'The database is temporarily unavailable.',
      ),
    ).toBeInTheDocument();
  });

  it('renders a 404 page for unknown routes', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(json(200, { data: health }))),
    );
    renderAt('/does-not-exist');
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  });
});
