import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { vi } from 'vitest';
import { createQueryClient } from '@/app/queryClient';
import { routes } from '@/app/router';
import { FeedbackProvider } from '@/components/ui/feedback';

export function json(status: number, body?: unknown) {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

type Handler = (url: string, init: RequestInit) => Response | Promise<Response>;

/** Routes fetch calls by "METHOD /path" prefix; unmatched calls fail the test loudly. */
export function mockApi(handlers: Record<string, Handler>) {
  const fetchMock = vi.fn(async (input: string, init: RequestInit = {}) => {
    const method = (init.method ?? 'GET').toUpperCase();
    const key = Object.keys(handlers)
      .filter((k) => {
        const [m, p] = k.split(' ');
        return m === method && input.startsWith(p!);
      })
      .sort((a, b) => b.length - a.length)[0];
    if (!key) throw new Error(`Unmocked request: ${method} ${input}`);
    return handlers[key]!(input, init);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

export const user = {
  id: 'u1',
  name: 'Ada',
  username: 'ada',
  email: 'ada@example.com',
  timezone: 'Australia/Sydney',
  createdAt: '2027-01-01T00:00:00.000Z',
};

export function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <FeedbackProvider>
        <RouterProvider router={router} />
      </FeedbackProvider>
    </QueryClientProvider>,
  );
  return router;
}
