import { textFor } from '../../text.js';

const { run } = textFor('de').progress;

it('has the labels of the page', () => {
  expect(run).toMatchObject({
    location: { outdoor: 'Draußen', indoor: 'Drinnen' },
    figure: {
      distance: 'Distanz',
      time: 'Zeit',
      averagePace: 'Ø Pace',
      averageHr: 'Ø Puls',
      effort: 'Intensität',
      climb: 'Bergauf',
      descent: 'Bergab',
    },
    planned: 'Geplant',
    trackUnreadable: 'Die Details dieses Laufs ließen sich nicht lesen.',
    source: 'Quelle',
    missing: 'Diesen Lauf gibt es nicht mehr.',
    reps: {
      heading: 'Geplant und gelaufen',
      column: { rep: 'Wdh.', pace: 'Pace', target: 'Ziel', result: 'Ergebnis' },
      verdict: { inBand: 'passt', fast: 'schnell', slow: 'langsam' },
    },
    splits: {
      heading: 'Zwischenzeiten',
      unit: { km: 'Km', mi: 'Meile' },
      pace: 'Pace',
      hr: 'Puls',
    },
    bestEfforts: {
      heading: 'Bestzeiten',
      record: 'Dein Rekord',
      indoorNote:
        'Die Distanz kommt von deiner Uhr, deshalb zählen diese Zeiten nicht als Rekorde.',
    },
    heartRate: { heading: 'Puls', average: 'Schnitt', max: 'Max.' },
    zones: {
      heading: 'Herzfrequenzzonen',
      edit: 'Zonen bearbeiten',
      setUp: 'Maximale Herzfrequenz festlegen',
    },
    link: 'Mit einem geplanten Lauf verknüpfen',
  });
});

it('names a rep under its column', () => {
  expect([1, 5, 12].map(run.reps.name)).toEqual(['1.', '5.', '12.']);
});

it('gives the target of a rep in the unit, faster first', () => {
  const band = { minKph: 12, maxKph: 15 };
  expect(run.reps.target(band, 'km')).toBe('4:00–5:00');
  expect(run.reps.target(band, 'mi')).toBe('6:26–8:03');
});

it('rates the effort out of ten', () => {
  expect(run.effort(7)).toEqual([
    { text: '7', num: true },
    { text: '/10', num: false },
  ]);
});

it('names a split and its change', () => {
  expect(run.splits.name({ index: 3, distanceM: 1000 }, 'km')).toBe('3');
  expect(run.splits.name({ index: 3, distanceM: 420 }, 'km')).toBe('0,42');
  expect(run.splits.change(12, 'km')).toBe('−0:12');
});

it('describes the heart rate chart', () => {
  expect(run.heartRate.chart('distance', 152, 171)).toBe(
    'Puls über die Distanz, im Schnitt 152 bpm, maximal 171 bpm',
  );
  expect(run.heartRate.chart('time', 140, 165)).toBe(
    'Puls über die Zeit, im Schnitt 140 bpm, maximal 165 bpm',
  );
});

it('names a zone and its share', () => {
  expect([1, 5].map(run.zones.name)).toEqual(['Zone 1', 'Zone 5']);
  expect(run.zones.short(3)).toBe('Z3');
  expect([0, 45].map(run.zones.share)).toEqual(['0 %', '45 %']);
});

it('says what unlinking does', () => {
  expect(run.unlink.from('tempo-split')).toBe('Verknüpfung lösen: Tempodauerlauf in Blöcken');
  expect(run.unlink.title).toBe('Verknüpfung dieses Laufs lösen?');
  expect(run.unlink.confirm).toBe('Verknüpfung lösen');
  expect(run.unlink.body('easy', true)).toBe(
    'Lockerer Lauf: Die Einheit bleibt erledigt, mit deinem eigenen Eintrag. Der Lauf bleibt unter „Aktivität“.',
  );
  expect(run.unlink.body('reps-400', false)).toBe(
    '400er-Wiederholungen: Die Einheit ist dann wieder offen. Der Lauf bleibt unter „Aktivität“.',
  );
});

it('says what deleting a run does, linked or not', () => {
  expect(run.delete.open).toBe('Lauf löschen');
  expect(run.delete.title).toBe('Diesen Lauf löschen?');
  expect(run.delete.confirm).toBe('Löschen');
  expect(run.delete.body(true)).toBe(
    'Seine Strecke und seine Herzfrequenz werden entfernt. Die Einheit bleibt erledigt.',
  );
  expect(run.delete.body(false)).toBe('Seine Strecke und seine Herzfrequenz werden entfernt.');
});
