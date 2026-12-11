import { generatePlan } from './generate.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { runDaysOn, sameRunDays } from './records.js';
import type { Plan, PlanAdjustment, RunDays } from './types.js';

const plan = generatePlan(benchmarkRequest());
const changed: RunDays = {
  availableDays: ['tue', 'thu', 'sun'],
  longRunDay: 'sun',
  runsPerWeek: 3,
};
const later: RunDays = { ...changed, runsPerWeek: 2 };
const withRecords = (...adjustments: PlanAdjustment[]): Plan => ({ ...plan, adjustments });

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
