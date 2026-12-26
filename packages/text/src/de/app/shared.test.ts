import type { PlanRequest } from '@plansays/engine';
import { RUNNERS } from '../../../../engine/src/fixtures/runners.js';
import type { Measure } from '../../format.js';
import { textFor } from '../../text.js';

const { shared } = textFor('de');
const words = (value: Measure) => value.map((part) => part.text).join(' ');

it('names the buttons', () => {
  const { back, cancel, close, done, notNow, previewChange, remove, save } = shared;
  expect(shared.continue).toBe('Weiter');
  expect([back, cancel, close, done, notNow, previewChange, remove, save]).toEqual([
    'Zurück',
    'Abbrechen',
    'Schließen',
    'Fertig',
    'Nicht jetzt',
    'Vorschau anzeigen',
    'Entfernen',
    'Speichern',
  ]);
});

it('names each place, and the way back to it', () => {
  expect(
    Object.entries(shared.place).map(([place, name]) => [
      place,
      name,
      shared.backTo[place as keyof typeof shared.backTo],
    ]),
  ).toEqual([
    ['today', 'Heute', 'Zurück zu Heute'],
    ['plan', 'Plan', 'Zurück zum Plan'],
    ['weeks', 'Alle Wochen', 'Zurück zu allen Wochen'],
    ['yourPlans', 'Deine Pläne', 'Zurück zu deinen Plänen'],
    ['paces', 'Paces und Zonen', 'Zurück zu Paces und Zonen'],
    ['changes', 'Änderungen', 'Zurück zu den Änderungen'],
    ['activity', 'Aktivität', 'Zurück zu Aktivität'],
    ['allActivities', 'Alle Aktivitäten', 'Zurück zu allen Aktivitäten'],
    ['records', 'Rekorde', 'Zurück zu den Rekorden'],
    ['fitness', 'Form', 'Zurück zur Form'],
    ['settings', 'Einstellungen', 'Zurück zu den Einstellungen'],
    ['calendar', 'Kalender', 'Zurück zum Kalender'],
    ['garmin', 'Garmin, COROS und Suunto', 'Zurück zu Garmin, COROS und Suunto'],
    ['server', 'Dein Server', 'Zurück zu deinem Server'],
    ['data', 'Deine Daten', 'Zurück zu deinen Daten'],
    ['developer', 'Für Entwickler', 'Zurück zur Seite für Entwickler'],
    ['run', 'Lauf', 'Zurück zum Lauf'],
    ['workout', 'Einheit', 'Zurück zur Einheit'],
    ['pastPlan', 'Früherer Plan', 'Zurück zum früheren Plan'],
  ]);
});

it('names the near days, the reasons to skip a run and the parts of a run', () => {
  expect(shared.nearDayTitle).toEqual({ yesterday: 'Gestern', today: 'Heute', tomorrow: 'Morgen' });
  expect(shared.skipReasonTitle).toEqual({
    ill: 'Krank',
    injured: 'Verletzt',
    noTime: 'Keine Zeit',
    tiredOrSore: 'Müde, Muskelkater',
    other: 'Sonstiges',
  });
  expect(shared.stepGroup).toEqual({
    warmup: 'Einlaufen',
    main: 'Hauptteil',
    cooldown: 'Auslaufen',
  });
  expect(shared.unplannedRun).toBe('Lauf');
});

it('names each race distance', () => {
  const names = {
    '1k': '1 km',
    mile: '1 Meile',
    '5k': '5 km',
    '10k': '10 km',
    half: 'Halbmarathon',
    marathon: 'Marathon',
  };
  expect(shared.distanceLabel).toEqual(names);
  expect(shared.distanceTitle).toEqual(names);
});

it('names the fields of a result', () => {
  expect(shared.resultField).toEqual({
    result: { distance: 'Gelaufene Distanz', time: 'Zeit', date: 'Datum' },
    longer: { distance: 'Längere Distanz', time: 'Zeit dafür', date: 'Datum dafür' },
  });
});

it('describes the training styles', () => {
  expect(shared.style).toEqual({
    volume: 'Wochenumfang',
    volumeOption: {
      steady: { label: 'Gleichmäßig', detail: 'Bleibt nahe an dem, was du jetzt läufst.' },
      progressive: {
        label: 'Steigend',
        detail: 'Steigt zum Wettkampftag hin an, mit leichteren Wochen dazwischen.',
      },
    },
    difficulty: 'Schwierigkeit',
    difficultyOption: {
      comfortable: { label: 'Angenehm', detail: 'Sanftere Einheiten, mehr lockeres Laufen.' },
      balanced: { label: 'Ausgewogen', detail: 'Etwa eine harte Einheit pro Woche.' },
      challenging: { label: 'Fordernd', detail: 'Jede zweite Woche zwei harte Einheiten.' },
    },
  });
});

it('asks for the days to run on', () => {
  const { tooFew, ...labels } = shared.runDays;
  expect(labels).toEqual({
    perWeek: 'Läufe pro Woche',
    fewer: 'Weniger Läufe',
    more: 'Mehr Läufe',
    available: 'Mögliche Lauftage',
    longRun: 'Tag des langen Laufs',
  });
  expect(tooFew(2, 1)).toBe(
    'Für 2 Läufe brauchst du 2 Tage, du hast aber nur 1 Tag ausgewählt. Nimm einen Tag dazu oder lauf seltener.',
  );
  expect(tooFew(5, 2)).toBe(
    'Für 5 Läufe brauchst du 5 Tage, du hast aber nur 2 Tage ausgewählt. Nimm einen Tag dazu oder lauf seltener.',
  );
});

it('gives hints', () => {
  expect(shared.goalTimeHint).toBe(
    'Das willst du am Wettkampftag laufen. Deine Paces ändern sich dadurch nicht.',
  );
  expect(shared.distanceHint).toBe('Gib die Distanz so ein: 5 oder 7,5.');
  expect(textFor('de', 'CH').shared.distanceHint).toBe('Gib die Distanz so ein: 5 oder 7.5.');
  expect(shared.raceTimeHint).toBe('Gib die Zeit so ein: 22:30 oder 1:05:00.');
  expect(shared.pickMonday).toBe('Wähle einen Montag in deinem Plan, frühestens heute.');
});

it('names a day in a title', () => {
  expect(shared.weekdayTitle('2026-12-21')).toBe('Montag');
  expect(shared.weekdayTitle('2026-12-24')).toBe('Donnerstag');
});

describe('raceCountdown', () => {
  it.each([
    [84, 'Wettkampf in', '12 Wochen'],
    [70, 'Wettkampf in', '10 Wochen'],
    [37, 'Wettkampf in', '5 Wochen 2 Tagen'],
    [15, 'Wettkampf in', '2 Wochen 1 Tag'],
    [8, 'Wettkampf in', '1 Woche 1 Tag'],
    [7, 'Wettkampf in', '1 Woche'],
    [5, 'Wettkampf in', '5 Tagen'],
    [2, 'Wettkampf in', '2 Tagen'],
    [1, 'Wettkampf in', '1 Tag'],
    [0, 'Wettkampf', 'Heute'],
    [-1, 'Wettkampf', 'vor 1 Tag'],
    [-2, 'Wettkampf', 'vor 2 Tagen'],
    [-10, 'Wettkampf', 'vor 10 Tagen'],
  ])('%s days: %s %s', (days, label, value) => {
    const said = shared.raceCountdown(days);
    expect([said.label, words(said.value)]).toEqual([label, value]);
  });

  it('sets its numbers apart from its words', () => {
    expect(shared.raceCountdown(9).value).toEqual([
      { text: '1', num: true },
      { text: 'Woche', num: false },
      { text: '2', num: true },
      { text: 'Tagen', num: false },
    ]);
  });
});

describe('planName', () => {
  const race = RUNNERS.benchmark as Extract<PlanRequest, { kind: 'race' }>;
  const named = (r: Partial<typeof race.race>) => ({ ...race, race: { ...race.race, ...r } });

  it.each(['Rund um Wien', '10K', '🏃', 'X'])('keeps the typed name %s', (name) => {
    expect(shared.planName(named({ name }), 'km')).toBe(name);
  });

  it.each([
    ['5k', 'Wettkampf über 5 km', 'Wettkampf über 5 km'],
    ['10k', 'Wettkampf über 10 km', 'Wettkampf über 10 km'],
    ['half', 'Halbmarathon', 'Halbmarathon'],
    ['marathon', 'Marathon', 'Marathon'],
    [{ customM: 15_000 }, 'Wettkampf über 15 km', 'Wettkampf über 9,3 mi'],
    [{ customM: 7500 }, 'Wettkampf über 7,5 km', 'Wettkampf über 4,7 mi'],
  ] as const)('names a race of %o by its distance', (distance, km, mi) => {
    expect(shared.planName(named({ name: '', distance }), 'km')).toBe(km);
    expect(shared.planName(named({ name: '', distance }), 'mi')).toBe(mi);
  });

  it('is the kind of plan without a race', () => {
    const kinds = Object.values(RUNNERS)
      .map((r) => r as PlanRequest)
      .filter((r) => r.kind !== 'race')
      .map((r) => [r.kind, shared.planName(r, 'km')]);
    expect(Object.fromEntries(kinds)).toEqual({
      runWalk: 'Geh-Lauf-Plan',
      base: 'Grundlagenplan',
      recovery: 'Regenerationsplan',
    });
  });
});
