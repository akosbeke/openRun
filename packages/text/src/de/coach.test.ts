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

const { coach } = textFor('de');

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
    ['a run', run, 'Di, 15. Dez.: Lockerer Lauf · 5,5 km'],
    ['a run by time', timed, 'Di, 15. Dez.: Lockerer Lauf · 45 min'],
    ['a race with a name', { ...race, name: '"City 10K"' }, 'So, 24. Jan.: "City 10K" · 10 km'],
    ['a race without', race, 'So, 24. Jan.: Wettkampf über 10 km'],
    ['a tune-up', tuneUp, 'Sa, 19. Dez.: Testwettkampf über 5 km · 5 km · Prognose 25:00'],
    [
      'its goal',
      { ...tuneUp, goal: true },
      'Sa, 19. Dez.: Testwettkampf über 5 km · 5 km · Ziel 25:00',
    ],
    ['strength', strength, 'Do, 17. Dez.: Krafttraining · 45 min · Unterkörper, schwer'],
    ['core', { ...strength, type: 'core' }, 'Do, 17. Dez.: Krafttraining · 45 min · Rumpf, schwer'],
    ['an activity', hike, 'So, 20. Dez.: Wanderung · 2 h 30 min'],
  ] as const)('%s', (_name, session, said) => {
    expect(coach.session(session, 'km')).toBe(said);
  });

  it('in miles', () => {
    expect(coach.session({ ...run, estimatedDistanceM: 5 * MILE_M }, 'mi')).toBe(
      'Di, 15. Dez.: Lockerer Lauf · 5 mi',
    );
  });
});

describe('a changed day', () => {
  const day = (before: Parameters<typeof coach.day>[1], after: typeof before) =>
    coach.day('2026-12-15', before, after, 'km');

  it('shows what was on it and what is', () => {
    expect(day([], [run])).toBe('Di, 15. Dez.: Ruhetag → Lockerer Lauf · 5,5 km');
    expect(day([run, strength], [])).toBe(
      'Di, 15. Dez.: Lockerer Lauf · 5,5 km + Krafttraining · 45 min · Unterkörper, schwer → Ruhetag',
    );
  });

  it('shows what reads the same once', () => {
    expect(day([run], [{ ...run, id: 'other' }])).toBe('Di, 15. Dez.: Lockerer Lauf · 5,5 km');
  });
});

describe('what a step is run to', () => {
  const limits = [120, 140, 155, 170] as const;

  it.each([
    [{ pace: { fast: 300, slow: 315 }, effort: 4 }, '5:00–5:15 /km'],
    [{ paceCeiling: 330, effort: 2 }, '5:30 /km oder langsamer'],
    [{ hrZone: 2, effort: 2 }, 'Pulszone 2'],
    [{ effort: 2 }, 'Locker'],
  ] as const)('%o', (target, said) => {
    expect(coach.target(target, 'km')).toBe(said);
  });

  it.each([
    [1, 'Pulszone 1: bis 120 bpm'],
    [2, 'Pulszone 2: 121–140 bpm'],
    [4, 'Pulszone 4: 156–170 bpm'],
    [5, 'Pulszone 5: über 170 bpm'],
  ] as const)('zone %s with its heart rates', (hrZone, said) => {
    expect(coach.target({ hrZone, effort: 2 }, 'km', limits)).toBe(said);
  });

  it('in miles', () => {
    expect(coach.target({ paceCeiling: 330, effort: 2 }, 'mi')).toBe('8:51 /mi oder langsamer');
  });

  it('shows a step with its length, its target and the treadmill speed', () => {
    const rep: Step = {
      kind: 'run',
      goal: { type: 'distance', metres: 800 },
      target: { pace: { fast: 240, slow: 240 }, effort: 5 },
    };
    expect(coach.step(rep, 'km')).toBe('Laufen 800 m, 4:00–4:00 /km, Laufband 15,0 km/h');
    expect(coach.step(rep, 'mi')).toBe('Laufen 800 m, 6:26–6:26 /mi, Laufband 9,3 mph');
    const jog: Step = {
      kind: 'recover',
      goal: { type: 'time', seconds: 90 },
      target: { hrZone: 1, effort: 1 },
    };
    expect(coach.step(jog, 'km', limits)).toBe('Trabpause 90 s, Pulszone 1: bis 120 bpm');
  });
});

it('shows a target that changes', () => {
  const { targetChange } = coach;
  expect(
    targetChange.run('easy', { paceCeiling: 330, effort: 2 }, { hrZone: 2, effort: 2 }, 'km'),
  ).toBe('Lockerer Lauf: 5:30 /km oder langsamer → Pulszone 2');
  expect(targetChange.goalTime(undefined, 2980)).toBe('Zielzeit: keine → 49:40');
  expect(targetChange.goalTime(3725, undefined)).toBe('Zielzeit: 1:02:05 → keine');
  expect(
    targetChange.tuneUpTime({ ...tuneUp, goal: true }, { targetTimeS: 1470, goal: true }),
  ).toBe('Zielzeit: 25:00 → 24:30');
  expect(targetChange.tuneUpTime(tuneUp, { targetTimeS: 1470, goal: false })).toBe(
    'Prognose: 25:00 → 24:30',
  );
});

it('says what else a change does', () => {
  expect(coach.linedUpRebuilt).toBe('Dein vorgemerkter Plan wird passend dazu neu erstellt.');
  expect(coach.newFitness(45.25)).toBe('Dein Formwert ist danach VDOT 45,3.');
});

it('names an undo after the change', () => {
  expect(coach.undo('"Langsam wieder einsteigen"')).toBe('Rückgängig: "Langsam wieder einsteigen"');
});

it.each([
  [
    { when: 'yesterday', comparison: 'harder', run: 'long', runDay: 'today' },
    'Eine Aktivität von gestern war anstrengender, als dein langer Lauf heute wird.',
  ],
  [
    { when: 'today', comparison: 'aboutAs', run: 'quality', runDay: 'tomorrow' },
    'Eine Aktivität von heute war etwa so anstrengend, wie deine harte Einheit morgen wird.',
  ],
  [
    { when: 'today', comparison: 'nearly', run: 'long', runDay: 'tomorrow' },
    'Eine Aktivität von heute war fast so anstrengend, wie dein langer Lauf morgen wird.',
  ],
] as const)('compares an activity it does not name: %o', (compared, said) => {
  expect(coach.hiddenActivity(compared)).toBe(said);
});
