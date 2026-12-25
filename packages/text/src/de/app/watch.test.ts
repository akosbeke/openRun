import { textFor } from '../../text.js';

const { watch } = textFor('de');

const UNREACHABLE = 'Es ist keine Apple Watch erreichbar. Prüfe, ob eine gekoppelt ist.';
const NOT_SENT =
  'Das Senden an deine Watch hat nicht geklappt. Plan Says Run versucht es erneut, wenn du die App das nächste Mal öffnest.';

it('says how a run stands with the Watch', () => {
  expect(watch.run).toEqual({
    off: 'Die Synchronisierung mit der Apple Watch ist aus.',
    sent: 'An deine Apple Watch gesendet',
    weekBefore: 'Kommt in der Woche davor auf deine Watch',
    notSent: 'Öffne Plan Says Run, um den Lauf an deine Watch zu senden.',
    notAuthorized: 'Erlaube Plan Says Run in der Watch-App: Apps › Training › Verbundene Apps.',
    unsupported: UNREACHABLE,
    invalidWorkout: NOT_SENT,
    failed: NOT_SENT,
  });
  expect(watch.turnOn).toBe('Einschalten');
  expect(watch.title).toBe('Einheiten auf deiner Watch');
});

it('says why workouts cannot go to the Watch', () => {
  expect(watch.refused).toEqual({
    notAuthorized:
      'Plan Says Run darf keine Einheiten zu deiner Watch hinzufügen. Erlaube es in der Watch-App: Apps › Training › Verbundene Apps.',
    noWatch: 'Mit diesem iPhone ist keine Apple Watch gekoppelt.',
    unsupported: UNREACHABLE,
  });
  expect(watch.clearFailed).toBe(
    'Die Einheiten ließen sich nicht von deiner Watch entfernen. Plan Says Run versucht es erneut.',
  );
});

it('says what each permission is for', () => {
  expect(watch.permission).toEqual({
    workoutsAndRuns: {
      title: 'Läufe auf deiner Apple Watch',
      body: [
        'Plan Says Run bringt die Läufe der nächsten Woche auf deine Apple Watch, mit Pace-Hinweisen bei Wiederholungen. Beendete Läufe liest Plan Says Run wieder ein und trägt sie für dich ein.',
      ],
    },
    watchDenied: {
      title: 'Läufe auf deiner Apple Watch',
      body: [
        'Plan Says Run liest deine beendeten Läufe ein und trägt sie in deinen Plan ein.',
        'Auf deine Watch kommen weiterhin keine Einheiten. Erlaube sie in der Watch-App: Apps › Training › Verbundene Apps.',
      ],
    },
    noWatch: {
      title: 'Deine beendeten Läufe',
      body: [
        'Plan Says Run liest deine beendeten Läufe aus Apple Health, egal welche App sie dort gespeichert hat. Danach kannst du jeden mit deinem Plan verknüpfen.',
      ],
    },
  });
});
