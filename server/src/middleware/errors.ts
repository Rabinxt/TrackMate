import type { ErrorRequestHandler, RequestHandler } from 'express';
import type { ApiErrorBody } from '@trackmate/shared';
import { ZodError } from 'zod';
import { AppError } from '../utils/appError.js';
import { DbUnavailableError } from '../config/db.js';

/** JSON 404 for unknown /api routes, so they never fall through to the SPA. */
export const apiNotFound: RequestHandler = (req, _res, next) => {
  next(new AppError('NOT_FOUND', 404, `No route for ${req.method} ${req.baseUrl}${req.path}`));
};

interface HttpLikeError {
  status?: number;
  statusCode?: number;
  type?: string;
}

function toAppError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  if (err instanceof ZodError) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of err.issues) {
      const key = issue.path.join('.') || '_';
      (fieldErrors[key] ??= []).push(issue.message);
    }
    return new AppError('VALIDATION_ERROR', 400, 'Some fields are invalid.', fieldErrors);
  }
  if (err instanceof DbUnavailableError) {
    return new AppError('SERVICE_UNAVAILABLE', 503, 'The database is temporarily unavailable.');
  }
  const http = (typeof err === 'object' && err !== null ? err : {}) as HttpLikeError;
  // Errors raised by express.json / body-parser.
  if (http.type === 'entity.too.large') {
    return new AppError('PAYLOAD_TOO_LARGE', 413, 'The request body is too large.');
  }
  if (http.type === 'entity.parse.failed') {
    return new AppError('VALIDATION_ERROR', 400, 'The request body is not valid JSON.');
  }
  // e.g. serve-static with fallthrough: false for a missing /assets file.
  if ((http.status ?? http.statusCode) === 404) {
    return new AppError('NOT_FOUND', 404, 'Not found.');
  }
  return new AppError('INTERNAL', 500, 'Something went wrong. Please try again.');
}

/** Maps every error to the API envelope. Stack traces are logged, never returned. */
export const errorHandler: ErrorRequestHandler = (err, req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  const appError = toAppError(err);
  if (appError.status >= 500) {
    req.log.error({ err }, 'request failed');
  } else {
    req.log.debug({ code: appError.code }, appError.message);
  }
  const body: ApiErrorBody = {
    error: {
      code: appError.code,
      message: appError.message,
      ...(appError.fieldErrors ? { fieldErrors: appError.fieldErrors } : {}),
      ...(appError.retryAt ? { retryAt: appError.retryAt.toISOString() } : {}),
      requestId: String(req.id),
    },
  };
  res.status(appError.status).json(body);
};
