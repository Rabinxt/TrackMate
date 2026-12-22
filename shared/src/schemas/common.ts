import { z } from 'zod';
import { isCalendarDate, isValidTimeZone } from '../dates/calendarDate.js';

export const CalendarDateSchema = z
  .string()
  .refine(isCalendarDate, { message: 'Expected a valid date in YYYY-MM-DD format' });

export const TimeZoneSchema = z
  .string()
  .min(1)
  .max(64)
  .refine(isValidTimeZone, { message: 'Unknown timezone' });

export const ObjectIdStringSchema = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');

export const ERROR_CODES = [
  'VALIDATION_ERROR',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'CSRF_REJECTED',
  'NOT_FOUND',
  'CONFLICT',
  'EMAIL_TAKEN',
  'USERNAME_TAKEN',
  'PROPOSAL_STALE',
  'INVITATION_UNAVAILABLE',
  'RESET_TOKEN_INVALID',
  'PROPOSAL_EXPIRED',
  'PAYLOAD_TOO_LARGE',
  'INVALID_STATE',
  'RATE_LIMITED',
  'AI_QUOTA_EXCEEDED',
  'AI_INVALID_OUTPUT',
  'AI_UNAVAILABLE',
  'SERVICE_UNAVAILABLE',
  'INTERNAL',
] as const;

export const ErrorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const ApiErrorBodySchema = z.object({
  error: z.object({
    code: ErrorCodeSchema,
    message: z.string(),
    fieldErrors: z.record(z.string(), z.array(z.string())).optional(),
    /** ISO instant when the request can succeed again (daily AI limits). */
    retryAt: z.string().optional(),
    requestId: z.string().optional(),
  }),
});
export type ApiErrorBody = z.infer<typeof ApiErrorBodySchema>;

/** Wraps a data schema in the success envelope `{ data }`. */
export function dataEnvelope<T extends z.ZodType>(schema: T) {
  return z.object({ data: schema });
}
