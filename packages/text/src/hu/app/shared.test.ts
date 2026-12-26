import type { PlanRequest } from '@plansays/engine';
import { RUNNERS } from '../../../../engine/src/fixtures/runners.js';
import type { Measure } from '../../format.js';
import { hungarianFormat } from '../format.js';
import { sharedText } from './shared.js';

const shared = sharedText(hungarianFormat());
const words = (value: Measure) => value.map((part) => part.text).join(' ');

it('names the buttons', () => {
  const { back, cancel, close, done, notNow, previewChange, remove, save } = shared;
  expect(shared.continue).toBe('Tovább');
  expect([back, cancel, close, done, notNow, previewChange, remove, save]).toEqual([
    'Vissza',
    'Mégse',
    'Bezárás',
    'Kész',
    'Most nem',
    'Előnézet',
    'Törlés',
    'Mentés',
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
    ['today', 'Ma', 'Vissza a mai naphoz'],
    ['plan', 'Terv', 'Vissza a tervhez'],
    ['weeks', 'Összes hét', 'Vissza az összes héthez'],
    ['yourPlans', 'Terveid', 'Vissza a terveidhez'],
    ['paces', 'Tempók és zónák', 'Vissza a tempókhoz és zónákhoz'],
    ['changes', 'Módosítások', 'Vissza a módosításokhoz'],
    ['activity', 'Napló', 'Vissza a naplóhoz'],
    ['allActivities', 'Összes tevékenység', 'Vissza az összes tevékenységhez'],
    ['records', 'Rekordok', 'Vissza a rekordokhoz'],
    ['fitness', 'Edzettség', 'Vissza az edzettséghez'],
    ['settings', 'Beállítások', 'Vissza a beállításokhoz'],
    ['calendar', 'Naptár', 'Vissza a naptárhoz'],
    ['garmin', 'Garmin, COROS és Suunto', 'Vissza a Garmin, COROS és Suunto oldalhoz'],
    ['server', 'Saját szerver', 'Vissza a saját szerverhez'],
    ['data', 'Saját adatok', 'Vissza a saját adatokhoz'],
    ['developer', 'Fejlesztőknek', 'Vissza a fejlesztői oldalhoz'],
    ['run', 'Futás', 'Vissza a futáshoz'],
    ['workout', 'Edzés', 'Vissza az edzéshez'],
    ['pastPlan', 'Korábbi terv', 'Vissza a korábbi tervhez'],
  ]);
});

it('names the near days, the reasons to skip a run and the parts of a run', () => {
  expect(shared.nearDayTitle).toEqual({ yesterday: 'Tegnap', today: 'Ma', tomorrow: 'Holnap' });
  expect(shared.skipReasonTitle).toEqual({
    ill: 'Betegség',
    injured: 'Sérülés',
    noTime: 'Időhiány',
    tiredOrSore: 'Fáradtság, izomláz',
    other: 'Egyéb',
  });
  expect(shared.stepGroup).toEqual({
    warmup: 'Bemelegítés',
    main: 'Fő rész',
    cooldown: 'Levezetés',
  });
  expect(shared.unplannedRun).toBe('Futás');
});

it('names each race distance', () => {
  const names = {
    '1k': '1 km',
    mile: '1 mérföld',
    '5k': '5 km',
    '10k': '10 km',
    half: 'Félmaraton',
    marathon: 'Maraton',
  };
  expect(shared.distanceLabel).toEqual(names);
  expect(shared.distanceTitle).toEqual(names);
});

it('names the fields of a result', () => {
  expect(shared.resultField).toEqual({
    result: { distance: 'Az eredmény távja', time: 'Idő', date: 'Dátum' },
    longer: {
      distance: 'A hosszabb verseny távja',
      time: 'A hosszabb verseny ideje',
      date: 'A hosszabb verseny dátuma',
    },
  });
});

it('describes the training styles', () => {
  expect(shared.style).toEqual({
    volume: 'Heti táv',
    volumeOption: {
      steady: { label: 'Egyenletes', detail: 'Nagyjából annyi marad, amennyit most futsz.' },
      progressive: {
        label: 'Növekvő',
        detail: 'A verseny felé haladva nő, közben könnyített hetekkel.',
      },
    },
    difficulty: 'Nehézség',
    difficultyOption: {
      comfortable: { label: 'Kényelmes', detail: 'Kíméletesebb edzések, több könnyű futás.' },
      balanced: { label: 'Kiegyensúlyozott', detail: 'Hetente nagyjából egy kemény edzés.' },
      challenging: { label: 'Kemény', detail: 'Minden második héten két kemény edzés.' },
    },
  });
});

it('asks for the days to run on', () => {
  const { tooFew, ...labels } = shared.runDays;
  expect(labels).toEqual({
    perWeek: 'Heti futások száma',
    fewer: 'Kevesebb futás',
    more: 'Több futás',
    available: 'Lehetséges futónapok',
    longRun: 'A hosszú futás napja',
  });
  expect(tooFew(2, 1)).toBe(
    '2 futáshoz 2 nap kell, de csak 1 napot választottál. Adj hozzá egy napot, vagy fuss ritkábban.',
  );
  expect(tooFew(5, 2)).toBe(
    '5 futáshoz 5 nap kell, de csak 2 napot választottál. Adj hozzá egy napot, vagy fuss ritkábban.',
  );
});

it('gives hints', () => {
  expect(shared.goalTimeHint).toBe(
    'Ezt szeretnéd futni a versenyen. A tempóid nem változnak tőle.',
  );
  expect(shared.distanceHint).toBe('Így írd be a távot: 5 vagy 7,5.');
  expect(shared.raceTimeHint).toBe('Így írd be az időt: 22:30 vagy 1:05:00.');
  expect(shared.pickMonday).toBe('Válassz egy mai vagy későbbi hétfőt a terveden belül.');
});

it('names a day in a title', () => {
  expect(shared.weekdayTitle('2026-12-21')).toBe('Hétfő');
  expect(shared.weekdayTitle('2026-12-24')).toBe('Csütörtök');
});

describe('raceCountdown', () => {
  it.each([
    [84, '12 hét múlva'],
    [70, '10 hét múlva'],
    [37, '5 hét 2 nap múlva'],
    [9, '1 hét 2 nap múlva'],
    [8, '1 hét 1 nap múlva'],
    [7, '1 hét múlva'],
    [5, '5 nap múlva'],
    [2, '2 nap múlva'],
    [1, '1 nap múlva'],
    [0, 'Ma'],
    [-1, '1 napja'],
    [-10, '10 napja'],
  ])('%s days: %s', (days, value) => {
    const said = shared.raceCountdown(days);
    expect([said.label, words(said.value)]).toEqual(['Verseny', value]);
  });

  it('sets its numbers apart from its words', () => {
    expect(shared.raceCountdown(9).value).toEqual([
      { text: '1', num: true },
      { text: 'hét', num: false },
      { text: '2', num: true },
      { text: 'nap múlva', num: false },
    ]);
  });
});

describe('planName', () => {
  const race = RUNNERS.benchmark as Extract<PlanRequest, { kind: 'race' }>;
  const named = (r: Partial<typeof race.race>) => ({ ...race, race: { ...race.race, ...r } });

  it.each(['Balaton Félmaraton', '10K', 'Wien', '🏃', 'X'])('keeps the typed name %s', (name) => {
    expect(shared.planName(named({ name }), 'km')).toBe(name);
  });

  it.each([
    ['5k', '5 km-es verseny', '5 km-es verseny'],
    ['10k', '10 km-es verseny', '10 km-es verseny'],
    ['half', 'Félmaraton', 'Félmaraton'],
    ['marathon', 'Maraton', 'Maraton'],
    [{ customM: 15_000 }, '15 km-es verseny', '9,3 mi-es verseny'],
    [{ customM: 7500 }, '7,5 km-es verseny', '4,7 mi-es verseny'],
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
      runWalk: 'Futás-séta terv',
      base: 'Alapozó terv',
      recovery: 'Regeneráló terv',
    });
  });
});
