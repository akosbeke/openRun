import type { PlanRequest, Problem } from '@plansays/engine';
import { RUNNERS } from '../../../../engine/src/fixtures/runners.js';
import { hungarianFormat } from '../format.js';
import { problemText } from '../problems.js';
import { planText } from './plan.js';
import { sharedText } from './shared.js';

const f = hungarianFormat();
const plan = planText(f, sharedText(f), problemText(f));
const race = RUNNERS.benchmark as Extract<PlanRequest, { kind: 'race' }>;
const named: PlanRequest = { ...race, race: { ...race.race, name: 'Balaton Félmaraton' } };
const runWalk = RUNNERS.runWalkFirstTimer as PlanRequest;

it('labels Today', () => {
  const { outsidePlan, ...labels } = plan.today;
  expect(labels).toEqual({
    pickGoal: 'Válaszd ki a következő célodat',
    addRaceResult: 'Versenyeredmény megadása',
    goToStart: 'Ugrás a terv elejére',
    addActivity: 'Tevékenység hozzáadása',
    activities: 'Tevékenységek',
    doneToday: 'Ma teljesítve',
    week: 'Hét',
    previousWeek: 'Előző hét',
    nextWeek: 'Következő hét',
  });
  expect(outsidePlan('2026-11-23', '2027-01-24')).toBe(
    'Ez a nap a terven kívül esik. A terv 2026. nov. 23-ától 2027. jan. 24-ig tart.',
  );
  expect(outsidePlan('2026-12-01', '2027-02-01')).toBe(
    'Ez a nap a terven kívül esik. A terv 2026. dec. 1-jétől 2027. febr. 1-jéig tart.',
  );
});

it('says what a day without a session is for', () => {
  expect(plan.rest).toEqual({
    title: 'Pihenőnap',
    afterHardDay: 'Tegnap kemény napod volt. A munka ma, pihenés közben térül meg.',
    today: 'Mára nincs edzésed.',
    otherDay: 'Erre a napra nincs edzésed.',
  });
});

it('invites to a plan where there is none', () => {
  expect(plan.none).toEqual({
    status: 'Most nincs terved',
    kicker: 'Még nincs terved',
    title: 'Mi jön most?',
    onToday:
      'Verseny, alapozás vagy újrakezdés. A Plan Says Run a te időbeosztásodhoz igazítja a heteket.',
    onPlan: 'Itt látod majd a heteidet, az edzéseidet és a tempóidat, ha elindítasz egy tervet.',
    start: 'Terv indítása',
  });
});

describe('the header of the plan', () => {
  it('has the date of the race, with its year when that is another', () => {
    expect(plan.header.race(race, '2027-01-24', '2027-01-02', 'km')).toBe(
      '10 km-es verseny, január 24.',
    );
    expect(plan.header.race(named, '2027-01-24', '2026-12-02', 'mi')).toBe(
      'Balaton Félmaraton, 2027. január 24.',
    );
  });

  it.each([
    [1, 'Futás-séta terv, 1 hét'],
    [2, 'Futás-séta terv, 2 hét'],
    [5, 'Futás-séta terv, 5 hét'],
    [10, 'Futás-séta terv, 10 hét'],
  ])('has %s weeks', (n, said) => {
    expect(plan.header.weeks(runWalk, n, 'km')).toBe(said);
  });

  it('says that a plan is open-ended', () => {
    expect(plan.header.openEnded(runWalk, 'km')).toBe('Futás-séta terv, határozatlan ideig');
  });
});

describe('weeks', () => {
  it('labels the chart', () => {
    expect(plan.overview).toEqual({
      week: expect.any(Function),
      phase: expect.any(Function),
      weeks: 'Hetek',
      phaseLetter: {
        leadIn: 'B',
        runWalk: 'F',
        base: 'A',
        build: 'É',
        peak: 'Cs',
        taper: 'T',
        recovery: 'R',
      },
      race: 'Verseny',
      yourGoal: 'Célidő',
    });
    expect(plan.adjustPanel).toEqual({
      title: 'Nem vagy jól, vagy elutazol?',
      sub: 'Add meg itt, és a terved igazodik hozzá.',
      more: 'További lehetőségek',
    });
  });

  it('names a week of the chart with what is planned', () => {
    expect(plan.overview.week(3, { metres: 32_000 }, 'km')).toBe('3. hét, 32 km');
    expect(plan.overview.week(3, { metres: 32_186.88 }, 'mi')).toBe('3. hét, 20 mi');
    expect(plan.overview.week(0, { seconds: 5400 }, 'km')).toBe('0. hét, 1 óra 30 perc');
  });

  it('names a phase with its weeks', () => {
    expect(plan.overview.phase('leadIn', 0, 0)).toBe('Bevezető, 0. hét');
    expect(plan.overview.phase('build', 4, 7)).toBe('Építés, 4–7. hét');
  });

  it.each([
    [0, '0. hét', 'A 0. hét napjai'],
    [1, '1. hét', 'Az 1. hét napjai'],
    [2, '2. hét', 'A 2. hét napjai'],
    [5, '5. hét', 'Az 5. hét napjai'],
    [10, '10. hét', 'A 10. hét napjai'],
  ])('names week %s and its days', (index, title, days) => {
    expect(plan.week.title(index)).toBe(title);
    expect(plan.week.days(index)).toBe(days);
  });

  it('says how much of a week is done', () => {
    expect(plan.week.distanceDone(24_300, 40_000, 'km')).toBe('24,3 / 40 km');
    expect(plan.week.distanceDone(16_093.44, 32_186.88, 'mi')).toBe('10 / 20 mi');
    expect(plan.week.timeDone(1800, 5400)).toBe('30 perc / 1 óra 30 perc');
  });

  it('names what is special about a week', () => {
    expect(plan.week.cutback).toBe('Könnyített hét');
    expect(plan.week.adjustment).toEqual({
      shortened: 'Rövidítve',
      away: 'Távollét',
      easing: 'Kímélő hét',
      tuneUp: 'Felkészülési verseny',
      return: 'Fokozatos visszatérés',
    });
    expect([1, 2, 10].map(plan.week.earlier)).toEqual([
      '1 korábbi hét',
      '2 korábbi hét',
      '10 korábbi hét',
    ]);
  });
});

describe('the plan that follows', () => {
  it('has its labels', () => {
    expect(plan.allWeeks).toEqual({ sub: 'Tarts lenyomva egy edzést az áthelyezéshez' });
    expect(plan.newPlan).toBe('Új terv');
    expect(plan.group).toEqual({ now: 'Jelenlegi', next: 'Következő', past: 'Korábbi' });
    const { setUp, change, easyRunning, missing } = plan.next;
    expect([setUp, change, easyRunning, missing]).toEqual([
      'Következő terv beállítása',
      'Módosítás',
      'Könnyű futások, amíg nem választasz új célt',
      'Még nincs következő terved.',
    ]);
  });

  it('has its length or its start', () => {
    expect([1, 2, 5, 10].map(plan.next.recovery)).toEqual([
      'Regeneráció, 1 hét',
      'Regeneráció, 2 hét',
      'Regeneráció, 5 hét',
      'Regeneráció, 10 hét',
    ]);
    expect(plan.next.starts(runWalk, '2027-02-01', 'km')).toBe('Futás-séta terv, kezdés: febr. 1.');
    expect(plan.next.starts(named, '2027-02-01', 'km')).toBe(
      'Balaton Félmaraton, kezdés: febr. 1.',
    );
  });

  it.each<[Problem, string]>([
    [{ code: 'general' }, ''],
    [
      { code: 'plan-too-short', params: { minWeeks: 4, availableWeeks: 1 } },
      ' Ehhez a versenyhez legalább 4 hét edzés kell, de a versenyig csak 1 teljes hét van.',
    ],
  ])('says why it could not be built or restored, or the plan extended: %o', (problem, reason) => {
    expect(plan.next.notBuilt(problem, 'km')).toBe(
      `A következő tervedet nem sikerült elkészíteni.${reason}`,
    );
    expect(plan.next.notExtended(problem, 'km')).toBe(
      `A tervedet nem sikerült meghosszabbítani.${reason}`,
    );
    expect(plan.next.notRestored(problem, 'km')).toBe(
      `A már beállított következő tervedet nem sikerült visszaállítani.${reason}`,
    );
  });
});

it('says what is behind the rows of the plan', () => {
  const { rows } = plan;
  expect([1, 2].map(rows.nextRecovery)).toEqual([
    'Következik: regeneráció, 1 hét',
    'Következik: regeneráció, 2 hét',
  ]);
  expect(rows.nextEasyRunning).toBe('Következik: könnyű futások, amíg nem választasz új célt');
  expect(rows.nextStarts(runWalk, '2027-02-01', 'km')).toBe(
    'Következik: Futás-séta terv, febr. 1-jétől',
  );
  expect(rows.plans).toBe('Korábbi és következő tervek');
  expect(rows.fitness(10_000, 3113, 'km')).toBe('Mostani edzettség: 10 km 51:53 alatt');
  expect(rows.paces).toBe('Erre épülnek az edzéseid');
  expect(rows.lastChange('2026-12-21')).toBe('Utolsó: dec. 21., visszavonható');
  expect(plan.week.ofPlan(6, 10)).toBe('6. hét (összesen 10)');
});

it('sums up a past plan', () => {
  const { distanceDone, raceTime, ...labels } = plan.past;
  expect(labels).toEqual({
    heading: 'Korábbi tervek',
    outcome: { completed: 'Befejezve', abandoned: 'Félbehagyva' },
    noneRead: 'A korábbi terveket nem sikerült beolvasni.',
    someNotRead: 'Néhány korábbi tervet nem sikerült beolvasni.',
    missing: 'Ez a terv nincs a korábbi tervek között.',
    notRead: 'Ezt a tervet nem sikerült beolvasni.',
  });
  expect(distanceDone(19_000, 45_500, 'km')).toBe('19 / 45,5 km');
  expect(raceTime(2980)).toBe('Versenyidő: 49:40');
});

it('gives the details of a plan', () => {
  const { hrZone, vdot, ...labels } = plan.details;
  expect(labels).toEqual({
    heading: 'Megjegyzések a tervedhez',
    paceZones: 'Tempózónák',
    paceZone: {
      easyCeiling: 'Könnyű',
      marathon: 'Maratoni',
      threshold: 'Küszöb',
      interval: 'Intervall',
      repetition: 'Ismétlés',
    },
    hrZones: 'Pulzuszónák',
    noPaces: 'Az edzéseidnél az intenzitás számít, nem a tempó.',
    warnings: 'Figyelmeztetések',
  });
  expect(hrZone(3)).toBe('3. zóna');
  expect(vdot(42, false)).toBe('A tempóid alapja ez a VDOT-érték: 42,0.');
  expect(vdot(41.96, true)).toBe('A tempóid alapja ez a becsült VDOT-érték: 42,0.');
  expect(plan.climb(42.4, 'km')).toBe('42 m szint');
  expect(plan.climb(42.4, 'mi')).toBe('139 ft szint');
});

it('asks before it undoes more than one change', () => {
  const { undoesLater, ...labels } = plan.changes;
  expect(labels).toEqual({
    none: 'Nincs visszavonható módosítás.',
    undo: 'Visszavonás',
    undoAll: 'Összes visszavonása',
    keep: 'Megtartás',
  });
  expect([1, 2, 10].map(undoesLater)).toEqual([
    'Ezzel 1 későbbi módosítást is visszavonsz.',
    'Ezzel 2 későbbi módosítást is visszavonsz.',
    'Ezzel 10 későbbi módosítást is visszavonsz.',
  ]);
});
