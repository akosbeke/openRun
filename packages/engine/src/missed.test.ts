import { addDays } from './dates.js';
import { InvalidRequestError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { RUNNERS } from './fixtures/runners.js';
import { generatePlan } from './generate.js';
import { logSession } from './log.js';
import { daysOff, easeBackIn } from './missed.js';
import type { IsoDate, Plan, PlanRequest } from './types.js';

// Benchmark plan: starts Mon 2026-11-23, runs on Mon, Tue, Thu and Sat; the taper starts 2027-01-18
const plan = generatePlan(benchmarkRequest());

const doneOn = (p: Plan, date: IsoDate): Plan => {
  const run = p.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'run' && s.date === date);
  if (!run) throw new Error(`no run on ${date}`);
  return logSession(
    p,
    { sessionId: run.id, date, status: 'done', where: 'outdoors', effort: 5 },
    date,
  );
};

const late = (daysOff: number) => ({ code: 'REALIGN_LATE', params: { daysOff } });

describe('daysOff', () => {
  const march = (p: Plan): Plan => ({
    ...p,
    weeks: p.weeks.map((w, i) => (i === 0 ? { ...w, startDate: '2026-03-02' } : w)),
  });

  it('counts the days between the last done run and today', () => {
    const p: Plan = {
      ...march(plan),
      log: [{ sessionId: 'x', date: '2026-03-02', status: 'done' }],
    };
    expect(daysOff(p, '2026-03-09')).toBe(6);
  });

  it('counts from the day before the plan starts when nothing is done', () => {
    const p: Plan = {
      ...march(plan),
      log: [{ sessionId: 'x', date: '2026-03-05', status: 'skipped', skipReason: 'noTime' }],
    };
    expect(daysOff(p, '2026-03-09')).toBe(7);
  });
});

describe('easeBackIn', () => {
  const ranMon14 = doneOn(plan, '2026-12-14');

  it('records a realign from today with the days off', () => {
    const today = '2026-12-25';
    const { proposed, warnings } = easeBackIn(ranMon14, today);
    expect(proposed.adjustments?.at(-1)).toEqual({ kind: 'realign', from: today, daysOff: 10 });
    expect(warnings).not.toContainEqual(expect.objectContaining({ code: 'REALIGN_LATE' }));
  });

  it('warns from 14 days off', () => {
    expect(easeBackIn(ranMon14, '2026-12-29').warnings).toContainEqual(late(14));
    expect(easeBackIn(ranMon14, '2026-12-28').warnings).not.toContainEqual(
      expect.objectContaining({ code: 'REALIGN_LATE' }),
    );
  });

  it('warns when the ramp reaches the first taper week', () => {
    // 6 days off ramps 7 days: from Tue 01-12 to Mon 01-18, the taper's first day
    expect(easeBackIn(doneOn(plan, '2027-01-05'), '2027-01-12').warnings).toContainEqual(late(6));
    expect(easeBackIn(doneOn(plan, '2027-01-04'), '2027-01-11').warnings).not.toContainEqual(
      expect.objectContaining({ code: 'REALIGN_LATE' }),
    );
  });

  it('caps the recorded days off at 28 but warns with the real count', () => {
    // Nothing done: counted from Sun 11-22
    const { proposed, warnings } = easeBackIn(plan, '2027-01-02');
    expect(proposed.adjustments?.at(-1)).toEqual({
      kind: 'realign',
      from: '2027-01-02',
      daysOff: 28,
    });
    expect(warnings).toContainEqual(late(40));
  });

  it('never warns on a base plan', () => {
    const base = generatePlan(RUNNERS.baseOpenEnded as PlanRequest);
    const start = base.weeks[0]?.startDate;
    if (!start) throw new Error('no weeks');
    const { proposed, warnings } = easeBackIn(base, addDays(start, 20));
    expect(proposed.adjustments?.at(-1)).toMatchObject({ kind: 'realign', daysOff: 20 });
    expect(warnings).not.toContainEqual(expect.objectContaining({ code: 'REALIGN_LATE' }));
  });

  it('refuses run/walk and recovery plans', () => {
    for (const runner of ['runWalkFirstTimer', 'recoveryAfterMarathon']) {
      const p = generatePlan(RUNNERS[runner] as PlanRequest);
      const start = p.weeks[0]?.startDate;
      if (!start) throw new Error('no weeks');
      expect(() => easeBackIn(p, addDays(start, 20))).toThrow(InvalidRequestError);
    }
  });

  it('refuses fewer than 5 days off', () => {
    expect(() => easeBackIn(plan, '2026-11-27')).toThrow(InvalidRequestError);
  });

  it('refuses a bad date', () => {
    expect(() => easeBackIn(plan, 'soon')).toThrow(InvalidRequestError);
  });
});
