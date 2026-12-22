import { ApiError } from '@/services/api/client';

/** First message per field from an API validation error. */
export function fieldErrors(err: unknown): Record<string, string> {
  if (!(err instanceof ApiError) || !err.fieldErrors) return {};
  return Object.fromEntries(
    Object.entries(err.fieldErrors).map(([k, v]) => [k, v[0] ?? 'Invalid']),
  );
}

export function errorMessage(err: unknown): string | null {
  if (!err) return null;
  return err instanceof ApiError ? err.message : 'Something went wrong. Please try again.';
}
