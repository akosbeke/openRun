import type { FitnessCause, PaceSession, RaceResult } from '@plansays/engine';
import type { FitnessSource } from '../../codes.js';
import { textFor } from '../../text.js';

const { fitness, paceCheck } = textFor('en').progress;
const us = textFor('en', 'US').progress;
const german = textFor('en', 'DE').progress;

describe('where the fitness comes from', () => {
  const date = '2026-12-11';
  const race = { distanceM: 5000, date };
  it.each<[FitnessSource, string]>([
    [{ from: 'level' }, 'your level'],
    [{ from: 'timeTrial', date }, 'your time trial, 11 Dec'],
    [{ from: 'training', date }, 'your training, 11 Dec'],
    [{ from: 'tuneUp', race, inPlan: true }, 'your Tune-up 5K, 11 Dec'],
    [{ from: 'tuneUp', race: { ...race, name: 'Parkrun' }, inPlan: true }, 'your Parkrun, 11 Dec'],
    [{ from: 'tuneUp', race, inPlan: false }, 'your 5K, 11 Dec'],
    [{ from: 'entered', race: { distanceM: 10_000, date } }, 'the 10K time you entered, 11 Dec'],
    [
      { from: 'entered', race: { distanceM: 21_100, date } },
      'the half marathon time you entered, 11 Dec',
    ],
    [{ from: 'entered', race: { distanceM: 8000, date } }, 'the 8 km time you entered, 11 Dec'],
  ])('%o', (source, said) => {
    expect(fitness.source(source, 'ownLine', 'km')).toBe(`From ${said}`);
    expect(fitness.source(source, 'inSentence', 'km')).toBe(`from ${said}`);
  });

  it('gives an unnamed distance in the unit', () => {
    const source = { from: 'entered', race: { distanceM: 8046.72, date } } as const;
    expect(fitness.source(source, 'inSentence', 'mi')).toBe(
      'from the 5 mi time you entered, 11 Dec',
    );
  });

  it('names the time trial that will check it', () => {
    expect(fitness.timeTrialCheck('2027-01-07')).toBe('Time trial on 7 Jan will check it');
    expect(us.fitness.timeTrialCheck('2027-01-07')).toBe('Time trial on Jan 7 will check it');
  });
});

it('says how the 10K changed', () => {
  expect(fitness.tenKChange(179, '2026-09-22')).toBe('10K 2:59 faster since 22 Sep');
  expect(fitness.tenKChange(-179, '2026-09-22')).toBe('10K 2:59 slower since 22 Sep');
});

it('says where the estimated times come from', () => {
  expect(fitness.note).toBe(
    "These times come from the fitness behind your plan's paces. Effort and weather on the day still decide the real time.",
  );
});

it('describes the trend', () => {
  const first = { timeS: 3300, date: '2026-09-22' };
  expect(fitness.trend([first])).toBe('Estimated 10K: 55:00 on 22 Sep');
  expect(fitness.trend([first, { timeS: 3121, date: '2026-12-01' }])).toBe(
    'Estimated 10K: 55:00 on 22 Sep, 52:01 on 1 Dec',
  );
});

it.each<[FitnessCause, string]>([
  [{ kind: 'plan', planKind: 'recovery' }, 'Recovery started'],
  [{ kind: 'plan', planKind: 'race' }, 'Plan started'],
  [{ kind: 'plan', planKind: 'base' }, 'Plan started'],
  [{ kind: 'raceResult' }, 'Race result'],
  [
    { kind: 'change', note: { kind: 'pacesFromTraining' }, changeId: 'c1' },
    'Update paces from training',
  ],
])('names the cause %o', (cause, said) => {
  expect(fitness.cause(cause, { unit: 'km', today: '2026-12-15' })).toBe(said);
});

describe('the result behind it', () => {
  const result: RaceResult = { distanceM: 10_000, timeS: 3171, date: '2026-11-14' };
  it.each<[RaceResult | undefined, string]>([
    [undefined, 'Estimated from your level'],
    [result, '10K in 52:51, entered by you'],
    [{ ...result, source: 'timeTrial' }, 'Time trial: 10K in 52:51'],
    [{ ...result, source: 'tuneUp' }, 'Race: 10K in 52:51'],
    [{ ...result, source: 'training' }, 'From your training: 10K in 52:51'],
    [{ ...result, distanceM: 21_097.5, timeS: 6300 }, 'half marathon in 1:45:00, entered by you'],
    [{ ...result, distanceM: 8046.72 }, '8 km in 52:51, entered by you'],
  ])('%o', (basis, said) => {
    expect(fitness.basis(basis, 'km')).toBe(said);
  });

  it('gives an unnamed distance in the unit', () => {
    expect(fitness.basis({ ...result, distanceM: 8046.72 }, 'mi')).toBe(
      '5 mi in 52:51, entered by you',
    );
  });
});

describe('the pace check', () => {
  it('says since when', () => {
    expect(paceCheck.since('2026-12-01')).toBe('Since 1 Dec');
    expect(paceCheck.noData('2026-12-01')).toBe('No paced runs since 1 Dec');
  });

  it('names an effort', () => {
    expect(paceCheck.effort(7)).toBe('effort 7');
  });

  it.each<[NonNullable<PaceSession['conditions']>, string]>([
    ['heat', '3 Dec · Hot day: not counted'],
    ['altitude', '3 Dec · At altitude: not counted'],
    ['both', '3 Dec · Heat and altitude: not counted'],
  ])('leaves out a session for %s', (conditions, said) => {
    expect(paceCheck.notCounted('2026-12-03', conditions)).toBe(said);
  });

  it('names a session without paces', () => {
    expect(paceCheck.noPaces('2026-12-03')).toBe('3 Dec · no rep paces recorded');
  });

  const band = { minKph: 12, maxKph: 13 };
  const session = { date: '2026-12-03', effort: 7, fastestKph: 13.4, slowestKph: 12.5 };
  it('describes a session', () => {
    expect(paceCheck.session(session, band, 'km')).toBe(
      '3 Dec, effort 7: 12.5–13.4 km/h against 12.0–13.0 km/h',
    );
    expect(paceCheck.session(session, band, 'mi')).toBe(
      '3 Dec, effort 7: 7.8–8.3 mph against 7.5–8.1 mph',
    );
    expect(german.paceCheck.session(session, band, 'km')).toBe(
      '3 Dec, effort 7: 12,5–13,4 km/h against 12,0–13,0 km/h',
    );
  });

  it('describes a session of one speed, without an effort', () => {
    const steady = { date: '2026-12-03', fastestKph: 12.5, slowestKph: 12.5 };
    expect(paceCheck.session(steady, band, 'km')).toBe(
      '3 Dec, no effort: 12.5 km/h against 12.0–13.0 km/h',
    );
  });
});
