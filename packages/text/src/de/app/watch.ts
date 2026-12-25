import type { WatchErrorCode } from '../../codes.js';
import type { Text } from '../../text.js';

// The way the Watch app names it. „Training“ is its name of the Workout app
const WATCH_ACCESS = 'Apps › Training › Verbundene Apps';

const UNREACHABLE = 'Es ist keine Apple Watch erreichbar. Prüfe, ob eine gekoppelt ist.';
const NOT_SENT =
  'Das Senden an deine Watch hat nicht geklappt. Plan Says Run versucht es erneut, wenn du die App das nächste Mal öffnest.';

const ON_YOUR_WATCH = 'Läufe auf deiner Apple Watch';

const ERRORS: Record<WatchErrorCode, string> = {
  notAuthorized: `Erlaube Plan Says Run in der Watch-App: ${WATCH_ACCESS}.`,
  unsupported: UNREACHABLE,
  invalidWorkout: NOT_SENT,
  failed: NOT_SENT,
};

// Workouts on the Apple Watch: iPhone only
export const WATCH: Text['watch'] = {
  run: {
    ...ERRORS,
    off: 'Die Synchronisierung mit der Apple Watch ist aus.',
    sent: 'An deine Apple Watch gesendet',
    weekBefore: 'Kommt in der Woche davor auf deine Watch',
    notSent: 'Öffne Plan Says Run, um den Lauf an deine Watch zu senden.',
  },
  turnOn: 'Einschalten',
  title: 'Einheiten auf deiner Watch',
  refused: {
    notAuthorized: `Plan Says Run darf keine Einheiten zu deiner Watch hinzufügen. Erlaube es in der Watch-App: ${WATCH_ACCESS}.`,
    noWatch: 'Mit diesem iPhone ist keine Apple Watch gekoppelt.',
    unsupported: UNREACHABLE,
  },
  clearFailed:
    'Die Einheiten ließen sich nicht von deiner Watch entfernen. Plan Says Run versucht es erneut.',
  permission: {
    workoutsAndRuns: {
      title: ON_YOUR_WATCH,
      body: [
        'Plan Says Run bringt die Läufe der nächsten Woche auf deine Apple Watch, mit Pace-Hinweisen bei Wiederholungen. Beendete Läufe liest Plan Says Run wieder ein und trägt sie für dich ein.',
      ],
    },
    watchDenied: {
      title: ON_YOUR_WATCH,
      body: [
        'Plan Says Run liest deine beendeten Läufe ein und trägt sie in deinen Plan ein.',
        `Auf deine Watch kommen weiterhin keine Einheiten. Erlaube sie in der Watch-App: ${WATCH_ACCESS}.`,
      ],
    },
    noWatch: {
      title: 'Deine beendeten Läufe',
      body: [
        'Plan Says Run liest deine beendeten Läufe aus Apple Health, egal welche App sie dort gespeichert hat. Danach kannst du jeden mit deinem Plan verknüpfen.',
      ],
    },
  },
};
