import { z } from 'zod';
import { ApiErrorBodySchema, type ErrorCode } from '@trackmate/shared';

/** Typed error for any failed API call. `code` comes from the server envelope when available. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode | 'NETWORK_ERROR' | 'BAD_RESPONSE',
    message: string,
    public readonly fieldErrors?: Record<string, string[]>,
    public readonly requestId?: string,
    /** When the request can succeed again (daily AI limits). */
    public readonly retryAt?: string,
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
  options: RequestOptions = {},
): Promise<z.infer<T>> {
  const { status, json } = await send(path, options);
  if (status === 204) return schema.parse(undefined);
  const data = (json as { data?: unknown } | undefined)?.data;
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    throw new ApiError(status, 'BAD_RESPONSE', 'The server returned an unexpected response.');
  }
  return parsed.data;
}

/** A paginated list (`{ data, page: { nextCursor } }`): items plus the cursor for "Load more". */
export async function apiPage<T extends z.ZodType>(
  path: string,
  item: T,
  options: RequestOptions = {},
): Promise<{ items: z.infer<T>[]; nextCursor: string | null }> {
  const { status, json } = await send(path, options);
  const parsed = z
    .object({ data: z.array(item), page: z.object({ nextCursor: z.string().nullable() }) })
    .safeParse(json);
  if (!parsed.success) {
    throw new ApiError(status, 'BAD_RESPONSE', 'The server returned an unexpected response.');
  }
  return { items: parsed.data.data, nextCursor: parsed.data.page.nextCursor };
}

async function send(
  path: string,
  { method = 'GET', body, signal }: RequestOptions,
): Promise<{ status: number; json: unknown }> {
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

  if (res.status === 204) return { status: 204, json: undefined };

  const json: unknown = await res.json().catch(() => undefined);

  if (!res.ok) {
    const parsed = ApiErrorBodySchema.safeParse(json);
    if (parsed.success) {
      const { code, message, fieldErrors, requestId, retryAt } = parsed.data.error;
      throw new ApiError(res.status, code, message, fieldErrors, requestId, retryAt);
    }
    throw new ApiError(res.status, 'BAD_RESPONSE', `The server returned an error (${res.status}).`);
  }

  return { status: res.status, json };
}
