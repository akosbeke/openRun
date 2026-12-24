import type { PlanRequest } from '@plansays/engine';
import { RUNNERS } from '../../../../engine/src/fixtures/runners.js';
import type { LostData } from '../../codes.js';
import { textFor } from '../../text.js';

const { exports, restore, remove } = textFor('de').data;
const race = RUNNERS.benchmark as Extract<PlanRequest, { kind: 'race' }>;
const named = { ...race, race: { ...race.race, name: 'Rund um Wien' } };

it('names each export and what is wrong with one', () => {
  expect(exports).toEqual({
    note: 'Die Dateien enthalten deine Herzfrequenz und deinen Trainingsverlauf. Sie landen nur dort, wo du sie speicherst.',
    json: { title: 'Alles exportieren', format: 'JSON' },
    csv: { title: 'Läufe exportieren', format: 'CSV' },
    current: 'Jetzigen Stand exportieren',
    preparing: 'Wird vorbereitet …',
    problem: {
      gaps: 'Einige Daten ließen sich nicht lesen und fehlen in der Datei.',
      failed:
        'Die Datei ließ sich nicht erstellen. Versuche es erneut und gib etwas Speicherplatz frei, wenn es weiter nicht klappt.',
    },
  });
});

describe('restore', () => {
  it('names its steps and says why it failed', () => {
    expect(restore).toMatchObject({
      title: 'Aus einer Datei wiederherstellen',
      disconnectFirst:
        'Trenne die Verbindung zu deinem Server, um aus einer Datei wiederherzustellen.',
      reading: 'Wird gelesen …',
      restoring: 'Wird wiederhergestellt …',
      confirm: 'Wiederherstellen',
      problem: {
        notExport: 'Das ist kein Export von Plan Says Run.',
        older:
          'Diese Datei stammt aus einer früheren Testversion von Plan Says Run und lässt sich nicht wiederherstellen.',
        newer:
          'Diese Datei stammt aus einer neueren Version von Plan Says Run. Aktualisiere zuerst die App.',
        failed: 'Das Wiederherstellen hat nicht geklappt. Es wurde nichts geändert.',
        tooBig:
          'Diese Datei ist zu groß für den Speicher dieses Browsers. Stelle sie auf einem iPhone wieder her.',
        unreadableHere:
          'Einige gespeicherte Dateien lassen sich gerade nicht lesen. Öffne Plan Says Run neu und versuche es erneut.',
      },
      label: {
        plan: 'Dein Plan',
        pastPlans: 'Frühere Pläne',
        runs: 'Läufe',
        activities: 'Aktivitäten',
        startTimes: 'Startzeiten',
        unlogged: 'Seit dem Speichern dieser Datei',
        lost: 'Nicht lesbar',
      },
      incomplete: 'Beim Speichern dieser Datei fehlten schon einige Daten.',
    });
    expect(restore.saved('2026-12-09')).toBe('Gespeichert: Mittwoch, 9. Dezember 2026');
  });

  it('names the plan of the file, and the plan here that it replaces', () => {
    const dated = { request: named, end: '2027-05-02' } as const;
    expect(restore.plan(dated, 'km')).toBe('Rund um Wien · Sonntag, 2. Mai 2027');
    expect(restore.plan({ request: named }, 'km')).toBe('Rund um Wien');
    expect(restore.toPastPlans(dated, 'km')).toBe(
      'Kommt zu den früheren Plänen: Rund um Wien · Sonntag, 2. Mai 2027',
    );
    expect(restore.toPastPlans({ request: named }, 'km')).toBe(
      'Kommt zu den früheren Plänen: Rund um Wien',
    );
  });

  it.each([
    ['none', true, 'Diese Datei enthält keinen Plan. Dein Plan hier bleibt.'],
    ['none', false, 'Diese Datei enthält keinen Plan.'],
    ['unreadable', true, 'Der Plan in dieser Datei lässt sich nicht lesen. Dein Plan hier bleibt.'],
    ['unreadable', false, 'Der Plan in dieser Datei lässt sich nicht lesen.'],
  ] as const)('restores no plan: %s, one here: %s', (why, planHere, said) => {
    expect(restore.noPlan(why, planHere)).toBe(said);
  });

  it.each([
    [0, 0, '0 hinzugefügt'],
    [1, 0, '1 hinzugefügt'],
    [2, 1, '2 hinzugefügt · 1 schon hier'],
    [12, 214, '12 hinzugefügt · 214 schon hier'],
  ])('counts runs: %s added, %s here', (added, here, said) => {
    expect(restore.runs(added, here)).toBe(said);
  });

  it('counts past plans', () => {
    expect([1, 2].map(restore.pastPlans)).toEqual(['1 hinzugefügt', '2 hinzugefügt']);
  });

  it.each([
    [3, false, '3 hinzugefügt'],
    [3, true, 'Die Liste hier lässt sich nicht lesen und wird ersetzt · 3 hinzugefügt'],
    [0, true, 'Die Liste hier lässt sich nicht lesen'],
  ])('counts activities: %s added, list here unreadable: %s', (added, unreadable, said) => {
    expect(restore.activities(added, unreadable)).toBe(said);
  });

  it('counts the start times that go or change', () => {
    expect([1, 2].map(restore.startTimes)).toEqual([
      '1 Startzeit hier wird gelöscht oder geändert',
      '2 Startzeiten hier werden gelöscht oder geändert',
    ]);
  });

  it('counts runs without a log', () => {
    expect([1, 2, 5].map(restore.unlogged)).toEqual([
      '1 Lauf bleibt unter „Aktivität“, ist aber nicht im Plan eingetragen',
      '2 Läufe bleiben unter „Aktivität“, sind aber nicht im Plan eingetragen',
      '5 Läufe bleiben unter „Aktivität“, sind aber nicht im Plan eingetragen',
    ]);
  });

  it.each<[Partial<Record<LostData, number>>, string]>([
    [
      { run: 1, activity: 2, track: 1, pastPlan: 2, history: 1, log: 2 },
      '1 Lauf, 2 Aktivitäten, Details zu 1 Lauf, 2 frühere Pläne, 1 Änderung, 2 Einträge',
    ],
    [{ raceResult: 2 }, 'ein Wettkampfergebnis'],
    [{ racePlanId: 1 }, 'ein Wettkampfergebnis'],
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
      '2 Läufe, 1 Aktivität, Details zu 3 Läufen, 1 früherer Plan, 2 Änderungen, 1 Eintrag, der nächste Plan, der vorgemerkte Plan, ein Wettkampfergebnis, der Formverlauf, die Startzeiten, die Maßeinheit, das Design, die Sprache, die Herzfrequenz-Einstellungen, die Läufe, die Aktivitäten, die früheren Pläne',
    ],
  ])('names what cannot be read: %j', (counts, said) => {
    expect(restore.lost(counts)).toBe(said);
  });
});

it('says what a delete takes and what stays', () => {
  const { disconnects, ...words } = remove;
  expect(words).toEqual({
    title: 'Meine Daten löschen',
    confirm: 'Alles löschen',
    deleting: 'Wird gelöscht …',
    unreadable:
      'Einige deiner Daten ließen sich nicht lesen, sind aber noch da. Bevor du sie löschst, schließe Plan Says Run und öffne es wieder.',
    from: {
      iPhone: 'Wird von diesem iPhone gelöscht',
      browser: 'Wird aus diesem Browser gelöscht',
    },
    what: 'Deine Pläne, deine Läufe, dein Formverlauf und deine Einstellungen',
    fromWatch: 'Wird von deiner Watch entfernt',
    watchWhat: 'Die Einheiten, die Plan Says Run geplant hat',
    calendarWhat: 'Die Einheiten, die Plan Says Run in seinen Kalender eingetragen hat',
    kept: 'Wird nicht gelöscht',
    keptWhat: {
      iPhone: 'Läufe in Apple Health, von dir exportierte Dateien und iPhone-Backups',
      browser: 'Von dir exportierte Dateien',
    },
    final: 'Das lässt sich nicht rückgängig machen.',
    failed: 'Deine Daten ließen sich nicht löschen. Es wurde nichts geändert.',
  });
  expect(disconnects('run.example.com')).toBe(
    'Das trennt auch die Verbindung zu „run.example.com“. Der Server behält seine Kopie.',
  );
});
