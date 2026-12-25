import { MILE_M } from '@plansays/engine';
import type {
  ActivitySession,
  RaceSession,
  RunSession,
  Session,
  SessionLog,
  StrengthSession,
  TuneUpSession,
} from '@plansays/engine';
import { textFor } from '../../text.js';

const { session: words } = textFor('en').plan;

const timed: RunSession = {
  kind: 'run',
  id: '2026-11-26-run-1',
  date: '2026-11-26',
  templateId: 'reps-400',
  nameId: 'reps-400',
  purpose: 'speed',
  quality: true,
  effort: 5,
  why: [],
  estimatedDurationS: 2700,
  blocks: [],
};
const run: RunSession = { ...timed, estimatedDistanceM: 8000 };
const race: RaceSession = {
  kind: 'race',
  id: '2026-11-26-race-1',
  date: '2026-11-26',
  distanceM: 10_000,
  targetTimeS: 2980,
  effort: 5,
  why: [],
};
const tuneUp: TuneUpSession = {
  kind: 'tuneUp',
  id: '2026-11-26-tuneup-1',
  date: '2026-11-26',
  name: 'Parkrun',
  distanceM: 5000,
  targetTimeS: 1350,
  goal: false,
  effort: 5,
  why: [],
};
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
  id: '2026-11-26-activity-1',
  date: '2026-11-26',
  type: 'hike',
  minutes: 180,
  why: [],
};

describe('the name and size of a session', () => {
  it.each<[string, Session, string, string]>([
    ['a run with a distance', run, '400 m reps, 8 km', '400 m reps\n8 km'],
    ['a run by time', timed, '400 m reps, 45 min', '400 m reps\n45 min'],
    ['a race without a name', race, '10K race', '10K race'],
    ['a race with one', { ...race, name: 'City run' }, 'City run, 10 km', 'City run\n10 km'],
    ['a tune-up', tuneUp, 'Parkrun, 5 km', 'Parkrun\n5 km'],
    ['strength', strength, 'Strength, 45 min', 'Strength\n45 min'],
    ['an activity', hike, 'Hike, 3 h', 'Hike\n3 h'],
  ])('%s', (_kind, session, line, title) => {
    expect(words.nameAndSize(session, 'km')).toBe(line);
    expect(words.title(session, 'km')).toBe(title);
  });

  it('has what was run in place of what was planned', () => {
    expect(words.title(run, 'km', 8120)).toBe('400 m reps\n8.12 km');
    expect(words.title(run, 'mi', 8120)).toBe('400 m reps\n5.05 mi');
  });

  it('names a standard race distance in miles', () => {
    expect(words.nameAndSize(tuneUp, 'mi')).toBe('Parkrun, 5K');
    expect(words.size({ ...tuneUp, distanceM: MILE_M * 4 }, 'mi')).toBe('4 mi');
  });

  it('keeps numbers on one line with their units', () => {
    expect(words.nameAndSize(run, 'km', { unbroken: true })).toBe('400\u00a0m reps, 8\u00a0km');
    expect(words.size(strength, 'km', { unbroken: true })).toBe('45\u00a0min');
  });
});

describe('titleHasLength', () => {
  it.each<[string, RaceSession | TuneUpSession, km: boolean, mi: boolean]>([
    ['10K race', race, false, false],
    ['Half marathon, typed to the metre', { ...race, distanceM: 21_098 }, false, false],
    ['15 km race', { ...race, distanceM: 15_000 }, true, true],
    ['City run', { ...race, name: 'City run' }, true, false],
    ['City run of 15 km', { ...race, name: 'City run', distanceM: 15_000 }, true, true],
    ['tune-up 10K', { ...tuneUp, distanceM: 10_000 }, true, false],
    ['tune-up of 15 km', { ...tuneUp, distanceM: 15_000 }, true, true],
  ])('%s', (_name, session, km, mi) => {
    for (const [unit, has] of [
      ['km', km],
      ['mi', mi],
    ] as const) {
      expect(words.titleHasLength(session, unit)).toBe(has);
      const length = textFor('en').format.distance(session.distanceM, unit);
      expect(words.title(session, unit).includes(length)).toBe(has);
    }
  });
});

describe('notes', () => {
  it('says what a strength session and a tune-up are', () => {
    expect(words.note(strength)).toBe('Lower body, moderate');
    expect(words.note({ ...strength, type: 'upper', intensity: 'light' })).toBe(
      'Upper body, light',
    );
    expect(words.note({ ...strength, type: 'full', intensity: 'heavy' })).toBe('Full body, heavy');
    expect(words.note({ ...strength, type: 'core' })).toBe('Core, moderate');
    expect(words.note(tuneUp)).toBe('Tune-up · Predicted 22:30');
    expect(words.note({ ...tuneUp, goal: true })).toBe('Tune-up · Goal 22:30');
  });

  it('is left out for a run, a race and an activity', () => {
    expect([run, race, hike].map(words.note)).toEqual([undefined, undefined, undefined]);
  });

  it.each([
    ['done', undefined, 'Done'],
    ['done', 1, 'Done · easy'],
    ['done', 2, 'Done · easy'],
    ['done', 3, 'Done · moderate'],
    ['done', 4, 'Done · hard'],
    ['done', 5, 'Done · hard'],
    ['today', undefined, 'Planned'],
    ['upcoming', 1, 'Planned · easy'],
    ['upcoming', 2, 'Planned · easy'],
    ['today', 3, 'Planned · moderate'],
    ['today', 4, 'Planned · hard'],
    ['today', 5, 'Planned · hard'],
    ['past', undefined, undefined],
    ['past', 2, 'Easy'],
    ['past', 3, 'Moderate'],
    ['past', 5, 'Hard'],
  ] as const)('an activity that is %s with effort %s: %s', (state, effort, said) => {
    expect(words.activityNote(state, effort)).toBe(said);
  });

  it('says which activity a run was changed for', () => {
    expect(words.forActivity({ code: 'MOVED_FOR_ACTIVITY', type: 'hike' })).toBe(
      'Moved for your hike',
    );
    expect(words.forActivity({ code: 'SHORTENED_FOR_ACTIVITY', type: 'cycle' })).toBe(
      'Shortened for your ride',
    );
  });
});

describe('labels for screen readers', () => {
  const walk = { type: 'walk', amount: { metres: 8020 } } as const;
  const yoga = { type: 'yoga', amount: { seconds: 2700 } } as const;

  it('names a day with its sessions and logged activities', () => {
    const day = [
      { session: run, state: 'done' },
      { session: strength, state: 'past' },
    ] as const;
    expect(words.dayLabel(run.date, day, [], 'km')).toBe(
      'Thursday 26 November, 400 m reps 8 km, done, Strength 45 min',
    );
    expect(words.dayLabel(run.date, 'rest', [], 'km')).toBe('Thursday 26 November, rest');
    expect(words.dayLabel(run.date, 'outsidePlan', [], 'km')).toBe(
      'Thursday 26 November, outside this plan',
    );
    expect(words.dayLabel(run.date, 'rest', [walk, yoga], 'km')).toBe(
      'Thursday 26 November, rest, Walk 8.02 km, Yoga 45 min',
    );
  });

  it.each([
    ['done', ', done'],
    ['skipped', ', skipped'],
    ['waiting', ', recorded'],
    ['missed', ', missed'],
    ['past', ''],
    ['today', ', planned'],
    ['upcoming', ', planned'],
  ] as const)('says that a session is %s', (state, said) => {
    expect(words.rowLabel({ session: run, state }, undefined, [], 'km')).toBe(
      `Thursday 26 November, 400 m reps, 8 km${said}`,
    );
  });

  it('says the start time of a session after its size', () => {
    const timed = { session: run, state: 'today', startTime: '18:00' } as const;
    expect(words.dayLabel(run.date, [timed, { session: strength, state: 'today' }], [], 'km')).toBe(
      'Thursday 26 November, 400 m reps 8 km, 18:00, planned, Strength 45 min, planned',
    );
    expect(words.rowLabel(timed, undefined, [], 'km')).toBe(
      'Thursday 26 November, 400 m reps, 8 km, 18:00, planned',
    );
  });

  it('has the note of a session before its size', () => {
    const label = (session: Session) =>
      words.rowLabel({ session, state: 'today' }, undefined, [], 'km');
    expect(label(race)).toBe('Thursday 26 November, 10K race, 10 km, planned');
    expect(label(tuneUp)).toBe(
      'Thursday 26 November, Parkrun, Tune-up · Predicted 22:30, 5 km, planned',
    );
    expect(label(strength)).toBe(
      'Thursday 26 November, Strength, lower body, moderate, 45 min, planned',
    );
    expect(label({ ...hike, effort: 5 })).toBe('Thursday 26 November, Hike, Planned · hard, 3 h');
    expect(words.rowLabel({ session: hike, state: 'past' }, undefined, [], 'km')).toBe(
      'Thursday 26 November, Hike, 3 h',
    );
    expect(
      words.rowLabel(
        { session: run, state: 'today' },
        { code: 'MOVED_FOR_ACTIVITY', type: 'hike' },
        [walk],
        'km',
      ),
    ).toBe('Thursday 26 November, 400 m reps, Moved for your hike, 8 km, planned, Walk 8.02 km');
  });

  it('says how hard the parts of a session are', () => {
    expect(words.effortShape([2])).toBe('Effort shape: easy');
    expect(words.effortShape([1, 2, 3, 4, 5])).toBe(
      'Effort shape: recovery, easy, steady, threshold, hard',
    );
  });
});

describe("a session's panel and page", () => {
  it('has the length of a strength session, a target and a result', () => {
    expect(words.strengthLength(strength)).toBe('45 min, moderate');
    expect(words.tuneUpTarget(tuneUp)).toEqual([
      { text: 'Predicted', num: false },
      { text: '22:30', num: true },
    ]);
    expect(words.tuneUpTarget({ ...tuneUp, goal: true })).toEqual([
      { text: 'Goal', num: false },
      { text: '22:30', num: true },
    ]);
    expect(words.page.result(2980)).toBe('Your result: 49:40');
    expect(words.hrZone(2)).toBe('HR zone 2');
  });

  it('says what the plan holds for today', () => {
    expect(words.planSays).toEqual({
      effort: {
        1: 'Plan says recovery',
        2: 'Plan says easy',
        3: 'Plan says steady',
        4: 'Plan says threshold',
        5: 'Plan says hard',
      },
      race: 'Plan says race',
      tuneUp: 'Plan says tune-up',
      strength: 'Plan says strength',
      rest: 'Plan says',
    });
  });

  it('counts', () => {
    expect([1, 2, 6].map(words.times)).toEqual(['1 time', '2 times', '6 times']);
    expect([1, 2].map(words.runsOnDay)).toEqual(['1 run on this day', '2 runs on this day']);
  });

  it('writes an exercise', () => {
    const squat = { exerciseId: 'split-squat', sets: 4, reps: 8 } as const;
    expect(words.strengthItem(squat)).toBe('Split squat 4 × 8');
    expect(words.strengthItem({ ...squat, perSide: true })).toBe('Split squat 4 × 8 each side');
    expect(words.strengthItem({ exerciseId: 'plank', sets: 3, seconds: 40 })).toBe(
      'Plank 3 × 40 s',
    );
    expect(words.strengthItem({ ...squat, perSide: true }, { unbroken: true })).toBe(
      'Split squat 4\u00a0×\u00a08 each side',
    );
  });

  it.each<[Partial<SessionLog>, string]>([
    [{ status: 'done' }, 'Done'],
    [{ status: 'done', where: 'outdoors' }, 'Done · outdoors'],
    [{ status: 'done', where: 'treadmill', effort: 4 }, 'Done · treadmill · effort 4'],
    [{ status: 'done', effort: 10 }, 'Done · effort 10'],
    [{ status: 'skipped' }, 'Skipped'],
    [{ status: 'skipped', skipReason: 'tiredOrSore' }, 'Skipped · tired or sore'],
    [{ status: 'skipped', skipReason: 'noTime' }, 'Skipped · no time'],
  ])('writes the log %o', (log, said) => {
    expect(words.log({ sessionId: run.id, date: run.date, status: 'done', ...log })).toBe(said);
  });
});
