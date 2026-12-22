import { Types } from 'mongoose';
import { AppError } from './appError.js';

export const isObjectId = (v: unknown): v is string =>
  typeof v === 'string' && /^[a-f\d]{24}$/i.test(v);

/** Parses a route id. Malformed ids are treated as "not found" (no existence leaks, no cast errors). */
export function routeId(value: unknown, what = 'Resource'): Types.ObjectId {
  if (!isObjectId(value)) throw new AppError('NOT_FOUND', 404, `${what} not found.`);
  return new Types.ObjectId(value);
}

export const oid = (v: string) => new Types.ObjectId(v);
export const idStr = (v: Types.ObjectId | null | undefined) => (v ? v.toHexString() : null);
