import { textFor } from '../../text.js';

const { settings } = textFor('de');

it('names the groups and rows', () => {
  expect(settings).toMatchObject({
    group: {
      you: 'Über dich',
      watchAndHealth: 'Watch und Health',
      appearance: 'Darstellung',
      about: 'Info',
    },
    unit: { label: 'Maßeinheiten', option: { km: 'km', mi: 'Meilen' } },
    planStillIn: { km: 'Dein Plan ist noch in km', mi: 'Dein Plan ist noch in Meilen' },
    changePlanUnit: 'Ändern',
    zonesRow: {
      title: 'Pulszonen',
      from: { set: 'Von dir festgelegt', age: 'Nach deinem Alter' },
      notSet: 'Nicht festgelegt',
    },
    noServer: 'Nicht verbunden',
    theme: { label: 'Design', option: { system: 'System', light: 'Hell', dark: 'Dunkel' } },
    language: {
      label: 'Sprache',
      sameAs: { iPhone: 'Wie das Telefon', browser: 'Wie der Browser' },
    },
    source: { title: 'Quellcode und Lizenz', licence: 'MPL-2.0' },
  });
  expect(settings.zonesRow.max(198)).toBe('Max. 198');
  expect(settings.footer('0.1.0')).toBe('Plan Says Run 0.1.0 · Open Source · kein Tracking');
});

describe('heart rate zones', () => {
  const { zones } = settings;

  it('has the texts of the page', () => {
    expect(zones).toMatchObject({
      title: 'Pulszonen',
      unit: 'bpm',
      setByYou: 'Von dir festgelegt.',
      saveFailed: 'Das Speichern auf diesem Gerät hat nicht geklappt.',
      notSaved: 'Diese Einstellung lässt sich nicht speichern.',
      intro:
        'Die Zonen richten sich nach deiner maximalen Herzfrequenz. Gib dein Geburtsdatum ein, dann schätzt Plan Says Run sie. Oder gib deinen Maximalwert ein, wenn du ihn kennst.',
      birthDate: 'Geburtsdatum',
      or: 'oder',
      use: 'Plan Says Run teilt damit deine Läufe in Zonen ein und misst, wie anstrengend deine Aktivitäten waren. Die Angabe bleibt auf diesem Gerät oder auf deinem eigenen Server, wenn du einen verbindest.',
      maxHr: {
        label: 'Maximale Herzfrequenz',
        lower: 'Maximale Herzfrequenz senken',
        raise: 'Maximale Herzfrequenz erhöhen',
        clear: 'Maximale Herzfrequenz entfernen',
        backToAge: 'Zurück zum Wert nach deinem Alter',
      },
      restHr: {
        label: 'Ruhepuls',
        lower: 'Ruhepuls senken',
        raise: 'Ruhepuls erhöhen',
        backToDefault: 'Zurück zum Standardwert',
      },
      table: 'Zonen',
      column: { zone: 'Zone', range: 'Bereich', upTo: 'Bis' },
      limitsNote:
        'Die Zonen richten sich nach deiner maximalen Herzfrequenz. Du kannst die Grenzen an deine eigenen anpassen. Wenn du die maximale Herzfrequenz änderst, werden sie zurückgesetzt.',
    });
  });

  it('says where the max heart rate comes from', () => {
    expect(zones.maxHr.fromAge(36, false)).toBe('Nach deinem Alter (36).');
    expect(zones.maxHr.fromAge(36, true)).toBe(
      'Nach deinem Alter (36), mit dem Geburtsdatum aus Health.',
    );
  });

  it('says which resting heart rate is used when none is set', () => {
    expect(zones.restHr.notSet(60)).toBe('Nicht festgelegt, deshalb gilt 60.');
  });

  it('names a zone and the field for its limit', () => {
    expect([1, 5].map(zones.name)).toEqual(['Zone 1', 'Zone 5']);
    expect([1, 4].map(zones.limit)).toEqual(['Zone 1 bis', 'Zone 4 bis']);
  });

  it('gives each of the five zones its range', () => {
    expect(zones.ranges([120, 149, 163, 178])).toEqual([
      'bis 120',
      '121–149',
      '150–163',
      '164–178',
      'ab 179',
    ]);
  });
});

it('says where the heart rate is kept in the web view of a server', () => {
  expect(settings.zones.useOnServer).toBe(
    'Plan Says Run teilt damit deine Läufe in Zonen ein und misst, wie anstrengend deine Aktivitäten waren. Die Angabe liegt auf deinem eigenen Server.',
  );
});
