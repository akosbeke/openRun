import { checkPlan } from './checks.js';
import { addDays } from './dates.js';
import { InvalidRequestError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { RUNNERS } from './fixtures/runners.js';
import { generatePlan } from './generate.js';
import { logSession } from './log.js';
import { moveSession } from './operations.js';
import { addActivity } from './plannedactivity.js';
import { addTuneUp } from './tuneup.js';
import type { TuneUp } from './tuneup.js';
import { predictRaceTimeS } from './vdot.js';
import type {
  IsoDate,
  Plan,
  PlanRequest,
  RunSession,
  Session,
  StrengthSession,
  Week,
} from './types.js';

const bench = generatePlan(benchmarkRequest());
const marathon = generatePlan(RUNNERS.marathon315 as PlanRequest);
const startOf = (p: Plan): IsoDate => (p.weeks[0] as Week).startDate;

const race = (date: IsoDate, distanceM: number, extra: Partial<TuneUp> = {}): TuneUp => ({
  date,
  distanceM,
  name: 'Tune-up',
  ...extra,
});
const add = (p: Plan, r: TuneUp): Plan => addTuneUp(p, r, startOf(p)).proposed;

const on = (p: Plan, date: IsoDate): Session[] =>
  p.weeks.flatMap((w) => w.sessions).filter((s) => s.date === date);
const runOn = (p: Plan, date: IsoDate): RunSession => {
  const run = on(p, date).find((s): s is RunSession => s.kind === 'run');
  if (!run) throw new Error(`no run on ${date}`);
  return run;
};
const strengthOn = (p: Plan, date: IsoDate): StrengthSession[] =>
  on(p, date).filter((s): s is StrengthSession => s.kind === 'strength');
const near = (actualS: number, expectedS: number): void =>
  expect(Math.abs(actualS - expectedS)).toBeLessThan(150);

describe('addTuneUp', () => {
  it('day 0 holds only the tune-up, with the predicted time when no goal is given', () => {
    const p = add(bench, race('2026-12-26', 5000, { name: 'Parkrun' }));
    expect(on(p, '2026-12-26')).toEqual([
      {
        kind: 'tuneUp',
        id: '2026-12-26-tuneUp-1',
        date: '2026-12-26',
        name: 'Parkrun',
        distanceM: 5000,
        targetTimeS: Math.round(predictRaceTimeS(bench.profile.vdot as number, 5000)),
        goal: false,
        effort: 5,
        why: [{ code: 'TUNE_UP', params: { week: 5 } }],
      },
    ]);
  });

  it('goal time is used and marked goal', () => {
    const p = add(bench, race('2026-12-26', 5000, { goalTimeS: 1290 }));
    expect(on(p, '2026-12-26')).toMatchObject([{ targetTimeS: 1290, goal: true }]);
  });

  it('trims the name', () => {
    const p = add(bench, race('2026-12-26', 5000, { name: '  Parkrun ' }));
    expect(on(p, '2026-12-26')).toMatchObject([{ name: 'Parkrun' }]);
  });

  it('stores no name when the runner gave none', () => {
    const p = addTuneUp(bench, { date: '2026-12-26', distanceM: 5000 }, startOf(bench)).proposed;
    const [tuneUp] = on(p, '2026-12-26');
    expect(tuneUp).toMatchObject({ kind: 'tuneUp', distanceM: 5000 });
    expect(tuneUp).not.toHaveProperty('name');
  });

  it('the day before becomes a plain easy shakeout of at most 20 minutes and loses strength', () => {
    const p = add(bench, race('2026-12-11', 5000));
    const shakeout = runOn(p, '2026-12-10');
    expect(shakeout.templateId).toBe('easy');
    near(shakeout.estimatedDurationS, 1200);
    expect(shakeout.why).toContainEqual({ code: 'TUNE_UP_BEFORE', params: { week: 3 } });
    expect(strengthOn(p, '2026-12-10')).toEqual([]);

    const long = runOn(add(marathon, race('2027-02-15', 10000)), '2027-02-14');
    expect(long.templateId).toBe('easy');
    near(long.estimatedDurationS, 1200);
  });

  it('two days before, a hard run becomes easy at the same length and lower strength is removed', () => {
    const p = add(bench, race('2026-12-12', 5000));
    const before = runOn(bench, '2026-12-10');
    const eased = runOn(p, '2026-12-10');
    expect(eased).toMatchObject({ templateId: 'easy', quality: false });
    near(eased.estimatedDurationS, before.estimatedDurationS);
    expect(eased.why).toContainEqual({ code: 'TUNE_UP_BEFORE', params: { week: 3 } });
    expect(strengthOn(p, '2026-12-10')).toEqual([]);

    const m = add(marathon, race('2027-02-11', 10000));
    expect(strengthOn(m, '2027-02-09')).toEqual(strengthOn(marathon, '2027-02-09'));
    expect(strengthOn(m, '2027-02-09')).toMatchObject([{ type: 'upper' }]);
  });

  it('two days before, a long run becomes long-easy at 75%', () => {
    const p = add(marathon, race('2027-02-16', 21097.5));
    const long = runOn(p, '2027-02-14');
    expect(long.templateId).toBe('long-easy');
    near(long.estimatedDurationS, 0.75 * runOn(marathon, '2027-02-14').estimatedDurationS);
    expect(long.why).toContainEqual(expect.objectContaining({ code: 'TUNE_UP_BEFORE' }));
  });

  it('the day after becomes a plain easy run at 60%, at most 40 minutes, even for a long run', () => {
    const p = add(bench, race('2026-12-11', 5000));
    const after = runOn(p, '2026-12-12');
    expect(after).toMatchObject({ templateId: 'easy', quality: false });
    near(after.estimatedDurationS, 0.6 * runOn(bench, '2026-12-12').estimatedDurationS);
    expect(after.why).toContainEqual({ code: 'TUNE_UP_AFTER', params: { week: 3 } });

    const long = runOn(add(marathon, race('2027-02-13', 10000)), '2027-02-14');
    expect(long.templateId).toBe('easy');
    near(long.estimatedDurationS, 2400);
  });

  it('a Saturday tune-up with a Sunday long run passes checkPlan', () => {
    const p = add(marathon, race('2027-02-13', 10000));
    expect(() => checkPlan(p)).not.toThrow();
  });

  it('removes lower-body strength the day after', () => {
    const p = add(marathon, race('2027-02-10', 10000));
    expect(strengthOn(marathon, '2027-02-11')).toMatchObject([{ type: 'lower' }]);
    expect(strengthOn(p, '2027-02-11')).toEqual([]);
  });

  it('recovery lasts 2 days after a 10K and 5 days after a half', () => {
    const tenK = add(marathon, race('2027-02-21', 10000));
    const half = add(marathon, race('2027-02-21', 21097.5));
    for (const p of [tenK, half]) {
      const day2 = runOn(p, '2027-02-23');
      expect(day2).toMatchObject({ templateId: 'easy', quality: false });
      near(day2.estimatedDurationS, 0.8 * runOn(marathon, '2027-02-23').estimatedDurationS);
      expect(day2.why).toContainEqual({ code: 'TUNE_UP_AFTER', params: { week: 11 } });
      expect(strengthOn(p, '2027-02-23')).toEqual(strengthOn(marathon, '2027-02-23'));
    }
    expect(runOn(tenK, '2027-02-25')).toEqual(runOn(marathon, '2027-02-25'));
    expect(strengthOn(tenK, '2027-02-25')).toEqual(strengthOn(marathon, '2027-02-25'));

    const day4 = runOn(half, '2027-02-25');
    expect(day4).toMatchObject({ templateId: 'easy', quality: false });
    near(day4.estimatedDurationS, 0.8 * runOn(marathon, '2027-02-25').estimatedDurationS);
    expect(strengthOn(marathon, '2027-02-25')).toMatchObject([{ type: 'lower' }]);
    expect(strengthOn(half, '2027-02-25')).toMatchObject([{ type: 'core', intensity: 'light' }]);
  });

  it('the first long run on days +2 to +7 becomes long-easy at 75%', () => {
    const p = add(bench, race('2026-12-12', 5000));
    const long = runOn(p, '2026-12-14');
    expect(long.templateId).toBe('long-easy');
    near(long.estimatedDurationS, 0.75 * runOn(bench, '2026-12-14').estimatedDurationS);
    expect(long.why).toContainEqual({ code: 'TUNE_UP_AFTER', params: { week: 4 } });

    const m = add(marathon, race('2027-02-08', 10000));
    const first = runOn(m, '2027-02-14');
    expect(first.templateId).toBe('long-easy');
    near(first.estimatedDurationS, 0.75 * runOn(marathon, '2027-02-14').estimatedDurationS);
    expect(runOn(m, '2027-02-21')).toEqual(runOn(marathon, '2027-02-21'));
  });

  it('a time trial in the tune-up week becomes easy at 80%', () => {
    const p = add(bench, race('2026-12-20', 5000));
    expect(runOn(bench, '2026-12-17').templateId).toBe('time-trial-5k');
    const trial = runOn(p, '2026-12-17');
    expect(trial).toMatchObject({ templateId: 'easy', quality: false });
    near(trial.estimatedDurationS, 0.8 * runOn(bench, '2026-12-17').estimatedDurationS);
    expect(trial.why).toContainEqual({ code: 'TUNE_UP_BEFORE', params: { week: 4 } });
  });

  it('the race week keeps at most one other quality session, dropping the closest first', () => {
    const p = add(marathon, race('2027-02-28', 10000));
    expect(runOn(p, '2027-02-23')).toEqual(runOn(marathon, '2027-02-23'));
    expect(runOn(p, '2027-02-23').quality).toBe(true);
    const closest = runOn(p, '2027-02-25');
    expect(closest).toMatchObject({ templateId: 'easy', quality: false });
    near(closest.estimatedDurationS, runOn(marathon, '2027-02-25').estimatedDurationS);
    expect(closest.why).toContainEqual({ code: 'TUNE_UP_BEFORE', params: { week: 11 } });
  });

  it('a tune-up on a day with no run adds a session and passes checkPlan', () => {
    expect(on(bench, '2026-12-27')).toEqual([]);
    const p = add(bench, race('2026-12-27', 5000));
    expect(on(p, '2026-12-27')).toMatchObject([{ kind: 'tuneUp' }]);
    const runs = (w: Week): number => w.sessions.filter((s) => s.kind === 'run').length;
    expect(runs(p.weeks[5] as Week)).toBe(runs(bench.weeks[5] as Week));
    expect(() => checkPlan(p)).not.toThrow();
  });

  it('weeks that change are marked tuneUp; taper weeks and the main race week are untouched', () => {
    const p = add(marathon, race('2027-03-27', 21097.5));
    const changed = p.weeks.filter((w, i) => w !== marathon.weeks[i]);
    expect(changed.map((w) => [w.index, w.adjustment])).toEqual([[15, 'tuneUp']]);
    expect(
      p.weeks.filter((w) => w.phase === 'taper').every((w) => w.adjustment === undefined),
    ).toBe(true);
  });

  it('a second tune-up 7 days after the first is allowed', () => {
    const once = add(bench, race('2026-12-12', 5000));
    expect(() => add(once, race('2026-12-19', 5000))).not.toThrow();
  });

  it.each([
    ['hard run', bench, '2026-12-11'],
    ['long run', bench, '2026-12-08'],
    ['lower-body strength', generatePlan(RUNNERS.half205Hilly as PlanRequest), '2026-12-16'],
  ])('a tune-up today after an unlogged %s yesterday eases that day', (_, p, date) => {
    const yesterday = addDays(date, -1);
    const { proposed } = addTuneUp(p, race(date, 5000), date);
    expect(on(proposed, yesterday)).not.toEqual(on(p, yesterday));
  });

  describe('rejects', () => {
    const field = (p: Plan, r: unknown, today: IsoDate = startOf(p)): string => {
      try {
        addTuneUp(p, r as TuneUp, today);
      } catch (e) {
        if (e instanceof InvalidRequestError) return e.field;
        throw e;
      }
      throw new Error('did not throw');
    };

    it('a plan without a goal race', () => {
      const base = generatePlan(RUNNERS.baseOpenEnded as PlanRequest);
      expect(field(base, race(addDays(startOf(base), 14), 5000))).toBe('plan');
    });

    it('a race that is not an object', () => {
      expect(field(bench, null)).toBe('race');
    });

    it.each([
      ['malformed', '2026-13-01', '2026-11-23'],
      ['not a date', 'soon', '2026-11-23'],
      ['in the past', '2026-12-19', '2026-12-20'],
      ['before the plan', '2026-11-01', '2026-10-01'],
      ['after the plan', '2027-03-01', '2026-11-23'],
      ['13 days before the race', '2027-01-11', '2026-11-23'],
    ])('a date %s', (_, date, today) => {
      expect(field(bench, race(date, 5000), today)).toBe('race.date');
    });

    it('a date today the day after a logged hard run', () => {
      const tempo = runOn(bench, '2026-12-10');
      expect(tempo.templateId).toBe('tempo-continuous');
      const entry = {
        sessionId: tempo.id,
        date: tempo.date,
        status: 'done',
        where: 'outdoors',
        effort: 6,
      } as const;
      const logged = logSession(bench, entry, tempo.date);
      expect(field(logged, race('2026-12-11', 5000), '2026-12-11')).toBe('race.date');
    });

    it('a day with a planned activity', () => {
      const hiking = addActivity(
        bench,
        { date: '2026-12-19', type: 'hike', minutes: 120 },
        startOf(bench),
      ).proposed;
      expect(field(hiking, race('2026-12-19', 5000))).toBe('race.date');
    });

    it('a date in the taper', () => {
      expect(field(marathon, race('2027-03-29', 10000))).toBe('race.date');
    });

    it('a date 6 days from another tune-up', () => {
      const once = add(bench, race('2026-12-12', 5000));
      expect(field(once, race('2026-12-18', 5000))).toBe('race.date');
      expect(field(once, race('2026-12-06', 5000))).toBe('race.date');
    });

    it.each([999, 10000, 12000, Number.NaN, Number.POSITIVE_INFINITY])(
      'a distance of %s m',
      (distanceM) => {
        expect(field(bench, race('2026-12-26', distanceM))).toBe('race.distanceM');
      },
    );

    it('too short and not shorter than the race with a problem of its own each', () => {
      const problem = (distanceM: number) => {
        try {
          add(bench, race('2026-12-26', distanceM));
        } catch (e) {
          return (e as InvalidRequestError).problem;
        }
        return undefined;
      };
      expect(problem(999)).toEqual({ code: 'tune-up-too-short', params: { minM: 1000 } });
      const longest = { minM: 1000, raceM: 10_000 };
      expect(problem(10_000)).toEqual({ code: 'tune-up-not-shorter', params: longest });
    });

    it.each(['', '   ', 'x'.repeat(61), 42])('the name %j', (name) => {
      expect(field(bench, { date: '2026-12-26', distanceM: 5000, name })).toBe('race.name');
    });

    it.each([0, 1.5, -300, 749, 4501])('a goal time of %s s for 5K', (goalTimeS) => {
      expect(field(bench, race('2026-12-26', 5000, { goalTimeS }))).toBe('race.goalTimeS');
    });

    it('accepts goal paces of exactly 2:30 and 15:00 per km', () => {
      expect(() => add(bench, race('2026-12-26', 5000, { goalTimeS: 750 }))).not.toThrow();
      expect(() => add(bench, race('2026-12-26', 5000, { goalTimeS: 4500 }))).not.toThrow();
    });
  });

  // Every allowed day and distance either gives a proposal or is refused as a bad request
  it.each(['benchmark', 'marathon315'])(
    'every tune-up date and distance on the %s plan gives a proposal or a request error',
    (name) => {
      const p = generatePlan(RUNNERS[name] as PlanRequest);
      const mainRace = p.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'race');
      if (mainRace?.kind !== 'race') throw new Error('no race');
      const first = startOf(p);
      const faults: string[] = [];
      for (let date = first; date < mainRace.date; date = addDays(date, 1)) {
        for (const distanceM of [5000, 10000, 21097.5].filter((d) => d < mainRace.distanceM)) {
          try {
            addTuneUp(p, race(date, distanceM), first);
          } catch (e) {
            if (!(e instanceof InvalidRequestError)) {
              faults.push(`${date} ${distanceM}: ${e instanceof Error ? e.message : String(e)}`);
            }
          }
        }
      }
      expect(faults).toEqual([]);
    },
    30_000,
  );
});

describe('a tune-up near a run that crossed a week', () => {
  const marks = (p: Plan) =>
    Object.fromEntries(p.weeks.flatMap((w) => (w.adjustment ? [[w.index, w.adjustment]] : [])));

  it('marks both weeks when it takes the place of the run', () => {
    const moved = moveSession(bench, runOn(bench, '2026-12-05').id, '2026-12-11').proposed;
    // Week 4's long run, 3 days after the race, is eased as well
    expect(marks(add(moved, race('2026-12-11', 5000)))).toEqual({
      2: 'tuneUp',
      3: 'tuneUp',
      4: 'tuneUp',
    });
  });
});
