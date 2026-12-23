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

const { coach } = textFor('hu');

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
    ['a run', run, 'dec. 15., kedd: Könnyű futás · 5,5 km'],
    ['a run by time', timed, 'dec. 15., kedd: Könnyű futás · 45 perc'],
    [
      'a race with a name',
      { ...race, name: '"City 10K"' },
      'jan. 24., vasárnap: "City 10K" · 10 km',
    ],
    ['a race without', race, 'jan. 24., vasárnap: 10 km-es verseny'],
    ['a tune-up', tuneUp, 'dec. 19., szombat: Felkészülési 5 km · 5 km · becsült idő: 25:00'],
    [
      'its goal',
      { ...tuneUp, goal: true },
      'dec. 19., szombat: Felkészülési 5 km · 5 km · célidő: 25:00',
    ],
    ['strength', strength, 'dec. 17., csütörtök: Erősítés · 45 perc · alsótest, nehéz'],
    [
      'core',
      { ...strength, type: 'core' },
      'dec. 17., csütörtök: Erősítés · 45 perc · törzs, nehéz',
    ],
    ['an activity', hike, 'dec. 20., vasárnap: Túra · 2 óra 30 perc'],
  ] as const)('%s', (_name, session, said) => {
    expect(coach.session(session, 'km')).toBe(said);
  });

  it('in miles', () => {
    expect(coach.session({ ...run, estimatedDistanceM: 5 * MILE_M }, 'mi')).toBe(
      'dec. 15., kedd: Könnyű futás · 5 mi',
    );
  });
});

describe('a changed day', () => {
  const day = (before: Parameters<typeof coach.day>[1], after: typeof before) =>
    coach.day('2026-12-15', before, after, 'km');

  it('shows what was on it and what is', () => {
    expect(day([], [run])).toBe('dec. 15., kedd: Pihenőnap → Könnyű futás · 5,5 km');
    expect(day([run, strength], [])).toBe(
      'dec. 15., kedd: Könnyű futás · 5,5 km + Erősítés · 45 perc · alsótest, nehéz → Pihenőnap',
    );
  });

  it('shows what reads the same once', () => {
    expect(day([run], [{ ...run, id: 'other' }])).toBe('dec. 15., kedd: Könnyű futás · 5,5 km');
  });
});

describe('what a step is run to', () => {
  const limits = [120, 140, 155, 170] as const;

  it.each([
    [{ pace: { fast: 300, slow: 315 }, effort: 4 }, '5:00–5:15 /km'],
    [{ paceCeiling: 330, effort: 2 }, '5:30 /km vagy lassabb'],
    [{ hrZone: 2, effort: 2 }, '2. pulzuszóna'],
    [{ effort: 2 }, 'Könnyű'],
  ] as const)('%o', (target, said) => {
    expect(coach.target(target, 'km')).toBe(said);
  });

  it.each([
    [1, '1. pulzuszóna: legfeljebb 120 bpm'],
    [2, '2. pulzuszóna: 121–140 bpm'],
    [4, '4. pulzuszóna: 156–170 bpm'],
    [5, '5. pulzuszóna: 170 bpm fölött'],
  ] as const)('zone %s with its heart rates', (hrZone, said) => {
    expect(coach.target({ hrZone, effort: 2 }, 'km', limits)).toBe(said);
  });

  it('in miles', () => {
    expect(coach.target({ paceCeiling: 330, effort: 2 }, 'mi')).toBe('8:51 /mi vagy lassabb');
  });

  it('shows a step with its length, its target and the treadmill speed', () => {
    const rep: Step = {
      kind: 'run',
      goal: { type: 'distance', metres: 800 },
      target: { pace: { fast: 240, slow: 240 }, effort: 5 },
    };
    expect(coach.step(rep, 'km')).toBe('Futás: 800 m, 4:00–4:00 /km, futópadon 15,0 km/h');
    expect(coach.step(rep, 'mi')).toBe('Futás: 800 m, 6:26–6:26 /mi, futópadon 9,3 mph');
    const jog: Step = {
      kind: 'recover',
      goal: { type: 'time', seconds: 90 },
      target: { hrZone: 1, effort: 1 },
    };
    expect(coach.step(jog, 'km', limits)).toBe('Pihenő: 90 mp, 1. pulzuszóna: legfeljebb 120 bpm');
  });
});

it('shows a target that changes', () => {
  const { targetChange } = coach;
  expect(
    targetChange.run('easy', { paceCeiling: 330, effort: 2 }, { hrZone: 2, effort: 2 }, 'km'),
  ).toBe('Könnyű futás: 5:30 /km vagy lassabb → 2. pulzuszóna');
  expect(targetChange.goalTime(undefined, 2980)).toBe('Célidő: nincs → 49:40');
  expect(targetChange.goalTime(3725, undefined)).toBe('Célidő: 1:02:05 → nincs');
  expect(
    targetChange.tuneUpTime({ ...tuneUp, goal: true }, { targetTimeS: 1470, goal: true }),
  ).toBe('Célidő: 25:00 → 24:30');
  expect(targetChange.tuneUpTime(tuneUp, { targetTimeS: 1470, goal: false })).toBe(
    'Becsült idő: 25:00 → 24:30',
  );
});

it('says what else a change does', () => {
  expect(coach.linedUpRebuilt).toBe('A már beállított következő tervedet is ehhez igazítjuk.');
  expect(coach.newFitness(45.25)).toBe('Az edzettséged új értéke: VDOT 45,3.');
});

it('names an undo after the change', () => {
  expect(coach.undo('"Fokozatos visszatérés"')).toBe('Visszavonás: "Fokozatos visszatérés"');
});

it.each([
  [
    { when: 'yesterday', comparison: 'harder', run: 'long', runDay: 'today' },
    'A tegnapi tevékenység megterhelőbb volt, mint a mára tervezett hosszú futás.',
  ],
  [
    { when: 'today', comparison: 'aboutAs', run: 'quality', runDay: 'tomorrow' },
    'A mai tevékenység nagyjából annyira volt megterhelő, mint a holnapra tervezett kemény edzés.',
  ],
  [
    { when: 'today', comparison: 'nearly', run: 'long', runDay: 'tomorrow' },
    'A mai tevékenység majdnem annyira volt megterhelő, mint a holnapra tervezett hosszú futás.',
  ],
] as const)('compares an activity it does not name: %o', (compared, said) => {
  expect(coach.hiddenActivity(compared)).toBe(said);
});
