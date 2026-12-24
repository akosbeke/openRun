import type { Fitness, PlanRequest, Runner, StrengthPrefs } from '@plansays/engine';
import { textFor } from '../../text.js';

const { setup, shared } = textFor('en');
const { builtFrom } = setup;

type RequestOf<K extends PlanRequest['kind']> = Extract<PlanRequest, { kind: K }>;

const plain = (value: typeof setup.race.name | typeof setup.start.noStartFits) =>
  value.map((part) => (typeof part === 'string' ? part : part.text)).join('');

describe('the pages of setup', () => {
  it('says how far along a page is', () => {
    expect(setup.progress(2, 9)).toBe('Step 2 of 9');
  });

  it.each([
    [setup.race.name, 'Name (optional)'],
    [setup.race.goalTime, 'Goal time (optional)'],
    [setup.you.injuryNotes, 'What happened? (optional)'],
    [setup.fitness.longerRace, 'Longer race (optional)'],
  ])('marks the note of a field that can stay empty: %#', (value, said) => {
    expect(plain(value)).toBe(said);
    expect(value.at(-1)).toEqual({ mark: 'optional', text: '(optional)' });
  });

  it('marks the link to another race date', () => {
    expect(plain(setup.start.noStartFits)).toBe(
      'No start date fits this race. Change the race date',
    );
    expect(setup.start.noStartFits.at(-1)).toEqual({ mark: 'link', text: 'Change the race date' });
  });

  it.each([
    [0, '0 weeks', '0 minutes', '0 weeks'],
    [1, '1 week', '1 minute', '1 week'],
    [2, '2 weeks', '2 minutes', '2 weeks'],
  ])('counts %s', (n, weeks, minutes, previewed) => {
    expect(setup.start.planLength(n)).toBe(weeks);
    expect(setup.base.weeks(n)).toBe(weeks);
    expect(setup.runWalk.canRun(n)).toBe(minutes);
    expect(setup.preview.planLength(n)).toBe(previewed);
  });

  it('says that the days are too few', () => {
    expect(setup.strength.tooFewDays(3, 1)).toBe(
      '3 sessions need 3 days, and you picked 1. Add a day or lift less often.',
    );
    expect(shared.runDays.tooFew(4, 2)).toBe(
      '4 runs need 4 days, and you picked 2. Add a day or run less often.',
    );
  });

  it('names the days a plan can start on', () => {
    expect(setup.start.choice).toEqual({
      today: 'Today',
      tomorrow: 'Tomorrow',
      nextMonday: 'Next Monday',
      earliest: 'Earliest sensible start',
    });
  });

  it('says that a moved session drops out of a next plan', () => {
    expect(setup.preview.leftOut('Long run', '2027-01-11')).toBe(
      'Long run, Mon 11 Jan: this session drops out, as your next plan has started by then. To keep it, move it to an earlier day first.',
    );
  });

  it('gives the dates of the previewed plan, as the region writes them', () => {
    expect(setup.preview.dates('2026-11-23', '2027-01-24')).toBe('23 Nov – 24 Jan');
    expect(textFor('en', 'US').setup.preview.dates('2026-11-23', '2027-01-24')).toBe(
      'Nov 23 – Jan 24',
    );
  });
});

it('says that a start is too close to the race', () => {
  const params = { minWeeks: 6, availableWeeks: 1 };
  expect(setup.startProblem['plan-too-short']({ code: 'plan-too-short', params })).toBe(
    'This start is too close to race day. This race needs at least 6 weeks of training. Pick a later race date.',
  );
});

describe('what a plan is built from', () => {
  const race: RequestOf<'race'>['race'] = {
    date: '2027-01-24',
    distance: '10k',
    elevation: 'flat',
  };

  it.each([
    [race, 'km', '10K on Sun 24 Jan, flat course.'],
    [
      { ...race, distance: 'half', elevation: 'rolling' },
      'mi',
      'Half marathon on Sun 24 Jan, rolling course.',
    ],
    [
      { ...race, distance: { customM: 15_000 }, elevation: 'hilly' },
      'mi',
      '9.3 mi on Sun 24 Jan, hilly course.',
    ],
    [
      { ...race, name: 'park 15', distance: 'half' },
      'km',
      'park 15: Half marathon on Sun 24 Jan, flat course.',
    ],
  ] as const)('the race: %#', (answers, unit, said) => {
    expect(builtFrom.race(answers, unit)).toBe(said);
  });

  it.each([
    [{ ceilingKm: 40 }, 'km', 'Base building up to 40 km a week, open-ended.'],
    [{ ceilingKm: 40.2336, weeks: 1 }, 'mi', 'Base building up to 25 mi a week, for 1 week.'],
    [{ ceilingKm: 40, weeks: 2 }, 'km', 'Base building up to 40 km a week, for 2 weeks.'],
    [{ ceilingKm: 42.5, weeks: 12 }, 'km', 'Base building up to 42.5 km a week, for 12 weeks.'],
  ] as const)('the base: %#', (answers, unit, said) => {
    expect(builtFrom.base(answers, unit)).toBe(said);
  });

  it.each([
    ['marathon', 'Recovering from a marathon on Sun 15 Nov.'],
    [{ customM: 15_000 }, 'Recovering from a 15 km race on Sun 15 Nov.'],
    [{ customM: 8000 }, 'Recovering from an 8 km race on Sun 15 Nov.'],
    [{ customM: 11_000 }, 'Recovering from an 11 km race on Sun 15 Nov.'],
    [{ customM: 18_500 }, 'Recovering from an 18.5 km race on Sun 15 Nov.'],
    ['5k', 'Recovering from a 5K on Sun 15 Nov.'],
  ] as const)('the race recovered from: %#', (distance, said) => {
    expect(builtFrom.recovery({ distance, date: '2026-11-15' }, 'km')).toBe(said);
  });

  const runner: Runner = {
    level: 4,
    runsPerWeek: 2,
    availableDays: ['mon', 'thu'],
    longRunDay: 'thu',
    injuryHistory: false,
  };

  it.each([
    [runner, 'Level 4, no injuries in the last year.'],
    [{ ...runner, age: 35, injuryHistory: true }, 'Level 4, age 35, injured in the last year.'],
  ])('the runner: %#', (answers, said) => {
    expect(builtFrom.you(answers)).toBe(said);
  });

  it.each([
    [0, '0 runs a week from Mon and Thu, long run on Thu.'],
    [1, '1 run a week from Mon and Thu, long run on Thu.'],
    [2, '2 runs a week on Mon and Thu, long run on Thu.'],
  ])('a week of %s runs', (runsPerWeek, said) => {
    expect(builtFrom.week({ ...runner, runsPerWeek })).toBe(said);
  });

  const tenK = { distanceM: 10_000, timeS: 3120, date: '2026-11-15' };
  const half = { distanceM: 21_097.5, timeS: 6900, date: '2026-10-04' };
  it.each<[Fitness, string]>([
    [{ results: [] }, 'No recent time.'],
    [
      { results: [], weeklyVolumeKm: 20, longestRunKm: 8 },
      'No recent time, 20 km a week, longest run 8 km.',
    ],
    [{ results: [half], longestRunKm: 8 }, 'Half marathon in 1:55:00 on 4 Oct, longest run 8 km.'],
    [
      { results: [tenK, { ...half, distanceM: 8000 }], weeklyVolumeKm: 34 },
      '10K in 52:00 on 15 Nov, 8 km in 1:55:00 on 4 Oct, 34 km a week.',
    ],
  ])('the fitness: %#', (answers, said) => {
    expect(builtFrom.fitness(answers, 'km')).toBe(said);
  });

  it.each([
    [0, 'Run/walk, starting before you can run without stopping.'],
    [1, 'Run/walk, you can run 1 min without stopping.'],
    [2, 'Run/walk, you can run 2 min without stopping.'],
    [12.5, 'Run/walk, you can run 12.5 min without stopping.'],
  ])('running for %s minutes', (minutes, said) => {
    expect(builtFrom.runWalk(minutes)).toBe(said);
  });

  it('the start', () => {
    expect(builtFrom.start('2026-11-23')).toBe('Starts Mon 23 Nov.');
  });

  const strength: StrengthPrefs = {
    enabled: true,
    sessionsPerWeek: 2,
    availableDays: ['wed', 'thu'],
    legDay: 'withHardRuns',
    focus: 'running',
    minutes: 30,
    equipment: 'gym',
  };
  it.each<[Partial<StrengthPrefs>, string]>([
    [{ enabled: false }, 'No strength training.'],
    [
      {},
      '2 strength sessions a week on Wed and Thu, 30 min, strength for running, gym, legs with hard runs.',
    ],
    [
      { sessionsPerWeek: 1, focus: 'overall', equipment: 'dumbbells', legDay: 'separate' },
      '1 strength session a week on Wed and Thu, 30 min, overall strength, dumbbells at home, legs on separate days.',
    ],
    [
      { sessionsPerWeek: 0, equipment: 'none' },
      '0 strength sessions a week on Wed and Thu, 30 min, strength for running, no equipment, legs with hard runs.',
    ],
  ])('the strength days: %#', (answers, said) => {
    expect(builtFrom.strength({ ...strength, ...answers })).toBe(said);
  });

  it.each([
    ['steady', 'comfortable', 'Steady volume, comfortable sessions.'],
    ['progressive', 'balanced', 'Progressive volume, balanced sessions.'],
    ['steady', 'challenging', 'Steady volume, challenging sessions.'],
  ] as const)('a %s and %s style', (volume, difficulty, said) => {
    expect(builtFrom.style({ volume, difficulty })).toBe(said);
  });
});
