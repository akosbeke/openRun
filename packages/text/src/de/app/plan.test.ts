import type { PlanRequest, Problem } from '@plansays/engine';
import { RUNNERS } from '../../../../engine/src/fixtures/runners.js';
import { textFor } from '../../text.js';

const { plan } = textFor('de');
const race = RUNNERS.benchmark as Extract<PlanRequest, { kind: 'race' }>;
const named: PlanRequest = { ...race, race: { ...race.race, name: 'Rund um Wien' } };
const runWalk = RUNNERS.runWalkFirstTimer as PlanRequest;

it('labels Today', () => {
  const { outsidePlan, ...labels } = plan.today;
  expect(labels).toEqual({
    pickGoal: 'Wähle dein nächstes Ziel',
    addRaceResult: 'Ergebnis eintragen',
    goToStart: 'Zum Planstart',
    addActivity: 'Aktivität hinzufügen',
    activities: 'Aktivitäten',
    doneToday: 'Heute erledigt',
    week: 'Woche',
    previousWeek: 'Vorherige Woche',
    nextWeek: 'Nächste Woche',
  });
  expect(outsidePlan('2026-11-23', '2027-01-24')).toBe(
    'Dieser Tag liegt außerhalb dieses Plans (23. Nov. 2026 – 24. Jan. 2027).',
  );
});

it('says what a day without a session is for', () => {
  expect(plan.rest).toEqual({
    title: 'Ruhetag',
    afterHardDay: 'Gestern war hart. Heute zahlt es sich aus.',
    today: 'Heute ist nichts geplant.',
    otherDay: 'Nichts geplant.',
  });
});

it('invites to a plan where there is none', () => {
  expect(plan.none).toEqual({
    status: 'Zurzeit kein Plan',
    kicker: 'Noch kein Plan',
    title: 'Was kommt als Nächstes?',
    onToday:
      'Ein Wettkampf, eine Grundlage oder der Wiedereinstieg. Plan Says Run richtet die Wochen nach deinen Tagen aus.',
    onPlan: 'Hier siehst du deine Wochen, Einheiten und Paces, sobald du einen Plan startest.',
    start: 'Plan starten',
  });
});

describe('the header of the plan', () => {
  it('has the date of the race, with its year when that is another', () => {
    expect(plan.header.race(race, '2027-01-24', '2027-01-02', 'km')).toBe(
      'Wettkampf über 10 km, 24. Januar',
    );
    expect(plan.header.race(named, '2027-01-24', '2026-12-02', 'mi')).toBe(
      'Rund um Wien, 24. Januar 2027',
    );
  });

  it.each([
    [1, 'Geh-Lauf-Plan, 1 Woche'],
    [2, 'Geh-Lauf-Plan, 2 Wochen'],
    [5, 'Geh-Lauf-Plan, 5 Wochen'],
    [10, 'Geh-Lauf-Plan, 10 Wochen'],
  ])('has %s weeks', (n, said) => {
    expect(plan.header.weeks(runWalk, n, 'km')).toBe(said);
  });

  it('says that a plan is open-ended', () => {
    expect(plan.header.openEnded(runWalk, 'km')).toBe('Geh-Lauf-Plan, ohne Enddatum');
  });
});

describe('weeks', () => {
  it('labels the chart', () => {
    expect(plan.overview).toEqual({
      week: expect.any(Function),
      phase: expect.any(Function),
      weeks: 'Wochen',
      phaseLetter: {
        leadIn: 'E',
        runWalk: 'L',
        base: 'G',
        build: 'A',
        peak: 'H',
        taper: 'T',
        recovery: 'R',
      },
      race: 'Wettkampf',
      yourGoal: 'Dein Ziel',
    });
    expect(plan.adjustPanel).toEqual({
      title: 'Nicht ganz fit oder unterwegs?',
      sub: 'Trag es ein, und dein Plan richtet sich danach.',
      more: 'Weitere Anpassungen',
    });
  });

  it('names a week of the chart with what is planned', () => {
    expect(plan.overview.week(3, { metres: 32_000 }, 'km')).toBe('Woche 3, 32 km');
    expect(plan.overview.week(3, { metres: 32_186.88 }, 'mi')).toBe('Woche 3, 20 mi');
    expect(plan.overview.week(0, { seconds: 5400 }, 'km')).toBe('Woche 0, 1 h 30 min');
  });

  it('names a phase with its weeks', () => {
    expect(plan.overview.phase('leadIn', 0, 0)).toBe('Einstieg, Woche 0');
    expect(plan.overview.phase('build', 4, 7)).toBe('Aufbau, Wochen 4 bis 7');
  });

  it('names a week and its days', () => {
    expect(plan.week.title(1)).toBe('Woche 1');
    expect(plan.week.days(10)).toBe('Tage in Woche 10');
  });

  it('says how much of a week is done', () => {
    expect(plan.week.distanceDone(24_300, 40_000, 'km')).toBe('24,3 von 40 km');
    expect(plan.week.distanceDone(16_093.44, 32_186.88, 'mi')).toBe('10 von 20 mi');
    expect(plan.week.timeDone(1800, 5400)).toBe('30 min von 1 h 30 min');
  });

  it('names what is special about a week', () => {
    expect(plan.week.cutback).toBe('Entlastungswoche');
    expect(plan.week.adjustment).toEqual({
      shortened: 'Gekürzt',
      away: 'Unterwegs',
      easing: 'Schonung',
      tuneUp: 'Testwettkampf',
      return: 'Wiederaufbau',
    });
    expect([1, 2, 5, 10].map(plan.week.earlier)).toEqual([
      '1 frühere Woche',
      '2 frühere Wochen',
      '5 frühere Wochen',
      '10 frühere Wochen',
    ]);
  });
});

describe('the plan that follows', () => {
  it('has its labels', () => {
    expect(plan.allWeeks).toEqual({ sub: 'Halte eine Einheit gedrückt, um sie zu verschieben' });
    expect(plan.newPlan).toBe('Neuer Plan');
    expect(plan.group).toEqual({ now: 'Aktuell', next: 'Als Nächstes', past: 'Früher' });
    const { setUp, change, easyRunning, missing } = plan.next;
    expect([setUp, change, easyRunning, missing]).toEqual([
      'Nächsten Plan einrichten',
      'Ändern',
      'Lockere Läufe, bis du ein Ziel wählst',
      'Auf diesen Plan folgt noch keiner.',
    ]);
  });

  it('has its length or its start', () => {
    expect([1, 2, 5, 10].map(plan.next.recovery)).toEqual([
      'Regeneration, 1 Woche',
      'Regeneration, 2 Wochen',
      'Regeneration, 5 Wochen',
      'Regeneration, 10 Wochen',
    ]);
    expect(plan.next.starts(runWalk, '2027-02-01', 'km')).toBe('Geh-Lauf-Plan, Start am 1. Febr.');
    expect(plan.next.starts(named, '2027-05-03', 'km')).toBe('Rund um Wien, Start am 3. Mai');
  });

  it.each<[Problem, string]>([
    [{ code: 'general' }, ''],
    [
      { code: 'plan-too-short', params: { minWeeks: 4, availableWeeks: 1 } },
      ' Dieser Wettkampf braucht mindestens 4 Wochen Training, bis dahin ist aber nur 1 Woche Zeit.',
    ],
  ])('says why it could not be built or restored, or the plan extended: %o', (problem, reason) => {
    expect(plan.next.notBuilt(problem, 'km')).toBe(
      `Dein nächster Plan ließ sich nicht erstellen.${reason}`,
    );
    expect(plan.next.notExtended(problem, 'km')).toBe(
      `Dein Plan ließ sich nicht verlängern.${reason}`,
    );
    expect(plan.next.notRestored(problem, 'km')).toBe(
      `Dein vorgemerkter Plan ließ sich nicht wiederherstellen.${reason}`,
    );
  });
});

it('says what is behind the rows of the plan', () => {
  const { rows } = plan;
  expect([1, 2].map(rows.nextRecovery)).toEqual([
    'Als Nächstes: Regeneration, 1 Woche',
    'Als Nächstes: Regeneration, 2 Wochen',
  ]);
  expect(rows.nextEasyRunning).toBe('Als Nächstes: lockere Läufe, bis du ein Ziel wählst');
  expect(rows.nextStarts(runWalk, '2027-02-01', 'km')).toBe(
    'Als Nächstes: Geh-Lauf-Plan, Start am 1. Febr.',
  );
  expect(rows.plans).toBe('Frühere und nächste Pläne');
  expect(rows.fitness(10_000, 3113, 'km')).toBe('Aktuelle Form: 10 km in 51:53');
  expect(rows.paces).toBe('Worauf deine Einheiten beruhen');
  expect(rows.lastChange('2026-12-21')).toBe('Letzte am 21. Dez., lässt sich rückgängig machen');
  expect(plan.week.ofPlan(6, 10)).toBe('Woche 6 von 10');
});

it('sums up a past plan', () => {
  const { distanceDone, raceTime, ...labels } = plan.past;
  expect(labels).toEqual({
    heading: 'Frühere Pläne',
    outcome: { completed: 'Abgeschlossen', abandoned: 'Abgebrochen' },
    noneRead: 'Die früheren Pläne ließen sich nicht lesen.',
    someNotRead: 'Einige frühere Pläne ließen sich nicht lesen.',
    missing: 'Dieser Plan ist nicht unter den früheren Plänen.',
    notRead: 'Dieser Plan ließ sich nicht lesen.',
  });
  expect(distanceDone(19_000, 45_500, 'km')).toBe('19 von 45,5 km');
  expect(raceTime(2980)).toBe('Wettkampfzeit 49:40');
});

it('gives the details of a plan', () => {
  const { hrZone, vdot, ...labels } = plan.details;
  expect(labels).toEqual({
    heading: 'Hinweise zu deinem Plan',
    paceZones: 'Pace-Zonen',
    paceZone: {
      easyCeiling: 'Locker',
      marathon: 'Marathon',
      threshold: 'Schwelle',
      interval: 'Intervalle',
      repetition: 'Wiederholungen',
    },
    hrZones: 'Pulszonen',
    noPaces: 'Deine Einheiten richten sich nach der Intensität, nicht nach der Pace.',
    warnings: 'Hinweise',
  });
  expect(hrZone(3)).toBe('Zone 3');
  expect(vdot(42, false)).toBe('Deine Paces beruhen auf einem VDOT von 42,0.');
  expect(vdot(41.96, true)).toBe('Deine Paces beruhen auf einem VDOT von 42,0 (geschätzt).');
  expect(plan.climb(42.4, 'km')).toBe('42 m Anstieg');
  expect(plan.climb(42.4, 'mi')).toBe('139 ft Anstieg');
});

it('asks before it undoes more than one change', () => {
  const { undoesLater, ...labels } = plan.changes;
  expect(labels).toEqual({
    none: 'Es gibt keine Änderungen, die du rückgängig machen kannst.',
    undo: 'Rückgängig',
    undoAll: 'Alle rückgängig machen',
    keep: 'Beibehalten',
  });
  expect([1, 2, 5, 10].map(undoesLater)).toEqual([
    'Damit machst du auch 1 spätere Änderung rückgängig.',
    'Damit machst du auch 2 spätere Änderungen rückgängig.',
    'Damit machst du auch 5 spätere Änderungen rückgängig.',
    'Damit machst du auch 10 spätere Änderungen rückgängig.',
  ]);
});
