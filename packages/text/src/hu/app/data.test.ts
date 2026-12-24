import type { Problem } from '@plansays/engine';
import type { SyncedOperation } from '../../codes.js';
import { textFor } from '../../text.js';

const { data } = textFor('hu');
const context = { unit: 'km', today: '2026-12-16' } as const;

it('names a change by its note', () => {
  expect(data.changeName({ note: { kind: 'goalTime', timeS: 3000 } }, context)).toBe(
    'Célidő: 50:00',
  );
});

it.each<[SyncedOperation, string]>([
  ['undo', 'Visszavonás'],
  ['dismissSuggestion', 'Javaslat elvetése'],
  ['logSession', 'Edzés naplózása'],
  ['startPlan', 'Új terv'],
  ['lineUp', 'Következő terv'],
  ['removeLined', 'Következő terv törlése'],
  ['dismissGoal', 'Célválasztás elvetése'],
  ['setRaceResult', 'Versenyeredmény'],
  ['advance', 'Következő terv indulása'],
  ['setUnit', 'Mértékegység'],
  ['setHr', 'Pulzusbeállítás'],
  ['setStartTime', 'Kezdési idő'],
  ['recordRuns', 'Futás rögzítése'],
  ['deleteRuns', 'Futások törlése'],
  ['linkRun', 'Futás összekapcsolása'],
  ['unlinkRun', 'Összekapcsolás megszüntetése'],
  ['recordActivities', 'Tevékenység rögzítése'],
  ['deleteActivities', 'Tevékenységek törlése'],
  ['importRuns', 'Futások importálása'],
])('names the operation %s', (op, said) => {
  expect(data.changeName({ op }, context)).toBe(said);
});

const moveRace: Problem = { code: 'move-race' };
const general: Problem = { code: 'general' };
it.each([
  ['notAllowed', 'A szervereden lévő terv ezt nem engedi.'],
  ['noLongerFits', 'A mostani tervedbe már nem illik bele.'],
  [general, 'Hiba történt, ezért ezen a telefonon visszavontuk.'],
  [moveRace, 'A versenyt nem lehet áthelyezni.'],
] as const)('says why the server refused a change: %j', (reason, why) => {
  expect(data.notice.refused({ op: 'logSession' }, reason, context, 'iPhone')).toBe(
    `Ezt a módosítást nem sikerült végrehajtani a szervereden lévő terven: „Edzés naplózása”. ${why}`,
  );
  expect(data.notice.refused({ note: { kind: 'goalTime' } }, reason, context, 'iPhone')).toBe(
    `Ezt a módosítást nem sikerült végrehajtani a szervereden lévő terven: „Célidő törölve”. ${why}`,
  );
});

it('speaks of no phone when a change made in a browser is undone', () => {
  const said = data.notice.refused({ op: 'logSession' }, general, context, 'browser');
  expect(said).toContain('Hiba történt, ezért visszavontuk.');
});

it.each([
  ['iPhone', undefined, 'Az adataidat töröltük erről az iPhone-ról.'],
  ['browser', undefined, 'Az adataidat töröltük ebből a böngészőből.'],
  [
    'iPhone',
    'watch',
    'Az adataidat töröltük erről az iPhone-ról. Az órádon még maradhattak edzések. A Plan Says Run továbbra is próbálja törölni őket.',
  ],
  [
    'iPhone',
    'calendar',
    'Az adataidat töröltük erről az iPhone-ról. Az edzéseid naptára még megmaradhatott, és az app listája is a naptár bejegyzéseiről. A Plan Says Run továbbra is próbálja törölni őket.',
  ],
  [
    'iPhone',
    'watchAndCalendar',
    'Az adataidat töröltük erről az iPhone-ról. Az órádon még maradhattak edzések. Ezen az iPhone-on megmaradhatott az edzéseid naptára, és az app listája is a naptár bejegyzéseiről. A Plan Says Run továbbra is próbálja törölni őket.',
  ],
] as const)('says the data is deleted from the %s (left: %s)', (device, left, said) => {
  expect(data.notice.deleted(device, left)).toBe(said);
});

it('says what could not be read, saved or deleted', () => {
  expect(data.notice).toMatchObject({
    planUnreadable:
      'A mentett tervedet nem sikerült beolvasni. Ha szeretnéd, bármikor indíthatsz új tervet.',
    unreadable:
      'Néhány mentett adatodat nem sikerült beolvasni. Semmi nem törlődött, de amit most módosítasz, nem mentjük el. Zárd be a Plan Says Runt, és nyisd meg újra.',
    notSaving: {
      blocked:
        'A Plan Says Run most nem tud menteni ezen az eszközön. Ha bezárod, a módosításaid elvesznek. Szabadíts fel egy kis helyet, aztán térj vissza ide.',
      changed:
        'A Plan Says Runban egy másik lapon változott valami. Töltsd újra az oldalt, hogy lásd. Amit itt módosítasz, azt nem lehet elmenteni.',
    },
    unsaved: 'Nem sikerült menteni ezen az eszközön. Ha bezárod az appot, ez a módosítás elvész.',
    logUnsaved:
      'Az edzettségi előzményeidet nem sikerült menteni. A terved alapján újra kiszámoljuk őket.',
    startTimesUnreadable: 'A mentett kezdési időket nem sikerült beolvasni. Állítsd be őket újra.',
    archiveFailed:
      'A befejezett tervedet nem sikerült a korábbi tervek közé menteni. Szabadíts fel helyet ezen az eszközön, vagy nyisd meg újra az appot, és újra megpróbáljuk.',
    resultUnarchived:
      'Az eredményedet a tervedben elmentettük, de a korábbi tervekhez nem sikerült hozzáadni.',
    deleteFailed:
      'Az adataid törlését nem sikerült befejezni. Nyisd meg újra a Plan Says Runt, és újra megpróbáljuk.',
  });
});

it('says that the stored data is of another version', () => {
  const { older, newer } = data.otherVersion;
  expect(older.title).toBe('Ezek az adatok egy korábbi Plan Says Runból származnak');
  expect(older.body('browser')).toBe(
    'A korábbi tesztverziók olyan formában mentették a terveket, amelyet ez a verzió nem tud beolvasni. Töröld az adatokat erről az eszközről, és állítsd be újra a Plan Says Runt.',
  );
  expect(older.body('iPhone')).toBe(
    'A korábbi tesztverziók olyan formában mentették a terveket, amelyet ez a verzió nem tud beolvasni. Töröld az adatokat erről az eszközről, és állítsd be újra a Plan Says Runt. A futásaidat az Egészség appból újra be lehet olvasni.',
  );
  expect(older.action).toBe('Törlés és újbóli beállítás');
  expect(newer).toEqual({
    title: 'Ezek az adatok egy újabb Plan Says Runból származnak',
    body: 'Frissítsd a Plan Says Runt, hogy megnyithasd őket.',
  });
});
