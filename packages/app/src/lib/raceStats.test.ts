import { generatePlan, recalibrate } from '@plansays/engine';
import type { Plan, PlanRequest, RaceResult, RunSession } from '@plansays/engine';
import { textFor } from '@plansays/text';
import { FIXTURES } from './planSource';
import { fitnessSourceLines } from './raceStats';
import { withTuneUp } from '../test/plans';

const text = textFor('en');

const base = FIXTURES.find((f) => f.id === 'benchmark')?.request;
if (base?.kind !== 'race') throw new Error('benchmark is a race');
const benchmark = base;

const planWith = (results: readonly RaceResult[], request: PlanRequest = benchmark): Plan => {
  if (request.kind !== 'race') throw new Error('expected a race request');
  return generatePlan({ ...request, fitness: { ...request.fitness, results } });
};

const entered: RaceResult = { distanceM: 10_000, timeS: 3120, date: '2026-12-11' };

const timeTrialOf = (plan: Plan): RunSession => {
  const trial = plan.weeks
    .flatMap((w) => w.sessions)
    .find((s): s is RunSession => s.kind === 'run' && s.templateId === 'time-trial-5k');
  if (!trial) throw new Error('expected a time trial');
  return trial;
};

describe('fitnessSourceLines', () => {
  it('says the fitness comes from the level when no result was given', () => {
    const plan = planWith([]);
    expect(fitnessSourceLines(plan, '2099-01-01', 'km', text)).toEqual(['from your level']);
  });

  it('names the distance and date of a time the runner entered', () => {
    const plan = planWith([entered]);
    expect(fitnessSourceLines(plan, '2099-01-01', 'km', text)[0]).toBe(
      'from the 10K time you entered, 11 Dec',
    );
  });

  it('writes a long distance in lower case inside the sentence', () => {
    const half = planWith([{ ...entered, distanceM: 21_097.5, timeS: 6300 }]);
    expect(fitnessSourceLines(half, '2099-01-01', 'km', text)[0]).toBe(
      'from the half marathon time you entered, 11 Dec',
    );
    const full = planWith([{ ...entered, distanceM: 42_195, timeS: 13_500 }]);
    expect(fitnessSourceLines(full, '2099-01-01', 'km', text)[0]).toBe(
      'from the marathon time you entered, 11 Dec',
    );
  });

  it('gives an unnamed distance in the unit', () => {
    const plan = planWith([{ ...entered, distanceM: 8046.72, timeS: 2400 }]);
    expect(fitnessSourceLines(plan, '2099-01-01', 'mi', text)[0]).toBe(
      'from the 5 mi time you entered, 11 Dec',
    );
    expect(fitnessSourceLines(plan, '2099-01-01', 'km', text)[0]).toBe(
      'from the 8 km time you entered, 11 Dec',
    );
  });

  it('says a time trial result comes from the time trial', () => {
    const plan = planWith([
      { ...entered, distanceM: 5000, timeS: 1500, date: '2027-01-07', source: 'timeTrial' },
    ]);
    expect(fitnessSourceLines(plan, '2027-01-08', 'km', text)).toEqual([
      'from your time trial, 7 Jan',
    ]);
  });

  it.each([
    ['Parkrun', 'from your Parkrun, 3 Jan'],
    [undefined, 'from your Tune-up 5K, 3 Jan'],
  ])('names the tune-up race a result came from (typed name %s)', (name, line) => {
    const tuned = withTuneUp(planWith([entered]), {
      date: '2027-01-03',
      distanceM: 5000,
      ...(name !== undefined && { name }),
    });
    const plan = planWith([{ distanceM: 5000, timeS: 1500, date: '2027-01-03', source: 'tuneUp' }]);
    const withSession: Plan = { ...tuned, request: plan.request, profile: plan.profile };
    expect(fitnessSourceLines(withSession, '2027-01-04', 'km', text)).toEqual([line]);
  });

  it('falls back to the distance when the tune-up session is gone', () => {
    const plan = planWith([{ distanceM: 5000, timeS: 1500, date: '2027-01-03', source: 'tuneUp' }]);
    expect(fitnessSourceLines(plan, '2027-01-04', 'km', text)).toEqual(['from your 5K, 3 Jan']);
  });

  it('names an upcoming time trial', () => {
    const plan = planWith([]);
    const { date } = timeTrialOf(plan);
    expect(fitnessSourceLines(plan, date, 'km', text)).toEqual([
      'from your level',
      expect.stringMatching(/^Time trial on \d{1,2} [A-Z][a-z]{2} will check it$/),
    ]);
  });

  it('drops the time-trial line once the trial is past', () => {
    const plan = planWith([]);
    const { date } = timeTrialOf(plan);
    const after = new Date(`${date}T00:00:00Z`);
    after.setUTCDate(after.getUTCDate() + 1);
    expect(fitnessSourceLines(plan, after.toISOString().slice(0, 10), 'km', text)).toEqual([
      'from your level',
    ]);
  });

  it('drops the time-trial line when the source is a time trial', () => {
    const plan = planWith([{ ...entered, distanceM: 5000, timeS: 1500, source: 'timeTrial' }]);
    expect(fitnessSourceLines(plan, '2026-11-23', 'km', text)).toHaveLength(1);
  });

  it('names training as the source, with no time-trial line', () => {
    const result: RaceResult = {
      distanceM: 10_000,
      timeS: 3000,
      date: '2026-12-12',
      source: 'training',
    };
    const plan = recalibrate(planWith([]), result, '2026-12-12').proposed;
    expect(fitnessSourceLines(plan, '2026-12-12', 'km', text)).toEqual([
      'from your training, 12 Dec',
    ]);
  });
});
