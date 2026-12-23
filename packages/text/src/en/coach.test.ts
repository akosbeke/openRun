import { MILE_M } from '@plansays/engine';
import type {
  ActivitySession,
  RaceSession,
  RunSession,
  Step,
  StrengthSession,
  TuneUpSession,
} from '@plansays/engine';
import { textFor } from '../text.js';

const { coach } = textFor('en');

const timed: RunSession = {
  kind: 'run',
  id: 'run',
  date: '2026-12-15',
  templateId: 'easy',
  nameId: 'easy',
  purpose: 'aerobic',
  quality: false,
  effort: 2,
  why: [],
  estimatedDurationS: 2700,
  blocks: [],
};
const run: RunSession = { ...timed, estimatedDistanceM: 5500 };
const race: RaceSession = {
  kind: 'race',
  id: 'race',
  date: '2027-01-24',
  distanceM: 10_000,
  targetTimeS: 2980,
  effort: 5,
  why: [],
};
const tuneUp: TuneUpSession = {
  kind: 'tuneUp',
  id: 'tuneUp',
  date: '2026-12-19',
  distanceM: 5000,
  targetTimeS: 1500,
  goal: false,
  effort: 5,
  why: [],
};
const strength: StrengthSession = {
  kind: 'strength',
  id: 'strength',
  date: '2026-12-17',
  type: 'lower',
  intensity: 'heavy',
  minutes: 45,
  slot: 'A',
  why: [],
};
const hike: ActivitySession = {
  kind: 'activity',
  id: 'activity',
  date: '2026-12-20',
  type: 'hike',
  minutes: 150,
  why: [],
};

describe('a session on one line', () => {
  it.each([
    ['a run', run, 'Tue 15 Dec: Easy run · 5.5 km'],
    ['a run by time', timed, 'Tue 15 Dec: Easy run · 45 min'],
    ['a race with a name', { ...race, name: '"City 10K"' }, 'Sun 24 Jan: "City 10K" · 10 km'],
    ['a race without', race, 'Sun 24 Jan: 10K race'],
    ['a tune-up', tuneUp, 'Sat 19 Dec: Tune-up 5K · 5 km · predicted 25:00'],
    ['its goal', { ...tuneUp, goal: true }, 'Sat 19 Dec: Tune-up 5K · 5 km · goal 25:00'],
    ['strength', strength, 'Thu 17 Dec: Strength · 45 min · lower body, heavy'],
    ['core', { ...strength, type: 'core' }, 'Thu 17 Dec: Strength · 45 min · core, heavy'],
    ['an activity', hike, 'Sun 20 Dec: Hike · 2 h 30 min'],
  ] as const)('%s', (_name, session, said) => {
    expect(coach.session(session, 'km')).toBe(said);
  });

  it('in miles', () => {
    expect(coach.session({ ...run, estimatedDistanceM: 5 * MILE_M }, 'mi')).toBe(
      'Tue 15 Dec: Easy run · 5 mi',
    );
  });
});

describe('a changed day', () => {
  const day = (before: Parameters<typeof coach.day>[1], after: typeof before) =>
    coach.day('2026-12-15', before, after, 'km');

  it('shows what was on it and what is', () => {
    expect(day([], [run])).toBe('Tue 15 Dec: Rest → Easy run · 5.5 km');
    expect(day([run, strength], [])).toBe(
      'Tue 15 Dec: Easy run · 5.5 km + Strength · 45 min · lower body, heavy → Rest',
    );
  });

  it('shows what reads the same once', () => {
    expect(day([run], [{ ...run, id: 'other' }])).toBe('Tue 15 Dec: Easy run · 5.5 km');
  });
});

describe('what a step is run to', () => {
  const limits = [120, 140, 155, 170] as const;

  it.each([
    [{ pace: { fast: 300, slow: 315 }, effort: 4 }, '5:00–5:15 /km'],
    [{ paceCeiling: 330, effort: 2 }, 'no faster than 5:30 /km'],
    [{ hrZone: 2, effort: 2 }, 'HR zone 2'],
    [{ effort: 2 }, 'Easy'],
  ] as const)('%o', (target, said) => {
    expect(coach.target(target, 'km')).toBe(said);
  });

  it.each([
    [1, 'HR zone 1: up to 120 bpm'],
    [2, 'HR zone 2: 121–140 bpm'],
    [4, 'HR zone 4: 156–170 bpm'],
    [5, 'HR zone 5: above 170 bpm'],
  ] as const)('zone %s with its heart rates', (hrZone, said) => {
    expect(coach.target({ hrZone, effort: 2 }, 'km', limits)).toBe(said);
  });

  it('in miles', () => {
    expect(coach.target({ paceCeiling: 330, effort: 2 }, 'mi')).toBe('no faster than 8:51 /mi');
  });

  it('shows a step with its length, its target and the treadmill speed', () => {
    const rep: Step = {
      kind: 'run',
      goal: { type: 'distance', metres: 800 },
      target: { pace: { fast: 240, slow: 240 }, effort: 5 },
    };
    expect(coach.step(rep, 'km')).toBe('Run 800 m, 4:00–4:00 /km, treadmill 15.0 km/h');
    expect(coach.step(rep, 'mi')).toBe('Run 800 m, 6:26–6:26 /mi, treadmill 9.3 mph');
    const jog: Step = {
      kind: 'recover',
      goal: { type: 'time', seconds: 90 },
      target: { hrZone: 1, effort: 1 },
    };
    expect(coach.step(jog, 'km', limits)).toBe('Recover 90 s, HR zone 1: up to 120 bpm');
  });
});

it('shows a target that changes', () => {
  const { targetChange } = coach;
  expect(
    targetChange.run('easy', { paceCeiling: 330, effort: 2 }, { hrZone: 2, effort: 2 }, 'km'),
  ).toBe('Easy run: no faster than 5:30 /km → HR zone 2');
  expect(targetChange.goalTime(undefined, 2980)).toBe('Goal time: none → 49:40');
  expect(targetChange.goalTime(3725, undefined)).toBe('Goal time: 1:02:05 → none');
  expect(
    targetChange.tuneUpTime({ ...tuneUp, goal: true }, { targetTimeS: 1470, goal: true }),
  ).toBe('Target time: 25:00 → 24:30');
  expect(targetChange.tuneUpTime(tuneUp, { targetTimeS: 1470, goal: false })).toBe(
    'Target time: 25:00 → 24:30',
  );
});

it('says what else a change does', () => {
  expect(coach.linedUpRebuilt).toBe('Your lined-up plan is rebuilt to follow.');
  expect(coach.newFitness(45.25)).toBe('Your fitness value becomes VDOT 45.3.');
});

it('names an undo after the change', () => {
  expect(coach.undo('"Ease back in"')).toBe('Undo: "Ease back in"');
});

it.each([
  [
    { when: 'yesterday', comparison: 'harder', run: 'long', runDay: 'today' },
    'A recent activity yesterday was harder than your long run today.',
  ],
  [
    { when: 'today', comparison: 'aboutAs', run: 'quality', runDay: 'tomorrow' },
    'A recent activity today was about as hard as your workout tomorrow.',
  ],
  [
    { when: 'today', comparison: 'nearly', run: 'long', runDay: 'tomorrow' },
    'A recent activity today was nearly as hard as your long run tomorrow.',
  ],
] as const)('compares an activity it does not name: %o', (compared, said) => {
  expect(coach.hiddenActivity(compared)).toBe(said);
});
