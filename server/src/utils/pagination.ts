import { AppError } from './appError.js';

/** Opaque offset cursors. Adequate at this scale (lists are per user / per tracker). */
export function decodeCursor(cursor: string | undefined): number {
  if (!cursor) return 0;
  try {
    const { o } = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as { o: unknown };
    if (typeof o === 'number' && Number.isInteger(o) && o >= 0) return o;
  } catch {
    /* fall through */
  }
  throw new AppError('VALIDATION_ERROR', 400, 'Invalid cursor.');
}

export function encodeCursor(offset: number): string {
  return Buffer.from(JSON.stringify({ o: offset })).toString('base64url');
}

export function page<T>(items: T[], offset: number, limit: number) {
  const hasMore = items.length > limit;
  return {
    data: hasMore ? items.slice(0, limit) : items,
    page: { nextCursor: hasMore ? encodeCursor(offset + limit) : null, limit },
  };
}
