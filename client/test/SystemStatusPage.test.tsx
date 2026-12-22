import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { json, mockApi, renderAt } from './utils';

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
const signedOut = () =>
  json(401, { error: { code: 'UNAUTHENTICATED', message: 'Please log in.' } });

describe('SystemStatusPage (/status)', () => {
  it('shows live API, database and AI status', async () => {
    mockApi({
      'GET /api/auth/me': signedOut,
      'GET /api/health/ready': () => json(200, { data: ready }),
      'GET /api/health': () => json(200, { data: health }),
    });
    renderAt('/status');
    expect(
      await within(await screen.findByTestId('status-API')).findByText(/v0\.1\.0/),
    ).toBeInTheDocument();
    expect(
      await within(await screen.findByTestId('status-Database')).findByText(/Replica set · 3 ms/),
    ).toBeInTheDocument();
    expect(within(screen.getByTestId('status-AI provider')).getByText(/Fake/)).toBeInTheDocument();
  });

  it('shows the server message when the database is unavailable', async () => {
    mockApi({
      'GET /api/auth/me': signedOut,
      'GET /api/health/ready': () =>
        json(503, {
          error: {
            code: 'SERVICE_UNAVAILABLE',
            message: 'The database is temporarily unavailable.',
          },
        }),
      'GET /api/health': () => json(200, { data: health }),
    });
    renderAt('/status');
    expect(
      await within(await screen.findByTestId('status-Database')).findByText(
        'The database is temporarily unavailable.',
      ),
    ).toBeInTheDocument();
  });

  it('renders a 404 page for unknown routes', async () => {
    mockApi({ 'GET /api/auth/me': signedOut });
    renderAt('/does-not-exist');
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  });
});
