import { describe, expect, it } from 'vitest';
import {
  addDays,
  calendarDateIn,
  diffDays,
  isCalendarDate,
  isoWeekday,
  isValidTimeZone,
  todayIn,
} from '../src/index.js';

describe('isCalendarDate', () => {
  it.each(['2026-12-22', '2028-02-29', '2026-01-01', '2026-12-31'])('accepts %s', (d) => {
    expect(isCalendarDate(d)).toBe(true);
  });

  it.each([
    '2026-02-29', // not a leap year
    '2026-02-30',
    '2026-13-01',
    '2026-00-10',
    '2026-04-31',
    '2026-1-01',
    '2026-12-22T00:00:00Z',
    '',
    ' 2026-12-22',
    20261222,
    null,
  ])('rejects %s', (d) => {
    expect(isCalendarDate(d)).toBe(false);
  });
});

describe('addDays / diffDays', () => {
  it('crosses month, year and leap boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('is unaffected by DST transitions', () => {
    // US DST starts 2026-03-08, EU DST ends 2026-10-25
    expect(addDays('2026-03-07', 2)).toBe('2026-03-09');
    expect(addDays('2026-10-24', 2)).toBe('2026-10-26');
    expect(diffDays('2026-03-07', '2026-03-09')).toBe(2);
  });

  it('round-trips', () => {
    expect(diffDays('2026-12-22', addDays('2026-12-22', 180))).toBe(180);
    expect(diffDays('2027-01-01', '2026-12-22')).toBe(-10);
  });

  it('rejects invalid input', () => {
    expect(() => addDays('2026-02-30', 1)).toThrow(RangeError);
    expect(() => addDays('2026-02-01', 1.5)).toThrow(RangeError);
  });
});

describe('isoWeekday', () => {
  it('uses 1 = Monday … 7 = Sunday', () => {
    expect(isoWeekday('2026-12-21')).toBe(1); // Monday
    expect(isoWeekday('2026-12-27')).toBe(7); // Sunday
  });
});

describe('todayIn / calendarDateIn', () => {
  // 2026-12-22T11:30:00Z
  const instant = new Date(Date.UTC(2026, 11, 22, 11, 30));

  it('depends on the user timezone, not the server', () => {
    expect(todayIn('UTC', instant)).toBe('2026-12-22');
    expect(todayIn('Pacific/Kiritimati', instant)).toBe('2026-12-23'); // UTC+14
    expect(todayIn('Pacific/Pago_Pago', instant)).toBe('2026-12-22'); // UTC-11 → 00:30
    expect(todayIn('Asia/Kathmandu', instant)).toBe('2026-12-22'); // UTC+5:45
  });

  it('handles the minutes around local midnight', () => {
    // Sydney is UTC+11 in December: 12:59Z = 23:59 local, 13:00Z = 00:00 next day
    expect(calendarDateIn('Australia/Sydney', new Date(Date.UTC(2026, 11, 22, 12, 59)))).toBe(
      '2026-12-22',
    );
    expect(calendarDateIn('Australia/Sydney', new Date(Date.UTC(2026, 11, 22, 13, 0)))).toBe(
      '2026-12-23',
    );
  });

  it('handles DST changeover days', () => {
    // New York springs forward 2026-03-08 at 02:00 local (07:00Z)
    expect(calendarDateIn('America/New_York', new Date(Date.UTC(2026, 2, 8, 4, 59)))).toBe(
      '2026-03-07',
    );
    expect(calendarDateIn('America/New_York', new Date(Date.UTC(2026, 2, 8, 5, 0)))).toBe(
      '2026-03-08',
    );
  });

  it('rejects invalid instants', () => {
    expect(() => todayIn('UTC', new Date('nope'))).toThrow(RangeError);
  });
});

describe('isValidTimeZone', () => {
  it('validates IANA zones', () => {
    expect(isValidTimeZone('Australia/Sydney')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus')).toBe(false);
  });
});
