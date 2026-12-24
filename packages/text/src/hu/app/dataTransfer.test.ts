import type { PlanRequest } from '@plansays/engine';
import { RUNNERS } from '../../../../engine/src/fixtures/runners.js';
import type { LostData } from '../../codes.js';
import { textFor } from '../../text.js';

const { exports, restore, remove } = textFor('hu').data;
const race = RUNNERS.benchmark as Extract<PlanRequest, { kind: 'race' }>;
const named = { ...race, race: { ...race.race, name: 'Balaton Félmaraton' } };

it('names each export and what is wrong with one', () => {
  expect(exports).toEqual({
    note: 'A fájlokban benne vannak a pulzusadataid és az edzéselőzményeid. Csak oda kerülnek, ahová mented őket.',
    json: { title: 'Minden adat exportálása', format: 'JSON' },
    csv: { title: 'Futások exportálása', format: 'CSV' },
    current: 'Az itteni adatok exportálása',
    preparing: 'Előkészítés…',
    problem: {
      gaps: 'Néhány adatot nem sikerült beolvasni, ezek nincsenek benne a fájlban.',
      failed:
        'Nem sikerült elkészíteni a fájlt. Próbáld újra, és ha megint nem sikerül, szabadíts fel egy kis helyet.',
    },
  });
});

describe('restore', () => {
  it('names its steps and says why it failed', () => {
    expect(restore).toMatchObject({
      title: 'Visszaállítás fájlból',
      disconnectFirst: 'Ha fájlból szeretnél visszaállítani, előbb válaszd le a szervert.',
      reading: 'Beolvasás…',
      restoring: 'Visszaállítás…',
      confirm: 'Visszaállítás',
      problem: {
        notExport: 'Ez nem Plan Says Run-export.',
        older:
          'Ez a fájl a Plan Says Run egy korábbi tesztverziójából származik, ezért nem lehet visszaállítani.',
        newer: 'Ez a fájl egy újabb Plan Says Runból származik. Előbb frissítsd az appot.',
        failed: 'Nem sikerült visszaállítani. Semmi nem változott.',
        tooBig: 'Ez a fájl túl nagy ennek a böngészőnek a tárhelyéhez. iPhone-on állítsd vissza.',
        unreadableHere:
          'Néhány mentett fájlt most nem lehet beolvasni. Nyisd meg újra a Plan Says Runt, és próbáld újra.',
      },
      label: {
        plan: 'A terved',
        pastPlans: 'Korábbi tervek',
        runs: 'Futások',
        activities: 'Tevékenységek',
        startTimes: 'Kezdési idők',
        unlogged: 'A fájl mentése után',
        lost: 'Nem olvasható be',
      },
      incomplete: 'Néhány adat már akkor hiányzott, amikor ez a fájl készült.',
    });
    expect(restore.saved('2026-12-09')).toBe('Mentve: 2026. dec. 9., szerda');
  });

  it('names the plan of the file, and the plan here that it replaces', () => {
    const dated = { request: named, end: '2027-05-02' } as const;
    expect(restore.plan(dated, 'km')).toBe('Balaton Félmaraton · 2027. máj. 2., vasárnap');
    expect(restore.plan({ request: named }, 'km')).toBe('Balaton Félmaraton');
    expect(restore.toPastPlans(dated, 'km')).toBe(
      'Az itteni terved a korábbi tervek közé kerül: Balaton Félmaraton · 2027. máj. 2., vasárnap',
    );
    expect(restore.toPastPlans({ request: named }, 'km')).toBe(
      'Az itteni terved a korábbi tervek közé kerül: Balaton Félmaraton',
    );
  });

  it.each([
    ['none', true, 'Ebben a fájlban nincs terv. Az itteni terved megmarad.'],
    ['none', false, 'Ebben a fájlban nincs terv.'],
    [
      'unreadable',
      true,
      'Az ebben a fájlban lévő tervet nem lehet beolvasni. Az itteni terved megmarad.',
    ],
    ['unreadable', false, 'Az ebben a fájlban lévő tervet nem lehet beolvasni.'],
  ] as const)('restores no plan: %s, one here: %s', (why, planHere, said) => {
    expect(restore.noPlan(why, planHere)).toBe(said);
  });

  it.each([
    [0, 0, '0 hozzáadva'],
    [1, 0, '1 hozzáadva'],
    [2, 1, '2 hozzáadva · 1 már itt van'],
    [12, 214, '12 hozzáadva · 214 már itt van'],
  ])('counts runs: %s added, %s here', (added, here, said) => {
    expect(restore.runs(added, here)).toBe(said);
  });

  it('counts past plans', () => {
    expect([1, 2].map(restore.pastPlans)).toEqual(['1 hozzáadva', '2 hozzáadva']);
  });

  it.each([
    [3, false, '3 hozzáadva'],
    [3, true, 'Az itteni listát nem lehet beolvasni, ezért lecseréljük · 3 hozzáadva'],
    [0, true, 'Az itteni listát nem lehet beolvasni'],
  ])('counts activities: %s added, list here unreadable: %s', (added, unreadable, said) => {
    expect(restore.activities(added, unreadable)).toBe(said);
  });

  it('counts the start times that go or change', () => {
    expect([1, 2].map(restore.startTimes)).toEqual([
      '1 itteni kezdési idő törlődik vagy megváltozik',
      '2 itteni kezdési idő törlődik vagy megváltozik',
    ]);
  });

  it('counts runs without a log', () => {
    expect([1, 2].map(restore.unlogged)).toEqual([
      '1 futás megmarad a naplóban, de a visszaállított tervben nem lesz teljesítettként jelölve',
      '2 futás megmarad a naplóban, de a visszaállított tervben nem lesz teljesítettként jelölve',
    ]);
  });

  it.each<[Partial<Record<LostData, number>>, string]>([
    [{ run: 1 }, '1 futás'],
    [{ track: 1 }, '1 futás részletei'],
    [{ raceResult: 2 }, 'egy versenyeredmény'],
    [{ racePlanId: 1 }, 'egy versenyeredmény'],
    [
      {
        pastPlans: 1,
        activities: 1,
        runs: 1,
        startTimes: 1,
        heartRate: 1,
        theme: 1,
        language: 1,
        unit: 1,
        fitness: 1,
        racePlanId: 1,
        raceResult: 1,
        linedUp: 1,
        nextPlan: 1,
        log: 1,
        history: 2,
        pastPlan: 1,
        track: 3,
        activity: 1,
        run: 2,
      },
      '2 futás, 1 tevékenység, 3 futás részletei, 1 korábbi terv, 2 módosítás, 1 naplóbejegyzés, a következő terv, a beállított következő terv, egy versenyeredmény, az edzettségi előzmények, a kezdési idők, a mértékegység, a téma, a nyelv, a pulzusbeállítások, a futások, a tevékenységek, a korábbi tervek',
    ],
  ])('names what cannot be read: %j', (counts, said) => {
    expect(restore.lost(counts)).toBe(said);
  });
});

it('says what a delete takes and what stays', () => {
  const { disconnects, ...words } = remove;
  expect(words).toEqual({
    title: 'Adataim törlése',
    confirm: 'Minden adat törlése',
    deleting: 'Törlés…',
    unreadable:
      'Néhány adatodat nem sikerült beolvasni, de még megvannak. Mielőtt törlöd őket, zárd be a Plan Says Runt, és nyisd meg újra.',
    from: {
      iPhone: 'Törlődnek erről az iPhone-ról',
      browser: 'Törlődnek ebből a böngészőből',
    },
    what: 'A terveid, a futásaid, az edzettségi előzményeid és a beállításaid',
    fromWatch: 'Törlődnek az órádról',
    watchWhat: 'A Plan Says Run által beütemezett edzések',
    calendarWhat: 'Az edzések, amelyeket a Plan Says Run a saját naptárába írt',
    kept: 'Nem törlődnek',
    keptWhat: {
      iPhone:
        'Az Egészség appban lévő futások, az exportált fájljaid és az iPhone biztonsági mentései',
      browser: 'Az exportált fájljaid',
    },
    final: 'Ezt nem lehet visszavonni.',
    failed: 'Nem sikerült törölni az adataidat. Semmi nem változott.',
  });
  expect(disconnects('run.example.com')).toBe(
    'Ezzel ezt a szervert is leválasztod: run.example.com. A szerver megtartja a saját másolatát.',
  );
});
