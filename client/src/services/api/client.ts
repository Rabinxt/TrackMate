import { ApiErrorBodySchema, type ErrorCode } from '@trackmate/shared';
import type { z } from 'zod';

/** Typed error for any failed API call. `code` comes from the server envelope when available. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode | 'NETWORK_ERROR' | 'BAD_RESPONSE',
    message: string,
    public readonly fieldErrors?: Record<string, string[]>,
    public readonly requestId?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
}

/**
 * Calls the same-origin API (`/api/...`), unwraps the `{ data }` envelope and validates it with the
 * shared schema. Auth uses the HTTP-only session cookie; nothing is stored in localStorage.
 */
export async function apiRequest<T extends z.ZodType>(
  path: string,
  schema: T,
  { method = 'GET', body, signal }: RequestOptions = {},
): Promise<z.infer<T>> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        'X-Requested-With': 'trackmate',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new ApiError(0, 'NETWORK_ERROR', 'Could not reach the server. Check your connection.');
  }

  if (res.status === 204) return schema.parse(undefined);

  const json: unknown = await res.json().catch(() => undefined);

  if (!res.ok) {
    const parsed = ApiErrorBodySchema.safeParse(json);
    if (parsed.success) {
      const { code, message, fieldErrors, requestId } = parsed.data.error;
      throw new ApiError(res.status, code, message, fieldErrors, requestId);
    }
    throw new ApiError(res.status, 'BAD_RESPONSE', `The server returned an error (${res.status}).`);
  }

  const data = (json as { data?: unknown } | undefined)?.data;
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    throw new ApiError(res.status, 'BAD_RESPONSE', 'The server returned an unexpected response.');
  }
  return parsed.data;
}
