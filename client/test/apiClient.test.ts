import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ApiError, apiRequest } from '@/services/api/client';

function stubFetch(status: number, body: unknown) {
  const fetchMock = vi.fn().mockResolvedValue(
    new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const Schema = z.object({ value: z.number() });

describe('apiRequest', () => {
  it('unwraps and validates the success envelope', async () => {
    stubFetch(200, { data: { value: 42 } });
    await expect(apiRequest('/thing', Schema)).resolves.toEqual({ value: 42 });
  });

  it('sends same-origin JSON requests with the CSRF header', async () => {
    const fetchMock = stubFetch(200, { data: { value: 1 } });
    await apiRequest('/thing', Schema, { method: 'POST', body: { a: 1 } });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/thing');
    expect(init.credentials).toBe('same-origin');
    expect(init.headers).toMatchObject({
      'X-Requested-With': 'trackmate',
      'Content-Type': 'application/json',
    });
    expect(init.body).toBe('{"a":1}');
  });

  it('maps the error envelope to ApiError', async () => {
    stubFetch(404, { error: { code: 'NOT_FOUND', message: 'Nope', requestId: 'r1' } });
    const err = await apiRequest('/thing', Schema).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 404, code: 'NOT_FOUND', message: 'Nope', requestId: 'r1' });
  });

  it('handles non-envelope errors (e.g. a proxy page)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>', { status: 502 })));
    await expect(apiRequest('/thing', Schema)).rejects.toMatchObject({
      code: 'BAD_RESPONSE',
      status: 502,
    });
  });

  it('rejects responses that fail the schema', async () => {
    stubFetch(200, { data: { value: 'not a number' } });
    await expect(apiRequest('/thing', Schema)).rejects.toMatchObject({ code: 'BAD_RESPONSE' });
  });

  it('reports network failures', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(apiRequest('/thing', Schema)).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      status: 0,
    });
  });
});
