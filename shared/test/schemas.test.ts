import { describe, expect, it } from 'vitest';
import { ApiErrorBodySchema, CalendarDateSchema, TimeZoneSchema } from '../src/index.js';

describe('shared schemas', () => {
  it('CalendarDateSchema validates real dates only', () => {
    expect(CalendarDateSchema.safeParse('2026-12-22').success).toBe(true);
    expect(CalendarDateSchema.safeParse('2026-02-30').success).toBe(false);
  });

  it('TimeZoneSchema validates IANA zones', () => {
    expect(TimeZoneSchema.safeParse('Asia/Kathmandu').success).toBe(true);
    expect(TimeZoneSchema.safeParse('Nowhere/City').success).toBe(false);
  });

  it('ApiErrorBodySchema accepts the documented error envelope', () => {
    const body = { error: { code: 'NOT_FOUND', message: 'Not found', requestId: 'abc' } };
    expect(ApiErrorBodySchema.parse(body)).toEqual(body);
    expect(ApiErrorBodySchema.safeParse({ error: { code: 'NOPE', message: 'x' } }).success).toBe(
      false,
    );
  });
});
