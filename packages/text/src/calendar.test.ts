import { generatePlan } from '@plansays/engine';
import type {
  ActivitySession,
  DistanceUnit,
  RaceSession,
  RunSession,
  Session,
  Step,
  StrengthSession,
  TuneUpSession,
} from '@plansays/engine';
import { calendarEntries, emptyDocument, newChainState, rebuildNext } from '@plansays/training';
import { RUNNERS } from '../../engine/src/fixtures/runners.js';
import { calendarWords } from './calendar.js';
import { LANGUAGES, textFor } from './text.js';

type Known = keyof typeof LANGUAGES;
const languages = Object.keys(LANGUAGES) as Known[];

const wordsOf = (
  session: Session,
  language: Known,
  { unit = 'km', done }: { unit?: DistanceUnit; done?: { distanceM?: number } } = {},
) => calendarWords({ session, ...(done && { done }) }, unit, textFor(language));
const titlesOf = (session: Session, done?: { distanceM?: number }) =>
  languages.map((language) => wordsOf(session, language, done && { done }).title);

const step = (
  kind: Step['kind'],
  metresOrTime: { metres: number } | { seconds: number },
  target: Step['target'],
): Step => ({
  kind,
  goal:
    'metres' in metresOrTime
      ? { type: 'distance', ...metresOrTime }
      : { type: 'time', ...metresOrTime },
  target,
});
const EASY = { paceCeiling: 370, effort: 2 } as const;

const timed: RunSession = {
  kind: 'run',
  id: '2026-11-26-run-1',
  date: '2026-11-26',
  templateId: 'easy',
  nameId: 'easy',
  purpose: 'aerobic',
  quality: false,
  effort: 2,
  why: [],
  estimatedDurationS: 2700,
  blocks: [{ repeat: 1, steps: [step('run', { seconds: 2700 }, { hrZone: 2, effort: 2 })] }],
};
const easy: RunSession = { ...timed, estimatedDistanceM: 8000 };
const intervals: RunSession = {
  ...easy,
  templateId: 'intervals-1000',
  nameId: 'intervals-1000',
  warmup: step('run', { metres: 2000 }, EASY),
  blocks: [
    {
      repeat: 5,
      steps: [
        step('run', { metres: 1000 }, { pace: { fast: 260, slow: 270 }, effort: 5 }),
        step('recover', { seconds: 150 }, { hrZone: 1, effort: 1 }),
      ],
    },
  ],
  cooldown: step('run', { metres: 1500 }, EASY),
};
const race: RaceSession = {
  kind: 'race',
  id: '2027-01-24-race-1',
  date: '2027-01-24',
  distanceM: 10_000,
  targetTimeS: 2980,
  effort: 5,
  why: [],
};
const tuneUp: TuneUpSession = { ...race, kind: 'tuneUp', distanceM: 5000, goal: false };
const strength: StrengthSession = {
  kind: 'strength',
  id: '2026-11-26-strength-1',
  date: '2026-11-26',
  slot: 'A',
  type: 'lower',
  intensity: 'moderate',
  minutes: 45,
  why: [],
};
const hike: ActivitySession = {
  kind: 'activity',
  id: '2026-11-28-activity-1',
  date: '2026-11-28',
  type: 'hike',
  minutes: 180,
  effort: 3,
  why: [],
};

describe('the title of a planned session', () => {
  it.each<[string, Session, en: string, hu: string, de: string]>([
    ['a run with a distance', easy, 'Easy run, 8 km', 'Könnyű futás, 8 km', 'Lockerer Lauf, 8 km'],
    ['a run by time', timed, 'Easy run, 45 min', 'Könnyű futás, 45 perc', 'Lockerer Lauf, 45 min'],
    ['a race without a name', race, '10K race', '10 km-es verseny', 'Wettkampf über 10 km'],
    [
      'a tune-up without a name',
      tuneUp,
      'Tune-up 5K',
      'Felkészülési 5 km',
      'Testwettkampf über 5 km',
    ],
    ['strength', strength, 'Strength, 45 min', 'Erősítés, 45 perc', 'Krafttraining, 45 min'],
    ['an activity', hike, 'Hike, 3 h', 'Túra, 3 óra', 'Wanderung, 3 h'],
  ])('%s', (_kind, session, ...titles) => {
    expect(titlesOf(session)).toEqual(titles);
  });

  it('is in the unit of the runner', () => {
    expect(wordsOf(easy, 'en', { unit: 'mi' }).title).toBe('Easy run, 5 mi');
  });

  it('keeps a name typed by the runner', () => {
    const name = 'városi FUTÁS "2026"';
    const titles = languages.map(() => `${name}, 10 km`);
    expect(titlesOf({ ...race, name })).toEqual(titles);
    expect(titlesOf({ ...tuneUp, name, distanceM: 10_000 })).toEqual(titles);
  });
});

describe('a finished session', () => {
  it('has its real distance and no description', () => {
    const done = { distanceM: 8120 };
    expect(languages.map((l) => wordsOf(intervals, l, { done }))).toEqual([
      { title: 'Kilometre intervals, 8.12 km' },
      { title: 'Ezres intervallok, 8,12 km' },
      { title: 'Kilometer-Intervalle, 8,12 km' },
    ]);
    expect(wordsOf(race, 'en', { done: { distanceM: 10_080 } })).toEqual({
      title: '10K race, 10.08 km',
    });
  });

  it('has only its name without a distance', () => {
    expect(languages.map((l) => wordsOf(hike, l, { done: {} }))).toEqual([
      { title: 'Hike' },
      { title: 'Túra' },
      { title: 'Wanderung' },
    ]);
  });
});

describe('the description of a planned run', () => {
  it.each<[Known, string[]]>([
    [
      'en',
      [
        'Warm-up: 2 km · no faster than 6:10 /km',
        '5 ×',
        '– Run 1 km · 4:20–4:30 /km',
        '– Recover 2:30 min',
        'Cool-down: 1.5 km · no faster than 6:10 /km',
      ],
    ],
    [
      'hu',
      [
        'Bemelegítés: 2 km · 6:10 /km vagy lassabb',
        '5 ×',
        '– Futás 1 km · 4:20–4:30 /km',
        '– Pihenő 2:30 perc',
        'Levezetés: 1,5 km · 6:10 /km vagy lassabb',
      ],
    ],
    [
      'de',
      [
        'Einlaufen: 2 km · 6:10 /km oder langsamer',
        '5 ×',
        '– Laufen 1 km · 4:20–4:30 /km',
        '– Trabpause 2:30 min',
        'Auslaufen: 1,5 km · 6:10 /km oder langsamer',
      ],
    ],
  ])('shows that the steps of intervals alternate: %s', (language, lines) => {
    expect(wordsOf(intervals, language).description).toBe(lines.join('\n'));
  });

  it('keeps a repeated single step on one line', () => {
    const sprint = step('run', { seconds: 20 }, { effort: 5 });
    const sprints = { ...timed, blocks: [{ repeat: 6, steps: [sprint] }] };
    expect(languages.map((l) => wordsOf(sprints, l).description)).toEqual([
      'Run 6 × 20 s · Hard',
      'Futás 6 × 20 mp · Kemény',
      'Laufen 6 × 20 s · Hart',
    ]);
  });

  it('keeps the pace of a recovery that has one', () => {
    const jog = step('recover', { seconds: 90 }, { paceCeiling: 400, effort: 1 });
    expect(wordsOf({ ...timed, blocks: [{ repeat: 1, steps: [jog] }] }, 'en').description).toBe(
      'Recover 90 s · no faster than 6:40 /km',
    );
  });

  it('has the planned effort in place of a heart rate zone', () => {
    expect(languages.map((l) => wordsOf(timed, l).description)).toEqual([
      'Run 45 min · Easy',
      'Futás 45 perc · Könnyű',
      'Laufen 45 min · Locker',
    ]);
  });

  it('says that a warm-up is walked', () => {
    const walked = { ...timed, warmup: step('walk', { seconds: 300 }, { hrZone: 1, effort: 1 }) };
    expect(languages.map((l) => wordsOf(walked, l).description?.split('\n')[0])).toEqual([
      'Warm-up: Walk 5 min · Recovery',
      'Bemelegítés: Séta 5 perc · Regeneráló',
      'Einlaufen: Gehen 5 min · Regeneration',
    ]);
  });

  it('names the distance of a time trial as a race', () => {
    const trial: RunSession = {
      ...easy,
      templateId: 'time-trial-5k',
      nameId: 'time-trial-5k',
      blocks: [{ repeat: 1, steps: [step('run', { metres: 5000 }, { effort: 5 })] }],
    };
    expect(wordsOf(trial, 'en', { unit: 'mi' }).description).toBe('Run 5K · Hard');
  });

  it('is left out for the other kinds of session', () => {
    for (const session of [race, tuneUp, strength, hike]) {
      expect(wordsOf(session, 'en')).not.toHaveProperty('description');
    }
  });
});

describe.each(languages)('the entries of whole plans: %s', (language) => {
  const text = textFor(language);
  const words = Object.values(RUNNERS).flatMap((request) => {
    const chain = rebuildNext(newChainState(generatePlan(request), 'p1'), 'km');
    return calendarEntries({ ...emptyDocument, chain, unit: 'km' }).map((entry) => ({
      kind: entry.session.kind,
      ...calendarWords(entry, 'km', text),
    }));
  });
  const runs = words.filter(({ kind }) => kind === 'run');

  it('describe every run', () => {
    expect(runs).not.toEqual([]);
    expect(runs.filter(({ description }) => !description)).toEqual([]);
  });

  it('never say a heart rate or its zone', () => {
    const zones = ([1, 2, 3, 4, 5] as const).flatMap((zone) => [
      text.plan.session.hrZone(zone),
      text.plan.details.hrZone(zone),
    ]);
    const said = words.map(({ title, description }) => `${title}\n${description ?? ''}`);
    expect(said.filter((s) => ['bpm', ...zones].some((hidden) => s.includes(hidden)))).toEqual([]);
  });
});
