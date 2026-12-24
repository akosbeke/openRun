import type {
  Device,
  LeftByDelete,
  RefusalReason,
  SyncedChange,
  SyncedOperation,
} from '../../codes.js';
import type { Shared } from '../../en/app/shared.js';
import type { ChangeContext, ChangeText } from '../../en/changes.js';
import type { ProblemText } from '../../en/problems.js';
import type { Format } from '../../format.js';
import type { Text } from '../../text.js';
import { serverText } from './dataServer.js';
import { exportText, removeText, restoreText } from './dataTransfer.js';

const OPERATIONS: Record<SyncedOperation, string> = {
  undo: 'Visszavonás',
  dismissSuggestion: 'Javaslat elvetése',
  logSession: 'Edzés naplózása',
  startPlan: 'Új terv',
  lineUp: 'Következő terv',
  removeLined: 'Következő terv törlése',
  dismissGoal: 'Célválasztás elvetése',
  setRaceResult: 'Versenyeredmény',
  advance: 'Következő terv indulása',
  setUnit: 'Mértékegység',
  setHr: 'Pulzusbeállítás',
  setStartTime: 'Kezdési idő',
  recordRuns: 'Futás rögzítése',
  deleteRuns: 'Futások törlése',
  linkRun: 'Futás összekapcsolása',
  unlinkRun: 'Összekapcsolás megszüntetése',
  recordActivities: 'Tevékenység rögzítése',
  deleteActivities: 'Tevékenységek törlése',
  importRuns: 'Futások importálása',
};

const DELETED: Record<Device, string> = {
  iPhone: 'Az adataidat töröltük erről az iPhone-ról.',
  browser: 'Az adataidat töröltük ebből a böngészőből.',
};

// After DELETED
const LEFT: Record<LeftByDelete, string> = {
  watch: 'Az órádon még maradhattak edzések. A Plan Says Run továbbra is próbálja törölni őket.',
  calendar:
    'Az edzéseid naptára még megmaradhatott, és az app listája is a naptár bejegyzéseiről. A Plan Says Run továbbra is próbálja törölni őket.',
  watchAndCalendar:
    'Az órádon még maradhattak edzések. Ezen az iPhone-on megmaradhatott az edzéseid naptára, és az app listája is a naptár bejegyzéseiről. A Plan Says Run továbbra is próbálja törölni őket.',
};

// A connect and a restore need everything stored here
const UNREADABLE_HERE =
  'Néhány mentett fájlt most nem lehet beolvasni. Nyisd meg újra a Plan Says Runt, és próbáld újra.';

const UNDONE: Record<Device, string> = {
  iPhone: 'Hiba történt, ezért ezen a telefonon visszavontuk.',
  browser: 'Hiba történt, ezért visszavontuk.',
};

const OLD_DATA =
  'A korábbi tesztverziók olyan formában mentették a terveket, amelyet ez a verzió nem tud beolvasni. Töröld az adatokat erről az eszközről, és állítsd be újra a Plan Says Runt.';

// The runner's data: their server, export, restore and delete, and what could not be read or saved
export function dataText(
  f: Format,
  shared: Shared,
  change: ChangeText,
  problem: ProblemText,
): Text['data'] {
  const changeName = (made: SyncedChange, context: ChangeContext): string =>
    'note' in made ? change(made.note, context) : OPERATIONS[made.op];

  const refusal = (reason: RefusalReason, context: ChangeContext, device: Device): string => {
    if (reason === 'notAllowed') return 'A szervereden lévő terv ezt nem engedi.';
    if (reason === 'noLongerFits') return 'A mostani tervedbe már nem illik bele.';
    // The sentence of problem says that the plan is unchanged, but this change was made here
    if (reason.code === 'general') return UNDONE[device];
    return problem(reason, context.unit);
  };

  return {
    changeName,
    server: serverText(f, shared, changeName, UNREADABLE_HERE),
    exports: exportText,
    restore: restoreText(f, shared, UNREADABLE_HERE),
    remove: removeText,

    notice: {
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
      startTimesUnreadable:
        'A mentett kezdési időket nem sikerült beolvasni. Állítsd be őket újra.',
      archiveFailed:
        'A befejezett tervedet nem sikerült a korábbi tervek közé menteni. Szabadíts fel helyet ezen az eszközön, vagy nyisd meg újra az appot, és újra megpróbáljuk.',
      resultUnarchived:
        'Az eredményedet a tervedben elmentettük, de a korábbi tervekhez nem sikerült hozzáadni.',
      deleteFailed:
        'Az adataid törlését nem sikerült befejezni. Nyisd meg újra a Plan Says Runt, és újra megpróbáljuk.',
      deleted: (device, left) =>
        left === undefined ? DELETED[device] : `${DELETED[device]} ${LEFT[left]}`,
      refused: (made, reason, context, device) =>
        `Ezt a módosítást nem sikerült végrehajtani a szervereden lévő terven: „${changeName(made, context)}”. ${refusal(reason, context, device)}`,
    },

    otherVersion: {
      older: {
        title: 'Ezek az adatok egy korábbi Plan Says Runból származnak',
        body: (device) =>
          device === 'iPhone'
            ? `${OLD_DATA} A futásaidat az Egészség appból újra be lehet olvasni.`
            : OLD_DATA,
        action: 'Törlés és újbóli beállítás',
      },
      newer: {
        title: 'Ezek az adatok egy újabb Plan Says Runból származnak',
        body: 'Frissítsd a Plan Says Runt, hogy megnyithasd őket.',
      },
    },
  };
}
