import { describe, expect, it } from 'vitest';
import { fixturePlans } from '../test/plans';
import {
  addDays,
  countdown,
  defaultDate,
  findSession,
  isValidIsoDate,
  localToday,
  nextMonday,
  nextRunAfter,
  planRange,
  raceSession,
  sessionsOn,
  weekOn,
} from './dates';

const { benchmark, marathon315, baseOpenEnded } = fixturePlans;

describe('isValidIsoDate', () => {
  it('accepts a real calendar date', () => {
    expect(isValidIsoDate('2027-02-28')).toBe(true);
  });
  it('rejects impossible and malformed dates', () => {
    expect(isValidIsoDate('2027-02-30')).toBe(false);
    expect(isValidIsoDate('abc')).toBe(false);
    expect(isValidIsoDate('2027-2-1')).toBe(false);
  });
});

describe('addDays', () => {
  it('crosses month and year boundaries both ways', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
  });
});

describe('nextMonday', () => {
  it('is the coming Monday from a midweek day', () => {
    expect(nextMonday('2026-12-10')).toBe('2026-12-14');
  });
  it('is a full week ahead when today is a Monday', () => {
    expect(nextMonday('2026-12-14')).toBe('2026-12-21');
  });
  it('is tomorrow from a Sunday', () => {
    expect(nextMonday('2026-12-13')).toBe('2026-12-14');
  });
});

describe('localToday', () => {
  it('uses the local calendar date', () => {
    expect(localToday(new Date(2026, 11, 11, 23, 59))).toBe('2026-12-11');
    expect(localToday(new Date(2026, 0, 2, 0, 1))).toBe('2026-01-02');
  });
});

describe('planRange and defaultDate', () => {
  it('spans the first week start to the last week end', () => {
    expect(planRange(benchmark).start).toBe('2026-11-23');
    expect(planRange(benchmark).end).toBe(addDays(benchmark.weeks.at(-1)?.startDate ?? '', 6));
  });
  it('picks today inside the range', () => {
    expect(defaultDate(benchmark, '2026-12-11')).toBe('2026-12-11');
  });
  it('picks the plan start before the plan begins', () => {
    expect(defaultDate(marathon315, '2026-12-11')).toBe('2026-12-14');
  });
  it('picks the plan start after the plan ends', () => {
    expect(defaultDate(benchmark, '2030-01-01')).toBe('2026-11-23');
  });
});

describe('session lookups', () => {
  it('lists a run then a strength session on a double day', () => {
    expect(sessionsOn(benchmark, '2026-11-26').map((s) => s.kind)).toEqual(['run', 'strength']);
  });
  it('is empty on a rest day', () => {
    expect(sessionsOn(benchmark, '2026-11-27')).toEqual([]);
  });
  it('finds the week containing a date', () => {
    expect(weekOn(benchmark, '2026-11-26')?.startDate).toBe('2026-11-23');
    expect(weekOn(benchmark, '2020-01-01')).toBeUndefined();
  });
  it('finds the next run strictly after a date', () => {
    expect(nextRunAfter(benchmark, '2026-11-26')?.date).toBe('2026-11-28');
  });
  it('returns the race as the next run', () => {
    expect(nextRunAfter(benchmark, '2027-01-23')?.kind).toBe('race');
  });
  it('skips strength-only days', () => {
    expect(sessionsOn(benchmark, '2026-11-25').map((s) => s.kind)).toEqual(['strength']);
    expect(nextRunAfter(benchmark, '2026-11-24')?.date).toBe('2026-11-26');
  });
  it('has no next run after the race', () => {
    expect(nextRunAfter(benchmark, '2027-01-24')).toBeUndefined();
  });
  it('finds the race, or none for an open-ended plan', () => {
    expect(raceSession(benchmark)?.date).toBe('2027-01-24');
    expect(raceSession(baseOpenEnded)).toBeUndefined();
  });
  it('finds a session by id', () => {
    const [s] = sessionsOn(benchmark, '2026-11-26');
    expect(s).toBeDefined();
    expect(findSession(benchmark, s?.id ?? '')).toBe(s);
    expect(findSession(benchmark, 'nope')).toBeUndefined();
  });
});

describe('countdown', () => {
  it('counts whole weeks and leftover days before the race', () => {
    expect(countdown('2026-12-11', '2027-01-24')).toBe('6 weeks 2 days');
    expect(countdown('2027-01-10', '2027-01-24')).toBe('2 weeks');
    expect(countdown('2027-01-16', '2027-01-24')).toBe('1 week 1 day');
    expect(countdown('2027-01-19', '2027-01-24')).toBe('5 days');
    expect(countdown('2027-01-23', '2027-01-24')).toBe('1 day');
  });
  it('says race day on the race date', () => {
    expect(countdown('2027-01-24', '2027-01-24')).toBe('Race day');
  });
  it('counts days since a past race', () => {
    expect(countdown('2027-01-25', '2027-01-24')).toBe('Race was 1 day ago');
    expect(countdown('2027-02-03', '2027-01-24')).toBe('Race was 10 days ago');
  });
});
