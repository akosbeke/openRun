import { generatePlan } from '@openrun/engine';
import { textFor } from '@openrun/text';
import type { IsoDate, Plan, TuneUpSession } from '@openrun/engine';
import { describe, expect, it } from 'vitest';
import { FIXTURES } from './planSource';
import { fixturePlans, withRunLoggedFrom } from '../test/plans';
import {
  addDays,
  changeMondays,
  defaultDate,
  findSession,
  isValidIsoDate,
  localToday,
  nextMonday,
  nextRunAfter,
  planRange,
  raceSession,
  sessionsOn,
  weekEnd,
  weekOn,
  daysBetween,
  minutesSince,
  nearDay,
} from './dates';
import { wordsOf } from '../test/measure';

const { shared } = textFor('en');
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
  it('a today after the plan defaults to its last day', () => {
    expect(defaultDate(benchmark, '2030-01-01')).toBe(planRange(benchmark).end);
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
  it('returns a tune-up race as the next run', () => {
    const tuneUp: TuneUpSession = {
      kind: 'tuneUp',
      id: '2026-11-28-tuneUp-1',
      date: '2026-11-28',
      name: 'Parkrun',
      distanceM: 5000,
      targetTimeS: 1500,
      goal: false,
      effort: 5,
      why: [],
    };
    const tuned: Plan = {
      ...benchmark,
      weeks: benchmark.weeks.map((w) => ({
        ...w,
        sessions: w.sessions.map((s) => (s.date === tuneUp.date && s.kind === 'run' ? tuneUp : s)),
      })),
    };
    expect(nextRunAfter(tuned, '2026-11-26')).toEqual(tuneUp);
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

// Starts on Wednesday 9 Dec, so a lead-in week 0 runs Wednesday to Sunday 13 Dec
const midWeekStart = () => {
  const request = FIXTURES.find((f) => f.id === 'marathon315')?.request;
  if (!request) throw new Error('no marathon fixture');
  return generatePlan({ ...request, startDate: '2026-12-09' });
};

describe('mid-week lead-in week', () => {
  it('ends the lead-in week on its Sunday and a full week six days after its Monday', () => {
    const [lead, first] = midWeekStart().weeks;
    if (!lead || !first) throw new Error('expected two weeks');
    expect(weekEnd(lead)).toBe('2026-12-13');
    expect(weekEnd(first)).toBe('2026-12-20');
  });

  it('puts week 1 Monday and Tuesday in week 1 with their sessions', () => {
    const plan = midWeekStart();
    expect(weekOn(plan, '2026-12-13')?.index).toBe(0);
    expect(weekOn(plan, '2026-12-14')?.index).toBe(1);
    expect(weekOn(plan, '2026-12-15')?.index).toBe(1);
    expect(sessionsOn(plan, '2026-12-14').map((s) => s.id)).toEqual(['2026-12-14-run-1']);
  });
});

describe('nearDay', () => {
  it.each([
    ['2026-12-30', undefined],
    ['2026-12-31', 'yesterday'],
    ['2027-01-01', 'today'],
    ['2027-01-02', 'tomorrow'],
    ['2027-01-03', undefined],
  ])('%s from the first of January is %s', (date, near) => {
    expect(nearDay(date, '2027-01-01')).toBe(near);
  });
});

describe('raceCountdown', () => {
  const RACE = '2027-03-14';
  const said = (from: IsoDate) => {
    const { label, value } = shared.raceCountdown(daysBetween(from, RACE));
    return { label, value: wordsOf(value) };
  };
  it('counts whole weeks and leftover days before the race', () => {
    expect(said('2026-12-20')).toEqual({ label: 'Race in', value: '12 weeks' });
    expect(said('2027-03-05')).toEqual({
      label: 'Race in',
      value: '1 week 2 days',
    });
    expect(said('2027-03-06').value).toBe('1 week 1 day');
    expect(said('2027-03-09').value).toBe('5 days');
    expect(said('2027-03-13').value).toBe('1 day');
  });
  it('sets its numbers apart from its words', () => {
    expect(shared.raceCountdown(daysBetween('2027-03-05', RACE)).value).toEqual([
      { text: '1', num: true },
      { text: 'week', num: false },
      { text: '2', num: true },
      { text: 'days', num: false },
    ]);
  });
  it('says today on the race date', () => {
    expect(said(RACE)).toEqual({ label: 'Race', value: 'Today' });
  });
  it('counts days since a past race', () => {
    expect(said('2027-03-15')).toEqual({ label: 'Race was', value: '1 day ago' });
    expect(said('2027-03-24').value).toBe('10 days ago');
  });
});

describe('changeMondays', () => {
  it('lists the Mondays from today on', () => {
    expect(changeMondays(benchmark, '2026-12-11', [])).toEqual([
      '2026-12-14',
      '2026-12-21',
      '2026-12-28',
      '2027-01-04',
      '2027-01-11',
      '2027-01-18',
    ]);
  });

  it('leaves out a Monday whose week holds a logged run', () => {
    expect(changeMondays(withRunLoggedFrom(benchmark, '2026-12-14'), '2026-12-14', [])[0]).toBe(
      '2026-12-21',
    );
  });

  it('leaves out every Monday up to a later logged week', () => {
    expect(changeMondays(withRunLoggedFrom(benchmark, '2026-12-21'), '2026-12-14', [])[0]).toBe(
      '2026-12-28',
    );
  });

  it('leaves out every Monday up to the planned day of a treadmill run waiting for its speeds', () => {
    expect(changeMondays(benchmark, '2026-12-14', ['2026-12-15-run-1'])[0]).toBe('2026-12-21');
    expect(changeMondays(benchmark, '2026-12-14', ['2026-12-21-run-1'])[0]).toBe('2026-12-28');
    expect(changeMondays(benchmark, '2026-12-14', ['2026-12-12-run-1'])[0]).toBe('2026-12-14');
  });
});

describe('ago', () => {
  const now = new Date('2026-12-16T12:00:00Z');
  it.each([
    ['2026-12-16T11:59:30Z', 'just now'],
    ['2026-12-16T11:59:00Z', '1 minute ago'],
    ['2026-12-16T11:58:00Z', '2 minutes ago'],
    ['2026-12-16T11:00:00Z', '1 hour ago'],
    ['2026-12-16T07:00:00Z', '5 hours ago'],
    ['2026-12-15T12:00:00Z', '1 day ago'],
    ['2026-12-01T12:00:00Z', '15 days ago'],
    ['2026-12-16T12:05:00Z', 'just now'],
  ])('%s is %s', (at, text) => {
    expect(shared.ago(minutesSince(at, now))).toBe(text);
  });
});
