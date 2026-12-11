import { describe, expect, it } from 'vitest';
import { InvalidRequestError } from './errors.js';
import { addDays, daysBetween, mondayOf, parseIsoDate, toIsoDate, weekdayOf } from './dates.js';

describe('dates', () => {
  it('adds days across a year boundary', () => {
    expect(addDays('2026-12-28', 7)).toBe('2027-01-04');
  });

  it('counts days between two dates', () => {
    expect(daysBetween('2026-11-23', '2027-01-24')).toBe(62);
  });

  it('names the weekday', () => {
    expect(weekdayOf('2027-01-24')).toBe('sun');
    expect(weekdayOf('2026-11-23')).toBe('mon');
  });

  it('finds the Monday of a week', () => {
    expect(mondayOf('2026-11-29')).toBe('2026-11-23');
    expect(mondayOf('2026-11-23')).toBe('2026-11-23');
  });

  it('adds whole days across European DST', () => {
    expect(addDays('2027-03-27', 2)).toBe('2027-03-29');
  });

  it('round-trips between epoch days and ISO dates', () => {
    expect(toIsoDate(parseIsoDate('2028-02-29'))).toBe('2028-02-29');
  });

  it('rejects a year past 9000 as a date field error', () => {
    expect(parseIsoDate('9000-12-31')).toBeGreaterThan(0);
    const e = (() => {
      try {
        parseIsoDate('9001-01-01');
      } catch (err) {
        return err;
      }
    })();
    expect(e).toBeInstanceOf(InvalidRequestError);
    expect((e as InvalidRequestError).field).toBe('date');
  });

  it('still counts past 9000 from a date within it', () => {
    expect(addDays('9000-12-31', 400)).toBe('9002-02-04');
    expect(weekdayOf('9002-02-04')).toBe(weekdayOf(addDays('9000-12-31', 1)));
  });

  it('rejects impossible and malformed dates', () => {
    expect(() => parseIsoDate('2027-02-30')).toThrow(InvalidRequestError);
    expect(() => parseIsoDate('27-1-1')).toThrow(InvalidRequestError);
  });
});

describe('parseIsoDate error message', () => {
  it('does not echo the raw input', () => {
    expect(() => parseIsoDate('x'.repeat(10_000))).toThrow(/^[^x]*$/);
  });
});
