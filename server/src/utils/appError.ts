import type { ErrorCode } from '@trackmate/shared';

/** The only error type services should throw for expected failures. */
export class AppError extends Error {
  constructor(
    public readonly code: ErrorCode,
    public readonly status: number,
    message: string,
    public readonly fieldErrors?: Record<string, string[]>,
    /** When the request can succeed again (e.g. a rolling daily limit), as an instant. */
    public readonly retryAt?: Date,
  ) {
    super(message);
    this.name = 'AppError';
  }
}
