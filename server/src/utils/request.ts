/**
 * The only place request input (body, query, params) is read. Every route declares strict Zod
 * schemas for all three; anything undeclared defaults to a strict empty object, so stray keys
 * (e.g. `?email[$ne]=x`, `{"$set": ...}`) are rejected with 400 before any handler runs.
 * Handlers receive parsed, typed values only, never raw `req.*` (enforced by lint + a test).
 */
import type { Request, RequestHandler, Response } from 'express';
import { z } from 'zod';
import { ObjectIdStringSchema } from '@trackmate/shared';
import { AppError } from './appError.js';

type AnyZod = z.ZodType;

/** True if the schema is a Zod object that rejects unknown keys (`.strict()` / `z.strictObject`). */
export function isStrictObject(schema: AnyZod): boolean {
  const def = (schema as unknown as { _zod?: { def?: { type?: string; catchall?: AnyZod } } })._zod
    ?.def;
  if (def?.type !== 'object') return false;
  const catchall = def.catchall as unknown as { _zod?: { def?: { type?: string } } } | undefined;
  return catchall?._zod?.def?.type === 'never';
}

export const NoInput = z.object({}).strict();
/** Bodies of routes that take none: absent or `{}` only. */
const NoBody = z.union([z.undefined(), NoInput]);
export const IdParams = z.object({ id: ObjectIdStringSchema }).strict();

export interface InputSpec<B extends AnyZod, Q extends AnyZod, P extends AnyZod> {
  body?: B;
  query?: Q;
  params?: P;
}

export interface Parsed<B extends AnyZod, Q extends AnyZod, P extends AnyZod> {
  body: z.infer<B>;
  query: z.infer<Q>;
  params: z.infer<P>;
}

function assertStrict(name: string, schema: AnyZod): void {
  if (!isStrictObject(schema)) {
    throw new Error(`Route ${name} schema must be a strict Zod object (use .strict()).`);
  }
}

/** Express 5 exposes req.query through a getter; copy own enumerable keys into a plain object. */
const plain = (v: unknown) =>
  v && typeof v === 'object' ? { ...(v as Record<string, unknown>) } : v;

/**
 * Wraps a handler with strict input parsing. Throws at definition time if a schema isn't strict,
 * so building the app proves every route is strict. Malformed params are 404 (no existence leak);
 * bad body or query is 400.
 */
export function validated<
  B extends AnyZod = typeof NoBody,
  Q extends AnyZod = typeof NoInput,
  P extends AnyZod = typeof NoInput,
>(
  spec: InputSpec<B, Q, P>,
  handler: (input: Parsed<B, Q, P>, req: Request, res: Response) => Promise<void> | void,
): RequestHandler {
  const body = (spec.body ?? NoBody) as AnyZod;
  const query = (spec.query ?? NoInput) as AnyZod;
  const params = (spec.params ?? NoInput) as AnyZod;
  if (spec.body) assertStrict('body', spec.body);
  assertStrict('query', query);
  assertStrict('params', params);

  return async (req, res) => {
    const p = params.safeParse(plain(req.params));
    if (!p.success) throw new AppError('NOT_FOUND', 404, 'Not found.');
    const q = query.parse(plain(req.query)); // ZodError → 400 VALIDATION_ERROR
    // A missing body counts as `{}` for routes that declare one (e.g. POST /tasks/:id/complete).
    const b = body.parse(req.body ?? (spec.body ? {} : undefined));
    await handler({ body: b, query: q, params: p.data } as Parsed<B, Q, P>, req, res);
  };
}

/**
 * For middleware that runs before validation (the login rate limiter's bucket key):
 * returns a top-level body field only if it is a plain string, never an object or operator.
 */
export function bodyStringField(req: Request, field: string): string | undefined {
  const value = (req.body as Record<string, unknown> | undefined)?.[field];
  return typeof value === 'string' ? value : undefined;
}
