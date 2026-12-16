import { checkPlan } from './checks.js';
import { addDays } from './dates.js';
import { PlanInvariantError } from './errors.js';
import { generatePlan } from './generate.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { runDaysOn, sameRunDays, styleOn, unitOn } from './records.js';
import type { IsoDate, Plan, PlanRecord, RunDays, Style } from './types.js';

const plan = generatePlan(benchmarkRequest());
const changed: RunDays = {
  availableDays: ['tue', 'thu', 'sun'],
  longRunDay: 'sun',
  runsPerWeek: 3,
};
const later: RunDays = { ...changed, runsPerWeek: 2 };
const withRecords = (...adjustments: PlanRecord[]): Plan => ({ ...plan, adjustments });

describe('runDaysOn', () => {
  it('returns the request days with no records', () => {
    const { availableDays, longRunDay, runsPerWeek } = plan.request.runner;
    expect(runDaysOn(plan, '2026-12-16')).toEqual({ availableDays, longRunDay, runsPerWeek });
  });

  it('returns the latest record on or before the week', () => {
    const p = withRecords(
      { kind: 'days', from: '2026-12-07', days: changed },
      { kind: 'days', from: '2026-12-21', days: later },
    );
    expect(runDaysOn(p, '2026-12-14')).toEqual(changed);
    expect(runDaysOn(p, '2026-12-21')).toEqual(later);
    expect(runDaysOn(p, '2026-12-27')).toEqual(later);
  });

  it('ignores a record after the date', () => {
    const p = withRecords({ kind: 'days', from: '2026-12-21', days: changed });
    expect(runDaysOn(p, '2026-12-20')).toEqual(runDaysOn(plan, '2026-12-20'));
    expect(runDaysOn(p, '2026-12-20').runsPerWeek).toBe(4);
  });

  it('ignores trip and easing records', () => {
    const p = withRecords({
      kind: 'away',
      trip: { start: '2026-12-01', end: '2026-12-05', running: 'none' },
    });
    expect(runDaysOn(p, '2026-12-14').runsPerWeek).toBe(4);
  });
});

describe('sameRunDays', () => {
  it('ignores the order of the available days', () => {
    expect(sameRunDays(changed, { ...changed, availableDays: ['sun', 'tue', 'thu'] })).toBe(true);
  });

  it('tells apart days, long-run day and runs per week', () => {
    expect(sameRunDays(changed, { ...changed, availableDays: ['tue', 'thu', 'sat'] })).toBe(false);
    expect(sameRunDays(changed, { ...changed, longRunDay: 'tue' })).toBe(false);
    expect(sameRunDays(changed, later)).toBe(false);
  });
});

const mondayOfWeek = (index: number): IsoDate =>
  plan.weeks.find((w) => w.index === index)?.startDate as IsoDate;
const gentle: Style = { volume: 'steady', difficulty: 'comfortable' };
const middle: Style = { volume: 'steady', difficulty: 'balanced' };

describe('styleOn', () => {
  it('returns the request style without records', () => {
    expect(styleOn(plan, mondayOfWeek(3))).toEqual(plan.request.style);
  });

  it("returns the last style record from that week's Monday or earlier", () => {
    const p = withRecords(
      { kind: 'style', from: mondayOfWeek(3), style: gentle },
      { kind: 'style', from: mondayOfWeek(6), style: middle },
    );
    expect(styleOn(p, mondayOfWeek(2))).toEqual(plan.request.style);
    expect(styleOn(p, mondayOfWeek(4))).toEqual(gentle);
    expect(styleOn(p, addDays(mondayOfWeek(6), 2))).toEqual(middle);
  });
});

describe('checkPlan on style records', () => {
  const refuse = (...adjustments: unknown[]): string => {
    try {
      checkPlan({ ...plan, adjustments } as Plan);
    } catch (e) {
      if (e instanceof PlanInvariantError) return e.detail;
      throw e;
    }
    throw new Error('checkPlan did not throw');
  };
  const record = (from: IsoDate = mondayOfWeek(3)): PlanRecord => ({
    kind: 'style',
    from,
    style: gentle,
  });

  it('accepts a style record', () => {
    expect(() => checkPlan({ ...plan, adjustments: [record()] })).not.toThrow();
  });

  it('refuses a record that is not on a Monday', () => {
    expect(refuse(record(addDays(mondayOfWeek(3), 1)))).toContain(
      'adjustments[0].from must be a Monday',
    );
  });

  it('refuses a record outside the plan', () => {
    expect(refuse(record('2020-01-06'))).toContain('adjustments[0].from must fall within the plan');
  });

  it('refuses an unknown style value', () => {
    const bad = { ...record(), style: { ...gentle, difficulty: 'brutal' } };
    expect(refuse(bad)).toContain('adjustments[0].style.difficulty');
  });

  it('refuses unknown fields', () => {
    expect(refuse({ ...record(), extra: 1 })).toContain('adjustments[0]');
  });

  it('refuses a record on or before the previous style record', () => {
    expect(refuse(record(mondayOfWeek(4)), record(mondayOfWeek(4)))).toContain(
      'adjustments[1].from must come after the previous style record',
    );
    expect(refuse(record(mondayOfWeek(4)), record(mondayOfWeek(3)))).toContain(
      'must come after the previous style record',
    );
  });

  it('orders days and style records independently', () => {
    const { availableDays, longRunDay, runsPerWeek } = plan.request.runner;
    const days = {
      kind: 'days',
      from: mondayOfWeek(5),
      days: { availableDays, longRunDay, runsPerWeek },
    };
    expect(() =>
      checkPlan({ ...plan, adjustments: [days, record(mondayOfWeek(3))] } as Plan),
    ).not.toThrow();
  });
});

describe('checkPlan on realign records', () => {
  const refuse = (record: unknown): string => {
    try {
      checkPlan({ ...plan, adjustments: [record] } as Plan);
    } catch (e) {
      if (e instanceof PlanInvariantError) return e.detail;
      throw e;
    }
    throw new Error('checkPlan did not throw');
  };
  const record = { kind: 'realign', from: '2026-12-16', daysOff: 10 } as const;

  it('accepts a realign record on any day', () => {
    expect(() => checkPlan({ ...plan, adjustments: [record] })).not.toThrow();
  });

  it.each([
    ['a missing daysOff', { kind: 'realign', from: '2026-12-16' }, 'adjustments[0].daysOff'],
    ['4 days off', { ...record, daysOff: 4 }, 'adjustments[0].daysOff'],
    ['29 days off', { ...record, daysOff: 29 }, 'adjustments[0].daysOff'],
    ['a fractional daysOff', { ...record, daysOff: 7.5 }, 'adjustments[0].daysOff'],
    ['a malformed from', { ...record, from: '2026-12-32' }, 'adjustments[0].from'],
  ])('refuses %s', (_, bad, want) => {
    expect(refuse(bad)).toContain(want);
  });
});

describe('unitOn', () => {
  it('returns km without a unit in the request or records', () => {
    expect(unitOn(plan, mondayOfWeek(3))).toBe('km');
  });

  it('returns the request unit without records', () => {
    const miles = { ...plan, request: { ...plan.request, unit: 'mi' } } as Plan;
    expect(unitOn(miles, mondayOfWeek(3))).toBe('mi');
  });

  it("returns the last unit record from that week's Monday or earlier", () => {
    const p = withRecords({ kind: 'unit', from: mondayOfWeek(3), unit: 'mi' });
    expect(unitOn(p, mondayOfWeek(2))).toBe('km');
    expect(unitOn(p, addDays(mondayOfWeek(3), 2))).toBe('mi');
  });
});

describe('checkPlan on unit records', () => {
  const refuse = (...adjustments: unknown[]): string => {
    try {
      checkPlan({ ...plan, adjustments } as Plan);
    } catch (e) {
      if (e instanceof PlanInvariantError) return e.detail;
      throw e;
    }
    throw new Error('checkPlan did not throw');
  };
  const record = (from: IsoDate = mondayOfWeek(3)): PlanRecord => ({
    kind: 'unit',
    from,
    unit: 'mi',
  });

  it('accepts a unit record', () => {
    expect(() => checkPlan({ ...plan, adjustments: [record()] })).not.toThrow();
  });

  it('refuses a record that is not on a Monday', () => {
    expect(refuse(record(addDays(mondayOfWeek(3), 1)))).toContain(
      'adjustments[0].from must be a Monday',
    );
  });

  it('refuses a record outside the plan', () => {
    expect(refuse(record('2020-01-06'))).toContain('adjustments[0].from must fall within the plan');
  });

  it('refuses an unknown unit', () => {
    expect(refuse({ ...record(), unit: 'miles' })).toContain('adjustments[0].unit');
  });

  it('refuses a record on or before the previous unit record', () => {
    expect(refuse(record(mondayOfWeek(4)), record(mondayOfWeek(3)))).toContain(
      'adjustments[1].from must come after the previous unit record',
    );
  });
});
