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

const {
  format: f,
  plan: { session: words },
} = textFor('de');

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
    ['a run with a distance', run, '400er-Wiederholungen, 8 km', '400er-Wiederholungen\n8 km'],
    ['a run by time', timed, '400er-Wiederholungen, 45 min', '400er-Wiederholungen\n45 min'],
    ['a race without a name', race, 'Wettkampf über 10 km', 'Wettkampf über 10 km'],
    ['a race with one', { ...race, name: 'Wien' }, 'Wien, 10 km', 'Wien\n10 km'],
    ['a tune-up', tuneUp, 'Parkrun, 5 km', 'Parkrun\n5 km'],
    ['strength', strength, 'Krafttraining, 45 min', 'Krafttraining\n45 min'],
    ['an activity', hike, 'Wanderung, 3 h', 'Wanderung\n3 h'],
  ])('%s', (_kind, session, line, title) => {
    expect(words.nameAndSize(session, 'km')).toBe(line);
    expect(words.title(session, 'km')).toBe(title);
  });

  it('has what was run in place of what was planned', () => {
    expect(words.title(run, 'km', 8120)).toBe('400er-Wiederholungen\n8,12 km');
    expect(words.title(run, 'mi', 8120)).toBe('400er-Wiederholungen\n5,05 mi');
  });

  it('gives a race distance in miles', () => {
    expect(words.nameAndSize(tuneUp, 'mi')).toBe('Parkrun, 5 km');
    expect(words.size({ ...tuneUp, distanceM: MILE_M * 4 }, 'mi')).toBe('4 mi');
  });

  it('keeps numbers on one line with their units', () => {
    expect(words.nameAndSize(run, 'km', { unbroken: true })).toBe(
      '400er-Wiederholungen, 8\u00a0km',
    );
    expect(words.nameAndSize(race, 'km', { unbroken: true })).toBe('Wettkampf über 10\u00a0km');
    expect(words.size(strength, 'km', { unbroken: true })).toBe('45\u00a0min');
  });
});

describe('titleHasLength', () => {
  it.each<[string, RaceSession | TuneUpSession, km: boolean, mi: boolean]>([
    ['Wettkampf über 10 km', race, true, false],
    ['Halbmarathon', { ...race, distanceM: 21_098 }, false, false],
    ['Wettkampf über 15 km', { ...race, distanceM: 15_000 }, true, true],
    ['Wien', { ...race, name: 'Wien' }, true, false],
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
    expect(words.note(strength)).toBe('Unterkörper, moderat');
    expect(words.note({ ...strength, type: 'upper', intensity: 'light' })).toBe(
      'Oberkörper, leicht',
    );
    expect(words.note({ ...strength, type: 'full', intensity: 'heavy' })).toBe(
      'Ganzkörper, schwer',
    );
    expect(words.note({ ...strength, type: 'core' })).toBe('Rumpf, moderat');
    expect(words.note(tuneUp)).toBe('Testwettkampf · Prognose 22:30');
    expect(words.note({ ...tuneUp, goal: true })).toBe('Testwettkampf · Ziel 22:30');
  });

  it.each([
    ['done', undefined, 'Erledigt'],
    ['done', 1, 'Erledigt · locker'],
    ['done', 2, 'Erledigt · locker'],
    ['done', 3, 'Erledigt · moderat'],
    ['done', 4, 'Erledigt · hart'],
    ['done', 5, 'Erledigt · hart'],
    ['today', undefined, 'Geplant'],
    ['upcoming', 1, 'Geplant · locker'],
    ['upcoming', 2, 'Geplant · locker'],
    ['today', 3, 'Geplant · moderat'],
    ['today', 4, 'Geplant · hart'],
    ['today', 5, 'Geplant · hart'],
    ['past', undefined, undefined],
    ['past', 1, 'Locker'],
    ['past', 2, 'Locker'],
    ['past', 3, 'Moderat'],
    ['past', 4, 'Hart'],
    ['past', 5, 'Hart'],
  ] as const)('an activity that is %s with effort %s: %s', (state, effort, said) => {
    expect(words.activityNote(state, effort)).toBe(said);
  });

  it.each([
    ['MOVED_FOR_ACTIVITY', 'hike', 'Verschoben für deine Wanderung'],
    ['MOVED_FOR_ACTIVITY', 'walk', 'Verschoben für deinen Spaziergang'],
    ['SHORTENED_FOR_ACTIVITY', 'swim', 'Gekürzt für deine Schwimmeinheit'],
    ['SHORTENED_FOR_ACTIVITY', 'strength', 'Gekürzt für dein Krafttraining'],
  ] as const)('says which activity a run was changed for: %s, %s', (code, type, said) => {
    expect(words.forActivity({ code, type })).toBe(said);
  });

  it('names the state of a session', () => {
    expect(words.state).toEqual({
      done: 'Erledigt',
      skipped: 'Ausgelassen',
      waiting: 'Aufgezeichnet',
      missed: 'Verpasst',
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
      'Donnerstag, 26. November, 400er-Wiederholungen 8 km, erledigt, Krafttraining 45 min',
    );
    expect(words.dayLabel(run.date, 'outsidePlan', [], 'km')).toBe(
      'Donnerstag, 26. November, außerhalb dieses Plans',
    );
    expect(words.dayLabel(run.date, 'rest', [walk, yoga], 'km')).toBe(
      'Donnerstag, 26. November, Ruhetag, Spaziergang 8,02 km, Yoga 45 min',
    );
  });

  it.each([
    ['done', ', erledigt'],
    ['skipped', ', ausgelassen'],
    ['waiting', ', aufgezeichnet'],
    ['missed', ', verpasst'],
    ['past', ''],
    ['today', ', geplant'],
    ['upcoming', ', geplant'],
  ] as const)('says that a session is %s', (state, said) => {
    expect(words.rowLabel({ session: run, state }, undefined, [], 'km')).toBe(
      `Donnerstag, 26. November, 400er-Wiederholungen, 8 km${said}`,
    );
  });

  it('says the start time of a session after its size', () => {
    const timed = { session: run, state: 'today', startTime: '18:00' } as const;
    expect(words.dayLabel(run.date, [timed, { session: strength, state: 'today' }], [], 'km')).toBe(
      'Donnerstag, 26. November, 400er-Wiederholungen 8 km, 18:00, geplant, Krafttraining 45 min, geplant',
    );
    expect(words.rowLabel(timed, undefined, [], 'km')).toBe(
      'Donnerstag, 26. November, 400er-Wiederholungen, 8 km, 18:00, geplant',
    );
  });

  it('has the note of a session before its size', () => {
    const label = (session: Session) =>
      words.rowLabel({ session, state: 'today' }, undefined, [], 'km');
    expect(label(tuneUp)).toBe(
      'Donnerstag, 26. November, Parkrun, Testwettkampf · Prognose 22:30, 5 km, geplant',
    );
    expect(label(strength)).toBe(
      'Donnerstag, 26. November, Krafttraining, Unterkörper, moderat, 45 min, geplant',
    );
    expect(label({ ...hike, effort: 5 })).toBe(
      'Donnerstag, 26. November, Wanderung, Geplant · hart, 3 h',
    );
  });

  it('describes the drawing of a session', () => {
    expect(words.effortShape([2])).toBe('Verlauf der Intensität: locker');
    expect(words.effortShape([1, 2, 3, 4, 5])).toBe(
      'Verlauf der Intensität: Regeneration, locker, moderat, Schwelle, hart',
    );
    expect(words.strengthShape).toBe('Krafteinheit');
  });
});

describe("a session's panel and page", () => {
  it('says what the plan holds for today', () => {
    expect(words.planSays).toEqual({
      effort: {
        1: 'Plan says: Regeneration',
        2: 'Plan says: locker',
        3: 'Plan says: moderat',
        4: 'Plan says: Schwelle',
        5: 'Plan says: hart',
      },
      race: 'Plan says: Wettkampf',
      tuneUp: 'Plan says: Testwettkampf',
      strength: 'Plan says: Krafttraining',
      rest: 'Plan says:',
    });
  });

  it('has its labels', () => {
    expect(words.kicker).toEqual({
      race: 'Wettkampf',
      raceDay: 'Wettkampftag',
      tuneUp: 'Testwettkampf',
      strength: 'Krafttraining',
      activity: 'Geplante Aktivität',
      activityDone: 'Geplante Aktivität · erledigt',
    });
    expect(words.strengthTitle).toEqual({
      lower: 'Unterkörper',
      upper: 'Oberkörper',
      full: 'Ganzkörper',
      core: 'Rumpf',
    });
    expect(words.figure).toEqual({
      time: 'Zeit',
      pace: 'Pace',
      heartRate: 'Puls',
      distance: 'Distanz',
      effort: 'Intensität',
      goal: 'Ziel',
      fitnessToday: 'Aktuelle Form',
      estimatedFinish: 'Prognose',
    });
    expect(words.activityEffort).toEqual({
      1: 'Locker',
      2: 'Locker',
      3: 'Moderat',
      4: 'Hart',
      5: 'Hart',
    });
    const { result, ...page } = words.page;
    expect(page).toEqual({
      more: 'Mehr',
      whereYouRun: 'Wo du läufst',
      where: { outdoor: 'Draußen', treadmill: 'Laufband' },
      steps: 'Ablauf',
      why: 'Warum diese Einheit',
      editLog: 'Bearbeiten',
      viewRun: 'Lauf ansehen',
      addResult: 'Ergebnis eintragen',
      editResult: 'Ergebnis bearbeiten',
      removeActivityNote: 'Dafür verschobene Läufe bleiben, wo sie sind',
      notInPastPlan: 'Diese Einheit ist nicht in diesem Plan.',
      notInPlan: 'Diese Einheit ist nicht im aktuellen Plan.',
    });
    expect(result(2980)).toBe('Dein Ergebnis: 49:40');
    const { logRun, addSpeeds, howDidItFeel, linkRun, strengthWarmUp } = words;
    expect([logRun, addSpeeds, howDidItFeel, linkRun, strengthWarmUp]).toEqual([
      'Lauf eintragen',
      'Geschwindigkeiten vom Laufband eintragen',
      'Wie hat es sich angefühlt?',
      'Lauf verknüpfen',
      'Aufwärmen: 5 min lockeres Cardio und Beinschwünge.',
    ]);
  });

  it('has the length of a strength session, a target and a zone', () => {
    expect(words.strengthLength(strength)).toBe('45 min, moderat');
    expect(words.tuneUpTarget(tuneUp)).toEqual([
      { text: 'Prognose', num: false },
      { text: '22:30', num: true },
    ]);
    expect(words.tuneUpTarget({ ...tuneUp, goal: true })).toEqual([
      { text: 'Ziel', num: false },
      { text: '22:30', num: true },
    ]);
    expect(words.hrZone(2)).toBe('Pulszone 2');
  });

  it('counts', () => {
    expect([1, 2, 5, 10].map(words.times)).toEqual(['1-mal', '2-mal', '5-mal', '10-mal']);
    expect([1, 2, 5, 10].map(words.runsOnDay)).toEqual([
      '1 Lauf an diesem Tag',
      '2 Läufe an diesem Tag',
      '5 Läufe an diesem Tag',
      '10 Läufe an diesem Tag',
    ]);
  });

  it('writes an exercise', () => {
    expect(words.strengthItem({ exerciseId: 'plank', sets: 3, seconds: 40 })).toBe(
      'Unterarmstütz 3 × 40 s',
    );
    expect(
      words.strengthItem(
        { exerciseId: 'plank', sets: 4, reps: 8, perSide: true },
        { unbroken: true },
      ),
    ).toBe('Unterarmstütz 4\u00a0×\u00a08 pro Seite');
  });

  it.each<[Partial<SessionLog>, string]>([
    [{ status: 'done' }, 'Erledigt'],
    [{ status: 'done', where: 'outdoors' }, 'Erledigt · draußen'],
    [
      { status: 'done', where: 'treadmill', effort: 4 },
      'Erledigt · auf dem Laufband · Anstrengung 4',
    ],
    [{ status: 'done', effort: 10 }, 'Erledigt · Anstrengung 10'],
    [{ status: 'skipped' }, 'Ausgelassen'],
    [{ status: 'skipped', skipReason: 'ill' }, 'Ausgelassen · krank'],
    [{ status: 'skipped', skipReason: 'injured' }, 'Ausgelassen · verletzt'],
    [{ status: 'skipped', skipReason: 'noTime' }, 'Ausgelassen · keine Zeit'],
    [{ status: 'skipped', skipReason: 'tiredOrSore' }, 'Ausgelassen · müde, Muskelkater'],
    [{ status: 'skipped', skipReason: 'other' }, 'Ausgelassen · Sonstiges'],
  ])('writes the log %o', (log, said) => {
    expect(words.log({ sessionId: run.id, date: run.date, status: 'done', ...log })).toBe(said);
  });
});
