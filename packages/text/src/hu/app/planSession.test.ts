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
import { hungarianFormat } from '../format.js';
import { sessionText } from './planSession.js';

const f = hungarianFormat();
const words = sessionText(f);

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
    ['a run with a distance', run, '400 m-es ismétlések, 8 km', '400 m-es ismétlések\n8 km'],
    ['a run by time', timed, '400 m-es ismétlések, 45 perc', '400 m-es ismétlések\n45 perc'],
    ['a race without a name', race, '10 km-es verseny', '10 km-es verseny'],
    ['a race with one', { ...race, name: 'Wien' }, 'Wien, 10 km', 'Wien\n10 km'],
    ['a tune-up', tuneUp, 'Parkrun, 5 km', 'Parkrun\n5 km'],
    ['strength', strength, 'Erősítés, 45 perc', 'Erősítés\n45 perc'],
    ['an activity', hike, 'Túra, 3 óra', 'Túra\n3 óra'],
  ])('%s', (_kind, session, line, title) => {
    expect(words.nameAndSize(session, 'km')).toBe(line);
    expect(words.title(session, 'km')).toBe(title);
  });

  it('has what was run in place of what was planned', () => {
    expect(words.title(run, 'km', 8120)).toBe('400 m-es ismétlések\n8,12 km');
    expect(words.title(run, 'mi', 8120)).toBe('400 m-es ismétlések\n5,05 mi');
  });

  it('gives a race distance in miles', () => {
    expect(words.nameAndSize(tuneUp, 'mi')).toBe('Parkrun, 5 km');
    expect(words.size({ ...tuneUp, distanceM: MILE_M * 4 }, 'mi')).toBe('4 mi');
  });

  it('keeps numbers on one line with their units', () => {
    expect(words.nameAndSize(run, 'km', { unbroken: true })).toBe(
      '400\u00a0m-es ismétlések, 8\u00a0km',
    );
    expect(words.size(strength, 'km', { unbroken: true })).toBe('45\u00a0perc');
  });
});

describe('titleHasLength', () => {
  it.each<[string, RaceSession | TuneUpSession, km: boolean, mi: boolean]>([
    ['10 km-es verseny', race, true, false],
    ['Félmaraton', { ...race, distanceM: 21_098 }, false, false],
    ['15 km-es verseny', { ...race, distanceM: 15_000 }, true, true],
    ['Wien', { ...race, name: 'Wien' }, true, false],
    ['Felkészülési 10 km', { ...tuneUp, distanceM: 10_000 }, true, false],
  ])('%s', (_name, session, km, mi) => {
    for (const [unit, has] of [
      ['km', km],
      ['mi', mi],
    ] as const) {
      expect(words.titleHasLength(session, unit)).toBe(has);
      expect(words.title(session, unit).includes(f.distance(session.distanceM, unit))).toBe(has);
    }
  });
});

describe('notes', () => {
  it('says what a strength session and a tune-up are', () => {
    expect(words.note(strength)).toBe('Alsótest, közepes');
    expect(words.note({ ...strength, type: 'upper', intensity: 'light' })).toBe(
      'Felsőtest, könnyű',
    );
    expect(words.note({ ...strength, type: 'full', intensity: 'heavy' })).toBe(
      'Teljes test, nehéz',
    );
    expect(words.note({ ...strength, type: 'core' })).toBe('Törzs, közepes');
    expect(words.note(tuneUp)).toBe('Felkészülési verseny · Becsült idő: 22:30');
    expect(words.note({ ...tuneUp, goal: true })).toBe('Felkészülési verseny · Célidő: 22:30');
  });

  it.each([
    ['done', undefined, 'Teljesítve'],
    ['done', 1, 'Teljesítve · könnyű'],
    ['done', 2, 'Teljesítve · könnyű'],
    ['done', 3, 'Teljesítve · közepes'],
    ['done', 4, 'Teljesítve · kemény'],
    ['done', 5, 'Teljesítve · kemény'],
    ['today', undefined, 'Betervezve'],
    ['upcoming', 1, 'Betervezve · könnyű'],
    ['upcoming', 2, 'Betervezve · könnyű'],
    ['today', 3, 'Betervezve · közepes'],
    ['today', 4, 'Betervezve · kemény'],
    ['today', 5, 'Betervezve · kemény'],
    ['past', undefined, undefined],
    ['past', 1, 'Könnyű'],
    ['past', 2, 'Könnyű'],
    ['past', 3, 'Közepes'],
    ['past', 4, 'Kemény'],
    ['past', 5, 'Kemény'],
  ] as const)('an activity that is %s with effort %s: %s', (state, effort, said) => {
    expect(words.activityNote(state, effort)).toBe(said);
  });

  it('says which activity a run was changed for', () => {
    expect(words.forActivity({ code: 'MOVED_FOR_ACTIVITY', type: 'hike' })).toBe(
      'Áthelyezve a túra miatt',
    );
    expect(words.forActivity({ code: 'SHORTENED_FOR_ACTIVITY', type: 'swim' })).toBe(
      'Lerövidítve az úszás miatt',
    );
  });

  it('names the state of a session', () => {
    expect(words.state).toEqual({
      done: 'Teljesítve',
      skipped: 'Kihagyva',
      waiting: 'Rögzítve',
      missed: 'Elmaradt',
    });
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
      'november 26., csütörtök, 400 m-es ismétlések 8 km, teljesítve, Erősítés 45 perc',
    );
    expect(words.dayLabel(run.date, 'outsidePlan', [], 'km')).toBe(
      'november 26., csütörtök, a terven kívül',
    );
    expect(words.dayLabel(run.date, 'rest', [walk, yoga], 'km')).toBe(
      'november 26., csütörtök, pihenőnap, Séta 8,02 km, Jóga 45 perc',
    );
  });

  it.each([
    ['done', ', teljesítve'],
    ['skipped', ', kihagyva'],
    ['waiting', ', rögzítve'],
    ['missed', ', elmaradt'],
    ['past', ''],
    ['today', ', betervezve'],
    ['upcoming', ', betervezve'],
  ] as const)('says that a session is %s', (state, said) => {
    expect(words.rowLabel({ session: run, state }, undefined, [], 'km')).toBe(
      `november 26., csütörtök, 400 m-es ismétlések, 8 km${said}`,
    );
  });

  it('says the start time of a session after its size', () => {
    const timed = { session: run, state: 'today', startTime: '18:00' } as const;
    expect(words.dayLabel(run.date, [timed, { session: strength, state: 'today' }], [], 'km')).toBe(
      'november 26., csütörtök, 400 m-es ismétlések 8 km, 18:00, betervezve, Erősítés 45 perc, betervezve',
    );
    expect(words.rowLabel(timed, undefined, [], 'km')).toBe(
      'november 26., csütörtök, 400 m-es ismétlések, 8 km, 18:00, betervezve',
    );
  });

  it('has the note of a session before its size', () => {
    const label = (session: Session) =>
      words.rowLabel({ session, state: 'today' }, undefined, [], 'km');
    expect(label(tuneUp)).toBe(
      'november 26., csütörtök, Parkrun, Felkészülési verseny · Becsült idő: 22:30, 5 km, betervezve',
    );
    expect(label(strength)).toBe(
      'november 26., csütörtök, Erősítés, alsótest, közepes, 45 perc, betervezve',
    );
    expect(label({ ...strength, type: 'upper' })).toContain(', felsőtest, közepes, ');
    expect(label({ ...strength, type: 'full' })).toContain(', teljes test, közepes, ');
    expect(label({ ...strength, type: 'core' })).toContain(', törzs, közepes, ');
    expect(label({ ...hike, effort: 5 })).toBe(
      'november 26., csütörtök, Túra, Betervezve · kemény, 3 óra',
    );
  });

  it('describes the drawing of a session', () => {
    expect(words.effortShape([2])).toBe('Az edzés intenzitása: könnyű');
    expect(words.effortShape([1, 2, 3, 4, 5])).toBe(
      'Az edzés intenzitása: regeneráló, könnyű, közepes, küszöb, kemény',
    );
    expect(words.strengthShape).toBe('Erősítés');
  });
});

describe("a session's panel and page", () => {
  it('says what the plan holds for today', () => {
    expect(words.planSays).toEqual({
      effort: {
        1: 'Plan says: regeneráló',
        2: 'Plan says: könnyű',
        3: 'Plan says: közepes',
        4: 'Plan says: küszöb',
        5: 'Plan says: kemény',
      },
      race: 'Plan says: verseny',
      tuneUp: 'Plan says: felkészülési verseny',
      strength: 'Plan says: erősítés',
      rest: 'Plan says:',
    });
  });

  it('has its labels', () => {
    expect(words.kicker).toEqual({
      race: 'Verseny',
      raceDay: 'A verseny napja',
      tuneUp: 'Felkészülési verseny',
      strength: 'Erősítés',
      activity: 'Betervezett tevékenység',
      activityDone: 'Betervezett tevékenység · teljesítve',
    });
    expect(words.strengthTitle).toEqual({
      lower: 'Alsótest',
      upper: 'Felsőtest',
      full: 'Teljes test',
      core: 'Törzs',
    });
    expect(words.figure).toEqual({
      time: 'Idő',
      pace: 'Tempó',
      heartRate: 'Pulzus',
      distance: 'Táv',
      effort: 'Intenzitás',
      goal: 'Célidő',
      fitnessToday: 'Mostani edzettség',
      estimatedFinish: 'Becsült idő',
    });
    expect(words.activityEffort).toEqual({
      1: 'Könnyű',
      2: 'Könnyű',
      3: 'Közepes',
      4: 'Kemény',
      5: 'Kemény',
    });
    const { result, ...page } = words.page;
    expect(page).toEqual({
      more: 'Továbbiak',
      whereYouRun: 'Hol futsz',
      where: { outdoor: 'Szabadban', treadmill: 'Futópadon' },
      steps: 'Az edzés lépései',
      why: 'Miért ez az edzés?',
      editLog: 'Módosítás',
      viewRun: 'Futás megtekintése',
      addResult: 'Eredmény megadása',
      editResult: 'Módosítás',
      removeActivityNote: 'A miatta áthelyezett futások az új napjukon maradnak',
      notInPastPlan: 'Ez az edzés nincs ebben a tervben.',
      notInPlan: 'Ez az edzés nincs a mostani tervben.',
    });
    expect(result(2980)).toBe('Az eredményed: 49:40');
    const { logRun, addSpeeds, howDidItFeel, linkRun, strengthWarmUp } = words;
    expect([logRun, addSpeeds, howDidItFeel, linkRun, strengthWarmUp]).toEqual([
      'Futás naplózása',
      'Futópados sebességek megadása',
      'Milyen volt?',
      'Futás összekapcsolása',
      'Bemelegítés: 5 perc könnyű kardió és láblendítés.',
    ]);
  });

  it('has the length of a strength session, a target and a zone', () => {
    expect(words.strengthLength(strength)).toBe('45 perc, közepes');
    expect(words.tuneUpTarget(tuneUp)).toEqual([
      { text: 'Becsült idő', num: false },
      { text: '22:30', num: true },
    ]);
    expect(words.tuneUpTarget({ ...tuneUp, goal: true })).toEqual([
      { text: 'Célidő', num: false },
      { text: '22:30', num: true },
    ]);
    expect(words.hrZone(2)).toBe('2. pulzuszóna');
  });

  it('counts', () => {
    expect([2, 5, 10].map(words.times)).toEqual(['2 ismétlés', '5 ismétlés', '10 ismétlés']);
    expect([1, 2].map(words.runsOnDay)).toEqual(['1 futás ezen a napon', '2 futás ezen a napon']);
  });

  it('writes an exercise', () => {
    const squat = { exerciseId: 'split-squat', sets: 4, reps: 8 } as const;
    expect(words.strengthItem(squat)).toBe('Kitörés helyben 4 × 8');
    expect(words.strengthItem({ exerciseId: 'plank', sets: 3, seconds: 40 })).toBe(
      'Plank 3 × 40 mp',
    );
    expect(words.strengthItem({ ...squat, perSide: true }, { unbroken: true })).toBe(
      'Kitörés helyben 4\u00a0×\u00a08 oldalanként',
    );
  });

  it.each<[Partial<SessionLog>, string]>([
    [{ status: 'done' }, 'Teljesítve'],
    [{ status: 'done', where: 'outdoors' }, 'Teljesítve · szabadban'],
    [{ status: 'done', where: 'treadmill', effort: 4 }, 'Teljesítve · futópadon · 4-es intenzitás'],
    [{ status: 'done', effort: 1 }, 'Teljesítve · 1-es intenzitás'],
    [{ status: 'done', effort: 5 }, 'Teljesítve · 5-ös intenzitás'],
    [{ status: 'done', effort: 10 }, 'Teljesítve · 10-es intenzitás'],
    [{ status: 'skipped' }, 'Kihagyva'],
    [{ status: 'skipped', skipReason: 'ill' }, 'Kihagyva · betegség'],
    [{ status: 'skipped', skipReason: 'injured' }, 'Kihagyva · sérülés'],
    [{ status: 'skipped', skipReason: 'noTime' }, 'Kihagyva · időhiány'],
    [{ status: 'skipped', skipReason: 'tiredOrSore' }, 'Kihagyva · fáradtság, izomláz'],
    [{ status: 'skipped', skipReason: 'other' }, 'Kihagyva · egyéb'],
  ])('writes the log %o', (log, said) => {
    expect(words.log({ sessionId: run.id, date: run.date, status: 'done', ...log })).toBe(said);
  });
});
