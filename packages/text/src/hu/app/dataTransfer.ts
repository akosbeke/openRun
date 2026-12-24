import type { LostData, RestoreProblem } from '../../codes.js';
import type { Shared } from '../../en/app/shared.js';
import type { Format } from '../../format.js';
import { lostNames } from '../../lostData.js';
import { planLine } from '../../restoredPlan.js';
import type { Text } from '../../text.js';
import { ACTIVITY_TAB } from './fragments.js';

type RestoreText = Text['data']['restore'];

export const exportText: Text['data']['exports'] = {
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
};

const RESTORE_PROBLEMS: Record<Exclude<RestoreProblem, 'unreadableHere'>, string> = {
  notExport: 'Ez nem Plan Says Run-export.',
  older:
    'Ez a fájl a Plan Says Run egy korábbi tesztverziójából származik, ezért nem lehet visszaállítani.',
  newer: 'Ez a fájl egy újabb Plan Says Runból származik. Előbb frissítsd az appot.',
  failed: 'Nem sikerült visszaállítani. Semmi nem változott.',
  tooBig: 'Ez a fájl túl nagy ennek a böngészőnek a tárhelyéhez. iPhone-on állítsd vissza.',
};

const aRaceResult = () => 'egy versenyeredmény';

// In the order they are listed
const LOST: Record<LostData, (n: number) => string> = {
  run: (n) => `${n} futás`,
  activity: (n) => `${n} tevékenység`,
  track: (n) => `${n} futás részletei`,
  pastPlan: (n) => `${n} korábbi terv`,
  history: (n) => `${n} módosítás`,
  log: (n) => `${n} naplóbejegyzés`,
  nextPlan: () => 'a következő terv',
  linedUp: () => 'a beállított következő terv',
  raceResult: aRaceResult,
  racePlanId: aRaceResult,
  fitness: () => 'az edzettségi előzmények',
  startTimes: () => 'a kezdési idők',
  unit: () => 'a mértékegység',
  theme: () => 'a téma',
  language: () => 'a nyelv',
  heartRate: () => 'a pulzusbeállítások',
  runs: () => 'a futások',
  activities: () => 'a tevékenységek',
  pastPlans: () => 'a korábbi tervek',
};

export function restoreText(f: Format, { planName }: Shared, unreadableHere: string): RestoreText {
  const plan = planLine(f, planName);
  const added = (n: number) => `${n} hozzáadva`;

  return {
    title: 'Visszaállítás fájlból',
    disconnectFirst: 'Ha fájlból szeretnél visszaállítani, előbb válaszd le a szervert.',
    reading: 'Beolvasás…',
    restoring: 'Visszaállítás…',
    confirm: 'Visszaállítás',
    problem: { ...RESTORE_PROBLEMS, unreadableHere },

    saved: (date) => `Mentve: ${f.date(date, 'long')}`,
    label: {
      plan: 'A terved',
      pastPlans: 'Korábbi tervek',
      runs: 'Futások',
      activities: 'Tevékenységek',
      startTimes: 'Kezdési idők',
      unlogged: 'A fájl mentése után',
      lost: 'Nem olvasható be',
    },
    plan,
    toPastPlans: (line, unit) =>
      `Az itteni terved a korábbi tervek közé kerül: ${plan(line, unit)}`,
    noPlan: (why, planHere) => {
      const what =
        why === 'none'
          ? 'Ebben a fájlban nincs terv.'
          : 'Az ebben a fájlban lévő tervet nem lehet beolvasni.';
      return planHere ? `${what} Az itteni terved megmarad.` : what;
    },
    pastPlans: added,
    runs: (n, here) => (here > 0 ? `${added(n)} · ${here} már itt van` : added(n)),
    activities: (n, listUnreadable) => {
      if (!listUnreadable) return added(n);
      return n > 0
        ? `Az itteni listát nem lehet beolvasni, ezért lecseréljük · ${added(n)}`
        : 'Az itteni listát nem lehet beolvasni';
    },
    startTimes: (n) => `${n} itteni kezdési idő törlődik vagy megváltozik`,
    unlogged: (n) =>
      `${n} futás megmarad ${ACTIVITY_TAB.in}, de a visszaállított tervben nem lesz teljesítettként jelölve`,
    lost: (counts) => lostNames(LOST, counts),
    incomplete: 'Néhány adat már akkor hiányzott, amikor ez a fájl készült.',
  };
}

export const removeText: Text['data']['remove'] = {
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
  disconnects: (host) =>
    `Ezzel ezt a szervert is leválasztod: ${host}. A szerver megtartja a saját másolatát.`,
  final: 'Ezt nem lehet visszavonni.',
  failed: 'Nem sikerült törölni az adataidat. Semmi nem változott.',
};
