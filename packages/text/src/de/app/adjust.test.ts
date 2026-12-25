import type { ActivitySession, RaceSession, RunSession, Session } from '@plansays/engine';
import { textFor } from '../../text.js';

const { adjust } = textFor('de');

it('lists what can be changed about the plan', () => {
  expect(adjust.title).toBe('Plan anpassen');
  expect(adjust.note).toBe('Du siehst jede Änderung, bevor sie übernommen wird.');
  expect(adjust.group).toEqual({
    life: 'Wenn etwas dazwischenkommt',
    add: 'Etwas hinzufügen',
    change: 'Den Plan ändern',
  });
  expect(adjust.option).toEqual({
    away: { title: 'Unterwegs', sub: 'Pause oder lockere Läufe, danach sanfter Wiedereinstieg' },
    altitude: { title: 'Höhenaufenthalt', sub: 'Langsamere Paces in der Höhe' },
    ease: { title: 'Nicht ganz fit', sub: 'Leichtere Einheiten für 3–14 Tage' },
    tuneUp: {
      title: 'Testwettkampf hinzufügen',
      row: 'Testwettkampf',
      sub: 'Davor Tapering, danach Erholung',
      noRace: 'Nur für Pläne mit Hauptwettkampf.',
    },
    activity: {
      title: 'Aktivität hinzufügen',
      row: 'Aktivität',
      sub: 'Eine Wanderung, eine Radfahrt, ein Skitag',
    },
    raceTime: {
      title: 'Wettkampfzeit aktualisieren',
      row: 'Wettkampfzeit',
      sub: 'Deine Paces richten sich danach',
    },
    goalTime: { title: 'Zielzeit', sub: 'Für den Wettkampftag. Deine Paces bleiben gleich' },
    days: { title: 'Lauftage ändern', row: 'Lauftage', sub: 'Tage, langer Lauf, Läufe pro Woche' },
    style: { title: 'Umfang und Schwierigkeit', sub: 'Von gleichmäßig bis fordernd' },
  });
});

it('lists what can be changed about a session', () => {
  expect(adjust.sessionTitle).toBe('Diese Einheit ändern');
  expect(adjust.sessionOption).toEqual({
    move: {
      title: 'Auf einen anderen Tag verschieben',
      sub: 'Bis zu eine Woche früher oder später',
      noFreeDay: 'Kein freier Tag zum Verschieben',
    },
    shorten: {
      title: 'Kürzen',
      sub: 'Gleiche Einheit, weniger Zeit',
      timeTrial: 'Ein Testlauf lässt sich nicht kürzen',
      shortest: 'Kürzer geht es nicht',
    },
    heat: {
      title: 'Heißer Tag',
      sub: 'Langsamere Paces wegen der Hitze',
      off: {
        logged: 'Schon eingetragen',
        past: 'Schon vorbei',
        noPaces: 'Ohne Pace-Vorgaben',
      },
    },
    startTime: { title: 'Startzeit', notSet: 'Nicht festgelegt' },
  });
});

it('has the labels that several sheets share', () => {
  const { preview, from, to, starting, date } = adjust;
  expect({ preview, from, to, starting, date }).toEqual({
    preview: 'Vorschau',
    from: 'Von',
    to: 'Bis',
    starting: 'Beginn',
    date: 'Datum',
  });
});

it('says why a date was turned down', () => {
  expect(adjust.noWeekLeft).toBe(
    'In deinem Plan ist keine volle Woche mehr übrig, die sich ändern ließe.',
  );
  expect(adjust.dateProblem).toEqual({
    'date-past': 'Wähle ein Datum ab heute.',
    'date-outside-plan': 'Wähle ein Datum innerhalb deines Plans.',
  });
  expect(adjust.startProblem.past).toBe('Wähle ein Startdatum ab heute.');
  expect(adjust.startProblem.beforePlan('2026-12-01')).toBe('Dein Plan beginnt am 1. Dezember.');
  expect(adjust.startProblem.beforePlan('2027-05-10')).toBe('Dein Plan beginnt am 10. Mai.');
  expect(adjust.startProblem.afterPlan).toBe('Dein Plan endet vor diesem Datum.');
});

it.each([
  [undefined, 'Mo, 21. Dez.'],
  ['today', 'Mo, 21. Dez. (heute)'],
  ['nextWeek', 'Nächsten Mo, 21. Dez.'],
] as const)('names the Monday a change starts from: %s', (when, label) => {
  expect(adjust.startMonday('2026-12-21', when)).toBe(label);
});

it('asks about time away, at altitude and not at 100%', () => {
  expect(adjust.away).toEqual({
    runningQuestion: 'Läufst du, während du unterwegs bist?',
    running: { none: 'Nein, ich mache Pause', easy: 'Ja, nur lockere Läufe' },
  });
  expect(adjust.altitude.elevation).toEqual({ m: 'Höhe in m', ft: 'Höhe in ft' });
  expect(adjust.altitude.hint(2500, 'm')).toBe('Über 2.500 m läufst du nach Intensität und Puls.');
  expect(adjust.altitude.hint(8203, 'ft')).toBe(
    'Über 8.203 ft läufst du nach Intensität und Puls.',
  );
  expect(adjust.ease).toEqual({
    length: 'Dauer',
    fewerDays: 'Weniger Tage',
    moreDays: 'Mehr Tage',
    illHint: 'Wenn du krank bist, mach lieber ganz Pause. Wähle dafür „Unterwegs“.',
  });
});

it('asks about an activity and a tune-up race', () => {
  expect(adjust.activity).toEqual({
    type: 'Aktivität',
    minutes: 'Zeit in Minuten',
    effortHint: 'Optional. „Hart“ heißt, dass du es am nächsten Tag noch spürst.',
    note: 'Ein langer oder harter Lauf direkt davor oder danach wird verschoben oder gekürzt. Du siehst die Änderung vorher.',
  });
  expect(adjust.tuneUp).toEqual({
    name: 'Name',
    distance: 'Distanz',
    other: 'Andere',
    otherDistance: { km: 'Andere Distanz in km', mi: 'Andere Distanz in Meilen' },
    goalTime: 'Zielzeit',
    goalTimeHint: 'Lass das Feld leer, um mit deiner Prognose zu rechnen.',
  });
  expect(adjust.raceResult).toBe('Dein Wettkampfergebnis');
  expect(adjust.goalTime).toEqual({ time: 'Zeit', clear: 'Zielzeit entfernen' });
});

it('has whole sentences for each unit', () => {
  expect(adjust.unit).toEqual({
    title: { km: 'Auch den Plan in Kilometern?', mi: 'Auch den Plan in Meilen?' },
    body: {
      km: 'Die Läufe werden auf runde Kilometer umgeplant, deshalb ändert sich der Wochenumfang ein wenig.',
      mi: 'Die Läufe werden auf runde Meilen umgeplant, deshalb ändert sich der Wochenumfang ein wenig.',
    },
  });
  expect(adjust.shorten.length).toEqual({ km: 'Länge in km', mi: 'Länge in Meilen' });
  expect(adjust.shorten.minutes).toBe('Dauer in Minuten');
});

const run: RunSession = {
  kind: 'run',
  id: '2026-12-31-run-1',
  date: '2026-12-31',
  templateId: 'reps-400',
  nameId: 'reps-400',
  purpose: 'speed',
  quality: true,
  effort: 5,
  why: [],
  estimatedDurationS: 2700,
  estimatedDistanceM: 8000,
  blocks: [],
};
const race: RaceSession = {
  kind: 'race',
  id: '2026-12-31-race-1',
  date: '2026-12-31',
  distanceM: 10_000,
  targetTimeS: 2980,
  effort: 5,
  why: [],
};
const hike: ActivitySession = {
  kind: 'activity',
  id: '2026-12-31-activity-1',
  date: '2026-12-31',
  type: 'hike',
  minutes: 150,
  why: [],
};

describe('the preview of a change', () => {
  const { proposal } = adjust;

  it.each<[string, readonly Session[], string, string, string]>([
    ['none', [], 'Ruhetag', '', 'Ruhetag'],
    ['one', [run], '400er-Wiederholungen', '8 km', '400er-Wiederholungen'],
    [
      'two',
      [hike, race],
      'Wanderung + Wettkampf über 10 km',
      '2 h 30 min · 10 km',
      'Wanderung, Wettkampf über 10 km',
    ],
  ])('names the sessions of a day: %s', (_, sessions, names, sizes, inWeek) => {
    expect(proposal.names(sessions, 'km')).toBe(names);
    expect(proposal.sizes(sessions, 'km')).toBe(sizes);
    expect(adjust.move.day(sessions, 'km')).toBe(inWeek);
  });

  it('sizes them in the unit', () => {
    expect(proposal.sizes([run], 'mi')).toBe('5 mi');
  });

  it('names the weeks that change', () => {
    expect(proposal.weeks(3, 3)).toBe('Woche 3');
    expect(proposal.weeks(3, 6)).toBe('Wochen 3–6');
    expect([1, 10].map(proposal.changesInWeek)).toEqual([
      'Änderungen in Woche 1',
      'Änderungen in Woche 10',
    ]);
    expect([1, 2, 5, 10].map(proposal.moreWeeks)).toEqual([
      '1 weitere Woche geändert',
      '2 weitere Wochen geändert',
      '5 weitere Wochen geändert',
      '10 weitere Wochen geändert',
    ]);
  });

  it('says what it does and what can be done', () => {
    const { title, becomes, nothing, changeGoalTime, outdated, apply, historyNote } = proposal;
    expect({ title, becomes, nothing, changeGoalTime, outdated, apply, historyNote }).toEqual({
      title: 'Vorgeschlagene Änderung',
      becomes: 'wird zu',
      nothing: 'Es ändert sich nichts.',
      changeGoalTime: 'Zielzeit ändern',
      outdated:
        'Deine Läufe oder dein Plan haben sich geändert, während das hier offen war. Schließe die Vorschau und nimm die Änderung erneut vor.',
      apply: 'Übernehmen',
      historyNote:
        'Übernommene Änderungen stehen unter Plan › Änderungen. Dort kannst du sie rückgängig machen.',
    });
  });

  it('says why a change is checked again', () => {
    const { why, nothing, drop, behind } = proposal.recheck;
    expect(why).toBe(
      'Seit dieser Änderung wurde dein Plan auf einem anderen Gerät geändert. Das bewirkt sie jetzt.',
    );
    expect(nothing).toBe(
      'Die Änderung bewirkt nichts mehr. Wenn du sie verwirfst, geht also nichts verloren.',
    );
    expect(drop).toBe('Verwerfen');
    expect([1, 2, 5, 10].map(behind)).toEqual([
      '1 spätere Änderung wartet, bis du dich entscheidest. Sie bleibt erhalten, auch wenn du diese hier verwirfst.',
      '2 spätere Änderungen warten, bis du dich entscheidest. Sie bleiben erhalten, auch wenn du diese hier verwirfst.',
      '5 spätere Änderungen warten, bis du dich entscheidest. Sie bleiben erhalten, auch wenn du diese hier verwirfst.',
      '10 spätere Änderungen warten, bis du dich entscheidest. Sie bleiben erhalten, auch wenn du diese hier verwirfst.',
    ]);
  });
});

describe('shortening a run', () => {
  const { between, enterBetween } = adjust.shorten;

  it('gives the range by distance, the least rounded up', () => {
    const range = { leastM: 2929, mostM: 8000 };
    expect(between(range, 'km')).toBe('Zwischen 3 km und 8 km');
    expect(enterBetween(range, 'km')).toBe('Gib eine Länge zwischen 3 km und 8 km ein.');
    const miles = { leastM: 3218, mostM: 5632.7 };
    expect(between(miles, 'mi')).toBe('Zwischen 2 mi und 3,5 mi');
    expect(enterBetween(miles, 'mi')).toBe('Gib eine Länge zwischen 2 mi und 3,5 mi ein.');
  });

  it('gives the range by time, with the unit once', () => {
    expect(between({ leastS: 901, mostS: 3300 }, 'km')).toBe('Zwischen 16 und 55 min');
  });
});

it('asks about a hot day', () => {
  const { title, temperature, hint, clear } = adjust.heat;
  expect(title('2026-12-11', '2026-12-11')).toBe('Hitze heute');
  expect(title('2026-12-15', '2026-12-11')).toBe('Hitze am 15. Dez.');
  expect(temperature).toEqual({ C: 'Temperatur in °C', F: 'Temperatur in °F' });
  expect(hint(16, 30, 'C')).toBe(
    'Ab 16 °C werden die Paces langsamer. Ab 30 °C läufst du nach Intensität und Puls.',
  );
  expect(hint(60, 86, 'F')).toBe(
    'Ab 60 °F werden die Paces langsamer. Ab 86 °F läufst du nach Intensität und Puls.',
  );
  expect(clear).toBe('Doch nicht heiß');
});

it('asks about a run to log', () => {
  const { rep, ...labels } = adjust.log;
  expect(labels).toEqual({
    outcome: 'Gelaufen?',
    where: 'Wo du gelaufen bist',
    ranAt: { treadmill: 'Laufband', outdoors: 'Draußen' },
    addPaces: 'Paces der Wiederholungen eintragen',
    addPacesHint: 'Sie zählen für deine Pace-Vorschläge.',
    faster: 'Schneller',
    slower: 'Langsamer',
    effort: 'Anstrengung',
    reason: 'Grund',
  });
  expect([1, 5, 12].map(rep)).toEqual(['1. Wiederholung', '5. Wiederholung', '12. Wiederholung']);
});

it('asks before a new plan replaces the current one', () => {
  expect(adjust.replace).toEqual({
    title: 'Neuen Plan starten?',
    body: 'Dein aktueller Plan bleibt unter „Frühere Pläne“ erhalten, als abgebrochen.',
    confirm: 'Neuen Plan starten',
  });
});

it('asks for a start time', () => {
  expect(adjust.startTime).toEqual({ time: 'Uhrzeit', remove: 'Uhrzeit entfernen' });
});
