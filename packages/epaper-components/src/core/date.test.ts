// Time-zone edge-case tests for the shared date helpers. `parseYMD` returns a
// local-midnight `Date`; these tests pin the assumption so accidental UTC
// rewrites do not regress the date pickers.
import { describe, it, expect } from 'vitest';
import { daysInMonth, hm, makeDate, pad2, parseHM, parseYMD, ymd } from './date';

describe('pad2', () => {
  it('pads single digits to two characters', () => {
    expect(pad2(0)).toBe('00');
    expect(pad2(5)).toBe('05');
    expect(pad2(12)).toBe('12');
  });
});

describe('parseYMD', () => {
  it('returns null for empty / invalid input', () => {
    expect(parseYMD('')).toBeNull();
    expect(parseYMD(null)).toBeNull();
    expect(parseYMD(undefined)).toBeNull();
    expect(parseYMD('not-a-date')).toBeNull();
    expect(parseYMD('2026-2-03')).toBeNull();
    expect(parseYMD('2026-02-31')).toBeNull();
    expect(parseYMD('2026-13-01')).toBeNull();
  });

  it('parses a normal day', () => {
    const d = parseYMD('2026-04-26')!;
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(3);
    expect(d.getDate()).toBe(26);
  });

  it('preserves the calendar day across DST start (Europe/Berlin: 2026-03-29)', () => {
    // Local-midnight constructor: even on the DST-spring-forward day, the
    // resulting Date is just before the DST jump, so getDate() must be 29.
    const d = parseYMD('2026-03-29')!;
    expect(d.getDate()).toBe(29);
    expect(d.getMonth()).toBe(2);
    expect(d.getFullYear()).toBe(2026);
  });

  it('preserves the calendar day across DST end (Europe/Berlin: 2026-10-25)', () => {
    const d = parseYMD('2026-10-25')!;
    expect(d.getDate()).toBe(25);
    expect(d.getMonth()).toBe(9);
  });
});

describe('ymd round-trip', () => {
  it('parseYMD ∘ ymd is the identity for the DST-end day', () => {
    expect(ymd(parseYMD('2026-10-25')!)).toBe('2026-10-25');
  });

  it('parseYMD ∘ ymd is the identity for the DST-start day', () => {
    expect(ymd(parseYMD('2026-03-29')!)).toBe('2026-03-29');
  });

  it('round-trips a year boundary', () => {
    expect(ymd(parseYMD('2025-12-31')!)).toBe('2025-12-31');
    expect(ymd(parseYMD('2026-01-01')!)).toBe('2026-01-01');
  });
});

describe('parseHM', () => {
  it('returns minutes since midnight', () => {
    expect(parseHM('00:00')).toBe(0);
    expect(parseHM('9:05')).toBe(545);
    expect(parseHM('14:30')).toBe(870);
    expect(parseHM('23:59')).toBe(1439);
  });

  it('returns null for empty, malformed or out-of-range input', () => {
    expect(parseHM('')).toBeNull();
    expect(parseHM(null)).toBeNull();
    expect(parseHM(undefined)).toBeNull();
    expect(parseHM('9:5')).toBeNull();
    expect(parseHM('14.30')).toBeNull();
    expect(parseHM('24:00')).toBeNull();
    expect(parseHM('12:60')).toBeNull();
  });
});

describe('hm', () => {
  it('formats minutes back to HH:MM', () => {
    expect(hm(0)).toBe('00:00');
    expect(hm(545)).toBe('09:05');
    expect(hm(1439)).toBe('23:59');
  });

  it('clamps to the day and rounds fractional minutes', () => {
    expect(hm(-30)).toBe('00:00');
    expect(hm(24 * 60)).toBe('24:00');
    expect(hm(25 * 60)).toBe('24:00');
    expect(hm(90.6)).toBe('01:31');
  });

  it('round-trips through parseHM', () => {
    expect(parseHM(hm(613))).toBe(613);
  });
});

describe('years below 100 (v2.0.0)', () => {
  it('parses a two-digit year as itself, not as 19xx', () => {
    const parsed = parseYMD('0050-03-01');
    expect(parsed).not.toBeNull();
    expect(parsed!.getFullYear()).toBe(50);
    expect(parsed!.getMonth()).toBe(2);
  });

  it('round-trips such a date through ymd', () => {
    expect(ymd(parseYMD('0050-03-01')!)).toBe('0050-03-01');
  });

  it('still rejects a day that does not exist', () => {
    expect(parseYMD('2023-02-29')).toBeNull();
    expect(parseYMD('2024-02-29')).not.toBeNull();
  });
});

describe('makeDate / daysInMonth', () => {
  it('keeps two-digit years and rolls out-of-range parts over', () => {
    expect(ymd(makeDate(50, 2, 10))).toBe('0050-03-10');
    expect(ymd(makeDate(2026, 12, 1))).toBe('2027-01-01');
  });

  it('knows leap years', () => {
    expect(daysInMonth(2024, 1)).toBe(29);
    expect(daysInMonth(2026, 1)).toBe(28);
  });
});
