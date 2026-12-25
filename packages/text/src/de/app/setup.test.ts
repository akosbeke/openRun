import type { Fitness, PlanRequest, Runner, StrengthPrefs } from '@plansays/engine';
import type { Rich } from '../../rich.js';
import { textFor } from '../../text.js';

const { setup } = textFor('de');
const { builtFrom } = setup;

type RequestOf<K extends PlanRequest['kind']> = Extract<PlanRequest, { kind: K }>;

const plain = (value: Rich<string>) =>
  value.map((part) => (typeof part === 'string' ? part : part.text)).join('');

describe('the pages of setup', () => {
  it('asks the questions in order', () => {
    expect(setup.step).toEqual({
      kind: {
        eyebrow: 'Neuer Plan',
        title: 'Was kommt als Nächstes?',
        why: 'Wähle, worum es in den nächsten Wochen gehen soll.',
      },
      race: {
        eyebrow: 'Der Wettkampf',
        title: 'Welcher Wettkampf?',
        why: 'Für wellige und hügelige Strecken bekommst du mehr Einheiten am Berg.',
      },
      base: {
        eyebrow: 'Grundlage aufbauen',
        title: 'Wie viel, wie lange?',
        why: 'Der Wochenumfang steigt bis zu deiner Obergrenze und bleibt dann dort.',
      },
      recovery: {
        eyebrow: 'Regenerieren',
        title: 'Welchen Wettkampf bist du gelaufen?',
        why: 'Nach längeren Wettkämpfen brauchst du mehr lockere Tage, bevor wieder harte Läufe kommen.',
      },
      you: {
        eyebrow: 'Über dich',
        title: 'Wie läufst du zurzeit?',
        why: 'Dein Niveau bestimmt, wie schnell sich der Plan steigert.',
      },
      week: {
        eyebrow: 'Deine Woche',
        title: 'Wann kannst du laufen?',
        why: 'Wir verteilen die Läufe auf deine Tage und halten Abstand zwischen harten Tagen.',
      },
      fitness: {
        eyebrow: 'Aktuelle Form',
        title: 'Hast du ein aktuelles Ergebnis?',
        why: 'Daraus berechnen wir deine Paces fürs Training. Nimm aus den letzten Monaten einen Wettkampf oder einen Lauf, bei dem du allein alles gegeben hast.',
      },
      runWalk: {
        eyebrow: 'Aktuelle Form',
        title: 'Wie lange kannst du ohne Pause laufen?',
        why: 'Danach richten sich deine ersten Geh-Lauf-Intervalle. Gehpausen gehören zum Plan.',
      },
      start: {
        eyebrow: 'Startdatum',
        title: 'Wann fängst du an?',
        why: 'Eine kurze erste Woche ist kein Problem. Der Plan zählt die Wochen ab deinem Startdatum.',
      },
      strength: {
        eyebrow: 'Krafttraining',
        title: 'Krafttraining neben dem Laufen?',
        why: 'Für Krafttage bekommst du eine einfache Checkliste. Das Beintraining liegt dort, wo es zu deinen Läufen passt.',
      },
      style: {
        eyebrow: 'Trainingsstil',
        title: 'Wie soll sich das Training anfühlen?',
        why: 'Wir empfehlen einen Stil anhand deines Niveaus und deiner früheren Verletzungen. Ändere ihn, wenn er nicht zu dir passt.',
      },
      preview: { eyebrow: 'Dein nächster Plan', title: 'Dein Plan' },
    });
    expect(setup.nextPlan).toEqual({
      eyebrow: 'Nächster Plan',
      startTitle: 'Start deines nächsten Plans',
      startWhy: 'Er beginnt, wenn dein aktueller Plan vorbei ist.',
    });
    expect(setup.recommended).toBe('Empfohlen');
    expect(setup.progress(2, 9)).toBe('Schritt 2 von 9');
  });

  it('offers the kinds of plan', () => {
    expect(setup.kind).toEqual({
      race: {
        label: 'Für einen Wettkampf trainieren',
        detail: 'Mit einem Datum und einer Distanz als Ziel.',
      },
      runWalk: {
        label: 'Mit dem Laufen anfangen',
        detail: 'Laufen und Gehen im Wechsel, bis du 30 Minuten durchlaufen kannst.',
      },
      base: {
        label: 'Grundlage aufbauen',
        detail: 'Überwiegend lockere Läufe, kein Wettkampf. Gut zwischen zwei Zielen.',
      },
      recovery: { label: 'Regenerieren', detail: 'Ruhige, lockere Wochen nach einem Wettkampf.' },
    });
  });

  it('asks about the race', () => {
    const { name, goalTime, ...race } = setup.race;
    expect([name, goalTime]).toEqual([
      ['Name ', { mark: 'optional', text: '(optional)' }],
      ['Zielzeit ', { mark: 'optional', text: '(optional)' }],
    ]);
    expect(race).toEqual({
      date: 'Datum',
      distance: 'Distanz',
      customDistance: 'Andere',
      distanceIn: { km: 'Distanz in km', mi: 'Distanz in Meilen' },
      course: 'Strecke',
      courseOption: { flat: 'Flach', rolling: 'Wellig', hilly: 'Hügelig' },
    });
  });

  it('asks about a base and a recovery', () => {
    expect(setup.base).toEqual({
      weeks: expect.any(Function),
      ceiling: { km: 'Obergrenze pro Woche, km', mi: 'Obergrenze pro Woche, Meilen' },
      lowerCeiling: 'Niedrigere Obergrenze',
      higherCeiling: 'Höhere Obergrenze',
      length: 'Dauer',
      openEnded: {
        label: 'Ohne Enddatum',
        detail: 'Läuft weiter, bis du einen anderen Plan startest.',
      },
    });
    expect(setup.recovery).toEqual({ distance: 'Distanz', date: 'Wettkampfdatum' });
  });

  it('asks about the runner', () => {
    const { injuryNotes, ...you } = setup.you;
    expect(plain(injuryNotes)).toBe('Was ist passiert? (optional)');
    const both = (text: string) => ({ km: text, mi: text });
    expect(you).toEqual({
      level: 'Niveau',
      levelOption: {
        1: {
          label: 'Neu dabei',
          detail: {
            km: 'Du fängst gerade an oder läufst weniger als 15 km pro Woche.',
            mi: 'Du fängst gerade an oder läufst weniger als 10 Meilen pro Woche.',
          },
        },
        2: {
          label: 'Wieder dabei',
          detail: both('Du bist früher schon gelaufen und baust gerade wieder auf.'),
        },
        3: {
          label: 'Regelmäßig',
          detail: {
            km: 'Du läufst in den meisten Wochen und schaffst 5 km ohne Mühe.',
            mi: 'Du läufst in den meisten Wochen und schaffst 3 Meilen ohne Mühe.',
          },
        },
        4: {
          label: 'Fortgeschritten',
          detail: {
            km: 'Du läufst regelmäßig 10 km oder mehr und machst auch strukturierte Einheiten.',
            mi: 'Du läufst regelmäßig 6 Meilen oder mehr und machst auch strukturierte Einheiten.',
          },
        },
        5: {
          label: 'Ambitioniert',
          detail: both(
            'Du trainierst für Wettkämpfe, in den meisten Wochen mit Intervallen und Tempodauerläufen.',
          ),
        },
      },
      injuryQuestion: 'Hattest du in den letzten 12 Monaten eine Laufverletzung?',
      injuryWhy: 'Wenn ja, steigern wir den Umfang vorsichtiger und lassen mehr Tage locker.',
      injuries: 'Verletzungen in den letzten 12 Monaten',
      no: 'Nein',
      yes: 'Ja',
    });
  });

  it('asks about the fitness', () => {
    const { longerRace, ...fitness } = setup.fitness;
    expect(plain(longerRace)).toBe('Längerer Wettkampf (optional)');
    expect(fitness).toEqual({
      noResult: 'Kein Ergebnis',
      noRecentTime: {
        label: 'Keine aktuelle Zeit',
        detail:
          'Wir schätzen deine Form anhand deines Niveaus und prüfen sie früh im Plan mit einem Testlauf.',
      },
      addLongerRace: 'Längeren Wettkampf hinzufügen (optional)',
      weeklyDistance: { km: 'km/Woche, letzte 4 Wochen', mi: 'Meilen/Woche, letzte 4 Wochen' },
      longestRun: { km: 'Längster Lauf, km', mi: 'Längster Lauf, Meilen' },
      timeHint: 'Gib die Zeit so ein: 52:00 oder 1:45:30.',
      futureDate: 'Dieses Datum liegt in der Zukunft.',
    });
  });

  it('asks how long the runner can run', () => {
    expect(setup.runWalk).toEqual({
      canRun: expect.any(Function),
      minutes: 'Minuten in lockerem Tempo',
      fewerMinutes: 'Weniger Minuten',
      moreMinutes: 'Mehr Minuten',
      commonAnswers: 'Häufige Antworten',
      notYet: {
        label: 'Noch nicht',
        detail: 'Wir fangen mit kurzen Laufabschnitten an, dazwischen gehst du.',
      },
    });
  });

  it('names the days a plan can start on', () => {
    expect(setup.start.date).toBe('Startdatum');
    expect(setup.start.choice).toEqual({
      today: 'Heute',
      tomorrow: 'Morgen',
      nextMonday: 'Nächsten Montag',
      earliest: 'Frühester sinnvoller Start',
    });
    expect(setup.start.noStartFits).toEqual([
      'Zu diesem Wettkampf passt kein Startdatum. ',
      { mark: 'link', text: 'Wettkampfdatum ändern' },
    ]);
  });

  it('asks about strength', () => {
    const { tooFewDays, ...strength } = setup.strength;
    expect(strength).toEqual({
      mode: 'Krafttraining',
      modeOption: {
        off: { label: 'Nein', detail: 'Nur Laufen.' },
        checklist: {
          label: 'Mit Checkliste',
          detail: 'Eine kurze Liste für Krafttage. Abhaken und fertig.',
        },
        openGym: { label: 'Mit openGym', detail: 'Sätze und Gewichte aus deinem openGym.' },
      },
      later: 'Später',
      focus: 'Schwerpunkt',
      focusOption: {
        running: {
          label: 'Kraft fürs Laufen',
          detail: 'Beine, Rumpf, Hüfte und Füße. Kein Oberkörper.',
        },
        overall: { label: 'Allgemeine Kraft', detail: 'Beine, Oberkörper und Rumpf.' },
      },
      equipment: 'Ausstattung',
      equipmentOption: {
        gym: { label: 'Fitnessstudio', detail: 'Langhanteln, Geräte und Kabelzüge.' },
        dumbbells: {
          label: 'Kurzhanteln zu Hause',
          detail: 'Kurzhanteln oder Kettlebells und eine Bank oder ein Stuhl.',
        },
        none: {
          label: 'Ohne Geräte',
          detail: 'Dein eigenes Körpergewicht, eine Wand und eine Stufe.',
        },
      },
      sessionLength: 'Dauer einer Einheit',
      sessionsPerWeek: 'Einheiten pro Woche',
      fewerSessions: 'Weniger Einheiten',
      moreSessions: 'Mehr Einheiten',
      days: 'Mögliche Krafttage',
      legDay: 'Wann ist Beintag?',
      legDayOption: {
        withHardRuns: {
          label: 'An Tagen mit harten Läufen',
          detail:
            'Harte Tage hart, lockere Tage locker. Am nächsten Ruhetag erholst du dich von beidem.',
        },
        separate: {
          label: 'An eigenen Tagen',
          detail:
            'An lockeren Tagen oder Ruhetagen. Moderate und schwere Einheiten liegen mindestens zwei Tage vor einem harten Lauf.',
        },
      },
    });
    expect(tooFewDays(2, 1)).toBe(
      'Für 2 Einheiten brauchst du 2 Tage, du hast aber nur 1 Tag ausgewählt. Nimm einen Tag dazu oder mach seltener Krafttraining.',
    );
    expect(tooFewDays(4, 2)).toBe(
      'Für 4 Einheiten brauchst du 4 Tage, du hast aber nur 2 Tage ausgewählt. Nimm einen Tag dazu oder mach seltener Krafttraining.',
    );
  });

  it('labels the preview', () => {
    const { dates, leftOut, ...preview } = setup.preview;
    expect(leftOut('Langer Lauf', '2027-01-11')).toBe(
      'Langer Lauf, Mo, 11. Jan.: Diese Einheit fällt weg, weil dein nächster Plan dann schon läuft. Wenn du sie behalten willst, verschiebe sie zuerst auf einen früheren Tag.',
    );
    expect(preview).toEqual({
      planLength: expect.any(Function),
      create: 'Plan erstellen',
      openEnded: 'ohne Enddatum',
      warnings: 'Hinweise',
      builtFrom: 'Deine Angaben',
      change: {
        race: 'Wettkampf ändern',
        base: 'Grundlagenplan ändern',
        recovery: 'Gelaufenen Wettkampf ändern',
        you: 'Niveau ändern',
        week: 'Deine Woche ändern',
        fitness: 'Angaben zur Form ändern',
        runWalk: 'Angaben zur Form ändern',
        start: 'Startdatum ändern',
        strength: 'Krafttraining ändern',
        style: 'Trainingsstil ändern',
      },
    });
    expect(dates('2026-11-23', '2027-01-24')).toBe('23. Nov. – 24. Jan.');
    expect(dates('2026-12-07', '2026-12-27')).toBe('7.–27. Dez.');
  });

  it.each([
    [1, '1 Woche', '1 Minute'],
    [2, '2 Wochen', '2 Minuten'],
    [5, '5 Wochen', '5 Minuten'],
    [10, '10 Wochen', '10 Minuten'],
  ])('counts %s', (n, weeks, minutes) => {
    expect(setup.start.planLength(n)).toBe(weeks);
    expect(setup.base.weeks(n)).toBe(weeks);
    expect(setup.preview.planLength(n)).toBe(weeks);
    expect(setup.runWalk.canRun(n)).toBe(minutes);
  });
});

it('says why no plan can be made, or not from this start', () => {
  expect(setup.problem.general).toBe('Aus diesen Angaben lässt sich kein Plan erstellen.');
  const params = { minWeeks: 6, availableWeeks: 1 };
  expect(setup.startProblem['plan-too-short']({ code: 'plan-too-short', params })).toBe(
    'Dieser Start liegt zu nah am Wettkampftag. Der Wettkampf braucht mindestens 6 Wochen Training. Wähle ein späteres Wettkampfdatum.',
  );
  expect(setup.startProblem['race-before-start']).toBe(
    'Der Wettkampf ist an diesem Tag oder schon davor. Wähle ein späteres Wettkampfdatum.',
  );
  expect(setup.nextPlanProblem).toEqual({
    'plan-too-short':
      'Dieser Wettkampf kommt zu früh. Nach deinem aktuellen Plan bleibt dafür nicht genug Zeit. Wähle einen späteren Wettkampf.',
    'plan-too-long':
      'Dieser Wettkampf ist zu weit weg, um direkt nach deinem aktuellen Plan dafür zu trainieren. Wähle einen früheren Wettkampf oder richte den Plan später ein, wenn du nur noch locker läufst.',
  });
});

describe('what a plan is built from', () => {
  const race: RequestOf<'race'>['race'] = {
    date: '2027-01-24',
    distance: '10k',
    elevation: 'flat',
  };

  it.each([
    [race, 'km', '10 km am So, 24. Jan., flache Strecke.'],
    [
      { ...race, date: '2027-02-01', distance: 'half', elevation: 'rolling' },
      'mi',
      'Halbmarathon am Mo, 1. Febr., wellige Strecke.',
    ],
    [
      { ...race, distance: { customM: 15_000 }, elevation: 'hilly' },
      'mi',
      '9,3 mi am So, 24. Jan., hügelige Strecke.',
    ],
    [
      { ...race, name: 'Rund um Wien', distance: 'marathon' },
      'km',
      'Rund um Wien: Marathon am So, 24. Jan., flache Strecke.',
    ],
    [
      { ...race, name: 'dm-Lauf', distance: '5k' },
      'km',
      'dm-Lauf: 5 km am So, 24. Jan., flache Strecke.',
    ],
  ] as const)('the race: %#', (answers, unit, said) => {
    expect(builtFrom.race(answers, unit)).toBe(said);
  });

  it.each([
    [{ ceilingKm: 40 }, 'km', 'Grundlagenaufbau bis 40 km pro Woche, ohne Enddatum.'],
    [{ ceilingKm: 40.2336, weeks: 1 }, 'mi', 'Grundlagenaufbau bis 25 mi pro Woche, 1 Woche lang.'],
    [{ ceilingKm: 40, weeks: 2 }, 'km', 'Grundlagenaufbau bis 40 km pro Woche, 2 Wochen lang.'],
    [
      { ceilingKm: 42.5, weeks: 12 },
      'km',
      'Grundlagenaufbau bis 42,5 km pro Woche, 12 Wochen lang.',
    ],
  ] as const)('the base: %#', (answers, unit, said) => {
    expect(builtFrom.base(answers, unit)).toBe(said);
  });

  it.each([
    ['5k', 'Regeneration nach einem Wettkampf über 5 km (So, 15. Nov.).'],
    ['10k', 'Regeneration nach einem Wettkampf über 10 km (So, 15. Nov.).'],
    ['half', 'Regeneration nach einem Halbmarathon (So, 15. Nov.).'],
    ['marathon', 'Regeneration nach einem Marathon (So, 15. Nov.).'],
    [{ customM: 18_500 }, 'Regeneration nach einem Wettkampf über 18,5 km (So, 15. Nov.).'],
  ] as const)('the race recovered from: %#', (distance, said) => {
    expect(builtFrom.recovery({ distance, date: '2026-11-15' }, 'km')).toBe(said);
  });

  it('the race recovered from, in miles', () => {
    expect(builtFrom.recovery({ distance: { customM: 15_000 }, date: '2026-05-03' }, 'mi')).toBe(
      'Regeneration nach einem Wettkampf über 9,3 mi (So, 3. Mai).',
    );
  });

  const runner: Runner = {
    level: 4,
    runsPerWeek: 2,
    availableDays: ['mon', 'thu'],
    longRunDay: 'thu',
    injuryHistory: false,
  };

  it.each([
    [runner, 'Niveau 4, keine Verletzung in den letzten 12 Monaten.'],
    [
      { ...runner, age: 35, injuryHistory: true },
      'Niveau 4, 35 Jahre alt, Verletzung in den letzten 12 Monaten.',
    ],
  ])('the runner: %#', (answers, said) => {
    expect(builtFrom.you(answers)).toBe(said);
  });

  it.each<[Partial<Runner>, string]>([
    [{}, '2 Läufe pro Woche am Mo und Do, langer Lauf am Do.'],
    [
      {
        runsPerWeek: 7,
        availableDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
        longRunDay: 'sun',
      },
      '7 Läufe pro Woche am Mo, Di, Mi, Do, Fr, Sa und So, langer Lauf am So.',
    ],
    [
      { availableDays: ['wed', 'fri', 'sun'], longRunDay: 'sun' },
      '2 Läufe pro Woche, langer Lauf am So, mögliche Lauftage: Mi, Fr und So.',
    ],
    [
      { runsPerWeek: 1, availableDays: ['sun'], longRunDay: 'sun' },
      '1 Lauf pro Woche am So, langer Lauf am So.',
    ],
  ])('the week: %#', (answers, said) => {
    expect(builtFrom.week({ ...runner, ...answers })).toBe(said);
  });

  const tenK = { distanceM: 10_000, timeS: 3120, date: '2026-11-15' };
  const half = { distanceM: 21_097.5, timeS: 6900, date: '2026-10-04' };
  it.each<[Fitness, string]>([
    [{ results: [] }, 'Keine aktuelle Zeit.'],
    [
      { results: [], weeklyVolumeKm: 20, longestRunKm: 8 },
      'Keine aktuelle Zeit, 20 km pro Woche, längster Lauf 8 km.',
    ],
    [
      { results: [half], longestRunKm: 8.5 },
      'Halbmarathon in 1:55:00 (4. Okt.), längster Lauf 8,5 km.',
    ],
    [
      { results: [tenK, { ...half, distanceM: 8000 }], weeklyVolumeKm: 34 },
      '10 km in 52:00 (15. Nov.), 8 km in 1:55:00 (4. Okt.), 34 km pro Woche.',
    ],
    [{ results: [tenK] }, '10 km in 52:00 (15. Nov.).'],
  ])('the fitness: %#', (answers, said) => {
    expect(builtFrom.fitness(answers, 'km')).toBe(said);
  });

  it('the fitness, in miles', () => {
    expect(
      builtFrom.fitness({ results: [], weeklyVolumeKm: 32.18688, longestRunKm: 16.09344 }, 'mi'),
    ).toBe('Keine aktuelle Zeit, 20 mi pro Woche, längster Lauf 10 mi.');
  });

  it.each([
    [0, 'Laufen und Gehen, du kannst noch nicht ohne Pause laufen.'],
    [1, 'Laufen und Gehen, du kannst 1 min ohne Pause laufen.'],
    [2, 'Laufen und Gehen, du kannst 2 min ohne Pause laufen.'],
    [5, 'Laufen und Gehen, du kannst 5 min ohne Pause laufen.'],
    [10, 'Laufen und Gehen, du kannst 10 min ohne Pause laufen.'],
    [12.5, 'Laufen und Gehen, du kannst 12,5 min ohne Pause laufen.'],
  ])('running for %s minutes', (minutes, said) => {
    expect(builtFrom.runWalk(minutes)).toBe(said);
  });

  it('the start', () => {
    expect(builtFrom.start('2026-11-23')).toBe('Start am Montag, 23. November.');
    expect(builtFrom.start('2026-12-01')).toBe('Start am Dienstag, 1. Dezember.');
  });

  const strength: StrengthPrefs = {
    enabled: true,
    sessionsPerWeek: 2,
    availableDays: ['wed', 'thu'],
    legDay: 'withHardRuns',
    focus: 'running',
    minutes: 30,
    equipment: 'gym',
  };
  it.each<[Partial<StrengthPrefs>, string]>([
    [{ enabled: false }, 'Kein Krafttraining.'],
    [
      {},
      '2 Krafteinheiten pro Woche am Mi und Do, 30 min, Kraft fürs Laufen, Fitnessstudio, Beine an Tagen mit harten Läufen.',
    ],
    [
      { sessionsPerWeek: 1, focus: 'overall', equipment: 'dumbbells', legDay: 'separate' },
      '1 Krafteinheit pro Woche, 30 min, allgemeine Kraft, Kurzhanteln zu Hause, Beine an eigenen Tagen, mögliche Krafttage: Mi und Do.',
    ],
    [
      { equipment: 'none' },
      '2 Krafteinheiten pro Woche am Mi und Do, 30 min, Kraft fürs Laufen, ohne Geräte, Beine an Tagen mit harten Läufen.',
    ],
  ])('the strength days: %#', (answers, said) => {
    expect(builtFrom.strength({ ...strength, ...answers })).toBe(said);
  });

  it.each([
    ['steady', 'comfortable', 'Gleichmäßiger Umfang, angenehme Einheiten.'],
    ['progressive', 'balanced', 'Steigender Umfang, ausgewogene Einheiten.'],
    ['steady', 'challenging', 'Gleichmäßiger Umfang, fordernde Einheiten.'],
  ] as const)('a %s and %s style', (volume, difficulty, said) => {
    expect(builtFrom.style({ volume, difficulty })).toBe(said);
  });
});
