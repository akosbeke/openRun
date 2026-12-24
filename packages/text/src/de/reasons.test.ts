import { InvalidRequestError, generatePlan, withUnit } from '@plansays/engine';
import type { DistanceUnit, PlanRequest, Reason, ReasonCode } from '@plansays/engine';
import { RUNNERS } from '../../../engine/src/fixtures/runners.js';
import { germanFormat } from './format.js';
import { reasonTexts } from './reasons.js';

const { reason: explain, warnings } = reasonTexts(germanFormat());

type ParamsOf<C extends ReasonCode> =
  Extract<Reason, { code: C }> extends { params: infer P } ? P : undefined;
type Case<P> = readonly [params: P, km: string, mi?: string];
const NONE = undefined;
const SAT = '2026-12-12';

// Every code: what a runner reads in km, and in miles where it differs
const SENTENCES: { readonly [C in ReasonCode]: readonly Case<ParamsOf<C>>[] } = {
  PHASE_PURPOSE: [
    [
      { phase: 'leadIn' },
      'Die ersten Tage führen dich an den Plan heran, bevor die erste volle Woche beginnt.',
    ],
    [
      { phase: 'runWalk' },
      'In den Wochen mit Laufen und Gehen wird das Training zur Gewohnheit, und Muskeln und Sehnen werden stark genug für durchgehendes Laufen.',
    ],
    [
      { phase: 'base' },
      'In den Grundlagenwochen baust du mit überwiegend lockeren Läufen deine aerobe Ausdauer auf.',
    ],
    [
      { phase: 'build' },
      'In den Aufbauwochen steigt der Umfang, und härtere Einheiten für Schnelligkeit und Schwelle kommen dazu.',
    ],
    [
      { phase: 'peak' },
      'Am Höhepunkt des Plans stehen die härtesten Einheiten, die deinem Wettkampf am ähnlichsten sind.',
    ],
    [
      { phase: 'taper' },
      'Beim Tapering sinkt der Umfang, damit du frisch an den Start gehst. Etwas Intensität bleibt.',
    ],
    [
      { phase: 'recovery' },
      'In den Regenerationswochen verarbeitet dein Körper den Wettkampf, mit kurzen, lockeren Läufen.',
    ],
  ],
  SESSION_PURPOSE: [
    [
      { nameId: 'intervals-800', purpose: 'vo2max' },
      '800er-Intervalle: für eine höhere aerobe Kapazität (VO2max).',
    ],
    [
      { nameId: 'cruise-1mi', purpose: 'threshold' },
      'Schwellen-Meilen: für ein schnelleres Tempo, das du lange halten kannst (Schwelle).',
    ],
    [
      { nameId: 'reps-400', purpose: 'speed' },
      '400er-Wiederholungen: für mehr Schnelligkeit und eine bessere Laufökonomie.',
    ],
    [{ nameId: 'long-easy', purpose: 'endurance' }, 'Langer Lauf: für mehr Ausdauer.'],
    [
      { nameId: 'long-fast-finish', purpose: 'raceSpecific' },
      'Langer Lauf mit Endbeschleunigung: damit du die Intensität deines Wettkampfs übst.',
    ],
    [
      { nameId: 'recovery-run', purpose: 'recovery' },
      'Regenerationslauf: damit du dich erholst und trotzdem in Bewegung bleibst.',
    ],
    [
      { nameId: 'easy-walk', purpose: 'aerobic' },
      'Lockerer Spaziergang: für deine aerobe Grundlage, bei lockerer Intensität.',
    ],
    [
      { nameId: 'time-trial-5k', purpose: 'test' },
      'Testlauf über 5 km: damit du deine aktuelle Form kennst.',
    ],
  ],
  CUTBACK_WEEK: [
    [
      NONE,
      'Eine leichtere Woche nach 3 Belastungswochen gibt deinem Körper Zeit, das Training zu verarbeiten.',
    ],
  ],
  TIME_TRIAL_RECALIBRATE: [
    [
      NONE,
      'Ein Testlauf über 5 km vor dem nächsten Block zeigt deine aktuelle Form, damit du deine Paces anpassen kannst.',
    ],
  ],
  TIME_TRIAL_ESTIMATED_FITNESS: [
    [
      NONE,
      'Deine Paces sind anhand deines Niveaus geschätzt. Ein früher Testlauf über 5 km liefert die echten Werte.',
    ],
  ],
  TAPER_WEEK: [
    [NONE, 'Vor dem Wettkampf sinkt der Umfang, damit du ausgeruht an den Start gehst.'],
  ],
  RACE_DAY: [[NONE, 'Wettkampftag. Auf diesen Tag arbeitet der ganze Plan hin.']],
  RACE_FORECAST: [
    [
      { weeks: 1 },
      'Die Prognose rechnet mit dem Fortschritt, der auf deinem Niveau in 1 Woche Training zu erwarten ist. Deine Paces richten sich weiter nach deiner aktuellen Form.',
    ],
    [
      { weeks: 12 },
      'Die Prognose rechnet mit dem Fortschritt, der auf deinem Niveau in 12 Wochen Training zu erwarten ist. Deine Paces richten sich weiter nach deiner aktuellen Form.',
    ],
  ],
  LEAD_IN_WEEK: [[NONE, 'Lockere Läufe, bis am Montag die erste volle Woche des Plans beginnt.']],
  PLAN_SHORT: [
    [
      { weeks: 5, recommended: 6 },
      'Der Plan hat 5 Wochen. Empfohlen sind mindestens 6, deshalb baut er weniger Form auf.',
    ],
  ],
  RESULT_OLD: [
    [
      { days: 100 },
      'Dein Ergebnis ist 100 Tage alt, deshalb passen deine Paces vielleicht nicht mehr. Ein aktueller Wettkampf oder Testlauf bringt sie auf den neuesten Stand.',
    ],
  ],
  RUN_WALK_PLAN_SUGGESTED: [
    [
      { weeksNeeded: 8, weeksAvailable: 2 },
      'Bis du durchgehend laufen kannst, dauert es etwa 8 Wochen, vor dem Wettkampf ist aber nur Platz für 2. Mit einem Geh-Lauf-Plan vorab fährst du besser.',
    ],
    [
      { weeksNeeded: 1, weeksAvailable: 0 },
      'Bis du durchgehend laufen kannst, dauert es etwa 1 Woche, vor dem Wettkampf ist aber keine mehr frei. Mit einem Geh-Lauf-Plan vorab fährst du besser.',
    ],
  ],
  QUALITY_REDUCED: [
    [
      { from: 2, to: 1, week: 7 },
      'In Woche 7 ist an deinen Lauftagen nur Platz für 1 harte Einheit statt 2, wenn nicht zwei harte Tage aufeinanderfolgen sollen.',
    ],
    [
      { from: 3, to: 2, week: 10 },
      'In Woche 10 ist an deinen Lauftagen nur Platz für 2 harte Einheiten statt 3, wenn nicht zwei harte Tage aufeinanderfolgen sollen.',
    ],
    [
      { from: 2, to: 0, week: 5 },
      'In Woche 5 ist an deinen Lauftagen kein Platz für 2 harte Einheiten, wenn nicht zwei harte Tage aufeinanderfolgen sollen.',
    ],
    [
      { from: 1, to: 0, week: 1 },
      'In Woche 1 ist an deinen Lauftagen kein Platz für 1 harte Einheit, wenn nicht zwei harte Tage aufeinanderfolgen sollen.',
    ],
  ],
  STRENGTH_DOWNGRADED: [
    [
      {
        from: { type: 'lower', intensity: 'moderate' },
        to: { type: 'core', intensity: 'light' },
        week: 5,
      },
      'In Woche 5 wird aus moderatem Krafttraining für den Unterkörper leichtes Krafttraining für den Rumpf, damit deine harten Läufe nicht darunter leiden.',
    ],
    [
      {
        from: { type: 'full', intensity: 'heavy' },
        to: { type: 'upper', intensity: 'moderate' },
        week: 10,
      },
      'In Woche 10 wird aus schwerem Krafttraining für den ganzen Körper moderates Krafttraining für den Oberkörper, damit deine harten Läufe nicht darunter leiden.',
    ],
  ],
  STRENGTH_DROPPED: [
    [
      { type: 'upper', week: 7 },
      'In Woche 7 entfällt das Krafttraining für den Oberkörper, weil es an jedem Tag einem harten Lauf schaden würde.',
    ],
  ],
  STRENGTH_PLACEMENT: [
    [
      { type: 'lower', reason: 'withHardRun' },
      'Krafttraining für den Unterkörper kommt nach dem harten Lauf, damit harte Tage hart und lockere Tage locker bleiben.',
    ],
    [
      { type: 'upper', reason: 'qualityDay' },
      'Krafttraining für den Oberkörper liegt auf einem Tag mit hartem Lauf, weil kein anderer dafür frei ist.',
    ],
    [
      { type: 'full', reason: 'restDay' },
      'Krafttraining für den ganzen Körper liegt auf einem Ruhetag, mit Abstand zu den harten Läufen.',
    ],
    [
      { type: 'core', reason: 'easyDay' },
      'Krafttraining für den Rumpf liegt auf einem lockeren Tag, mit Abstand zu den harten Läufen.',
    ],
  ],
  INJURY_GROWTH_REDUCED: [
    [NONE, 'Dein Wochenumfang steigt langsamer, weil du schon verletzt warst.'],
  ],
  RUN_WALK_WEEK: [
    [{ row: 1 }, 'Woche 1 mit Laufen und Gehen: Der Laufanteil wächst jede Woche ein wenig.'],
    [{ row: 5 }, 'Woche 5 mit Laufen und Gehen: Der Laufanteil wächst jede Woche ein wenig.'],
  ],
  VOLUME_LIMITED_BY_RUNS: [
    [
      { runsPerWeek: 1 },
      'Mit 1 Lauf pro Woche steigt dein Wochenumfang ab einem gewissen Punkt nicht weiter, weil die lockeren Läufe sonst zu lang würden. Mit einem Lauftag mehr kann er weiter steigen.',
    ],
    [
      { runsPerWeek: 4 },
      'Mit 4 Läufen pro Woche steigt dein Wochenumfang ab einem gewissen Punkt nicht weiter, weil die lockeren Läufe sonst zu lang würden. Mit einem Lauftag mehr kann er weiter steigen.',
    ],
  ],
  RUNS_REDUCED: [
    [
      { from: 4, to: 3, week: 7 },
      'In Woche 7 reicht der Umfang nicht für 4 Läufe von sinnvoller Länge, deshalb stehen nur 3 im Plan.',
    ],
    [
      { from: 2, to: 1, week: 7 },
      'In Woche 7 reicht der Umfang nicht für 2 Läufe von sinnvoller Länge, deshalb steht nur 1 im Plan.',
    ],
  ],
  TIME_TRIAL_SKIPPED: [
    [
      { week: 5 },
      'In Woche 5 reicht der Umfang nicht für einen Testlauf über 5 km, deshalb entfällt er. Deine Paces bleiben, wie sie sind.',
    ],
  ],
  START_VOLUME_RAISED: [
    [
      { fromKm: 4.5, toKm: 7.5, stated: true },
      'Du hast 4,5 km pro Woche angegeben, der Plan beginnt aber mit etwa 7,5 km. So viel braucht es mindestens, damit deine lockeren Läufe lang genug sind.',
      'Du hast 2,8 mi pro Woche angegeben, der Plan beginnt aber mit etwa 4,7 mi. So viel braucht es mindestens, damit deine lockeren Läufe lang genug sind.',
    ],
    [
      { fromKm: 1.609344, toKm: 7.5, stated: true },
      'Du hast 1,6 km pro Woche angegeben, der Plan beginnt aber mit etwa 7,5 km. So viel braucht es mindestens, damit deine lockeren Läufe lang genug sind.',
      'Du hast 1 mi pro Woche angegeben, der Plan beginnt aber mit etwa 4,7 mi. So viel braucht es mindestens, damit deine lockeren Läufe lang genug sind.',
    ],
    [
      { fromKm: 8, toKm: 10, stated: false },
      'Auf deinem Niveau beginnt ein Plan meist mit 8 km pro Woche, deiner aber mit etwa 10 km. So viel braucht es mindestens, damit deine lockeren Läufe lang genug sind.',
      'Auf deinem Niveau beginnt ein Plan meist mit 5 mi pro Woche, deiner aber mit etwa 6,2 mi. So viel braucht es mindestens, damit deine lockeren Läufe lang genug sind.',
    ],
  ],
  QUALITY_FIT_TO_WEEK: [
    [
      { from: 2, to: 1, week: 7 },
      'In Woche 7 reicht der Umfang nicht für 2 harte Einheiten, auch nicht in gekürzter Form, deshalb steht nur 1 im Plan. Die anderen Läufe sind locker.',
    ],
    [
      { from: 1, to: 0, week: 5 },
      'In Woche 5 reicht der Umfang nicht für 1 harte Einheit, auch nicht in gekürzter Form, deshalb steht keine im Plan.',
    ],
  ],
  MOVED_HARD_ADJACENT: [
    [
      { week: 2, first: '2026-12-10', second: '2026-12-11' },
      'Die harten Einheiten am Donnerstag und am Freitag folgen jetzt direkt aufeinander.',
    ],
  ],
  MOVED_STRENGTH_AFTER_LONG: [
    [
      { week: 2, date: '2026-12-07' },
      'Der Beintag am Montag liegt jetzt einen Tag nach deinem langen Lauf.',
    ],
  ],
  MOVED_STRENGTH_BEFORE_HARD: [
    [
      { week: 2, date: '2026-12-08' },
      'Der Beintag am Dienstag liegt jetzt einen Tag vor einer harten Einheit.',
    ],
  ],
  MOVED_RUN_UNAVAILABLE: [
    [{ week: 2, date: '2026-12-09' }, 'Laut deinen Angaben kannst du am Mittwoch nicht laufen.'],
  ],
  AWAY_EASY: [[{ week: 3 }, 'Lockeres Laufen, solange du unterwegs bist.']],
  EASING: [
    [{ week: 3 }, 'Leichter, solange du nicht ganz fit bist. Lauf nach Gefühl, ohne Pace-Vorgabe.'],
  ],
  RETURN: [[{ week: 4 }, 'Langsamer Wiederaufbau nach der Trainingspause.']],
  TUNE_UP: [[{ week: 5 }, 'Ein Testwettkampf: Generalprobe und Formtest zugleich.']],
  TUNE_UP_BEFORE: [[{ week: 5 }, 'Locker vor deinem Testwettkampf.']],
  TUNE_UP_AFTER: [[{ week: 6 }, 'Erholung nach deinem Testwettkampf.']],
  SHORTENED: [
    [{ week: 6, easy: false }, 'Auf deinen Wunsch kürzer als geplant.'],
    [
      { week: 6, easy: true },
      'Auf deinen Wunsch kürzer als geplant. Für den Hauptteil reicht es nicht mehr, deshalb ist es ein lockerer Lauf.',
    ],
  ],
  EASED_FOR_ACTIVITY: [
    [{ week: 6 }, 'Auf deinen Wunsch ein lockerer Lauf, nach einer anstrengenden Aktivität.'],
  ],
  MOVED_FOR_ACTIVITY: [
    [
      { type: 'hike', date: SAT },
      'Verschoben, damit genug Abstand zu deiner Wanderung am Samstag bleibt.',
    ],
    [
      { type: 'walk', date: SAT },
      'Verschoben, damit genug Abstand zu deinem Spaziergang am Samstag bleibt.',
    ],
  ],
  SHORTENED_FOR_ACTIVITY: [
    [
      { type: 'cycle', date: '2026-12-13' },
      'Kürzer als geplant, damit die Belastung zusammen mit deiner Radfahrt am Sonntag nicht zu hoch wird.',
    ],
  ],
  ACTIVITY_CLASH_KEPT: [
    [
      { type: 'other', date: SAT },
      'Nah an diesem harten Lauf liegt deine Aktivität am Samstag, und der Lauf lässt sich weder verschieben noch kürzen. Mach eins von beiden locker.',
    ],
    [
      { type: 'downhillSki', date: SAT },
      'Nah an diesem harten Lauf liegt dein Skitag am Samstag, und der Lauf lässt sich weder verschieben noch kürzen. Mach eins von beiden locker.',
    ],
  ],
  ACTIVITY_NEAR_RACE: [
    [
      { type: 'hiit', date: '2026-12-11' },
      'Nah an einem Wettkampf liegt deine HIIT-Einheit am Freitag. Geh es dabei locker an.',
    ],
    [
      { type: 'walk', date: '2026-12-11' },
      'Nah an einem Wettkampf liegt dein Spaziergang am Freitag. Geh es dabei locker an.',
    ],
  ],
  PLANNED_ACTIVITY: [
    [{ type: 'walk' }, 'Geplanter Spaziergang. Zählt nicht zu deinem Laufumfang.'],
    [{ type: 'hike' }, 'Geplante Wanderung. Zählt nicht zu deinem Laufumfang.'],
    [{ type: 'strength' }, 'Geplantes Krafttraining. Zählt nicht zu deinem Laufumfang.'],
  ],
  STYLE_RECOMMENDED: [
    [
      { basis: 'runWalk' },
      'Geh-Lauf-Pläne steigern sich langsam und bleiben meist locker. Mit diesem Stil bleibt es angenehm.',
    ],
    [
      { basis: 'recovery' },
      'Nach einem Wettkampf geben ein gleichmäßiger Umfang und eine angenehme Intensität deinem Körper Zeit, sich wieder aufzubauen.',
    ],
    [
      { basis: 'newer' },
      'Du läufst noch nicht lange, deshalb bleibt der Umfang gleichmäßig und die Intensität angenehm.',
    ],
    [
      { basis: 'injury' },
      'Weil du schon verletzt warst, bleibt der Umfang gleichmäßig und die Intensität angenehm. Das schont dich.',
    ],
    [
      { basis: 'regular' },
      'Du läufst in den meisten Wochen, deshalb steigt der Umfang stetig, mit einem ausgewogenen Anteil harter Einheiten.',
    ],
    [
      { basis: 'experienced' },
      'Du hast eine solide Grundlage, deshalb steigt der Umfang stetig, mit mehr harten Einheiten.',
    ],
  ],
  REALIGN_LATE: [
    [
      { daysOff: 14, goal: true },
      'Damit bleibt wenig Zeit bis zum Wettkampf. Überleg dir eine langsamere Zielzeit.',
    ],
    [
      { daysOff: 14, goal: false },
      'Damit bleibt wenig Zeit bis zum Wettkampf. Rechne mit einem langsameren Wettkampf als geplant.',
    ],
    [
      { daysOff: 29, goal: true },
      'Nach einer so langen Pause solltest du den Plan vielleicht überdenken. Überleg dir eine langsamere Zielzeit.',
    ],
    [
      { daysOff: 29, goal: false },
      'Nach einer so langen Pause solltest du den Plan vielleicht überdenken. Rechne mit einem langsameren Wettkampf als geplant.',
    ],
  ],
  HOT_DAY: [
    [
      { celsius: 27, pct: 3.1, paces: true },
      'Wegen der Hitze (27 °C) sind die Paces um 3,1 % langsamer.',
      'Wegen der Hitze (81 °F) sind die Paces um 3,1 % langsamer.',
    ],
    [
      { celsius: 33, pct: 4.8, paces: false },
      'Bei 33 °C ist es zu heiß für Pace-Vorgaben. Lauf nach Intensität und Puls.',
      'Bei 91 °F ist es zu heiß für Pace-Vorgaben. Lauf nach Intensität und Puls.',
    ],
  ],
  ALTITUDE: [
    [
      { metres: 2000, pct: 6, paces: true, reps: true },
      'Wegen der Höhe (2.000 m) sind die Paces um 6 % langsamer. Kurze, schnelle Wiederholungen behalten ihr Tempo.',
      'Wegen der Höhe (6.562 ft) sind die Paces um 6 % langsamer. Kurze, schnelle Wiederholungen behalten ihr Tempo.',
    ],
    [
      { metres: 1500, pct: 2.5, paces: true, reps: false },
      'Wegen der Höhe (1.500 m) sind die Paces um 2,5 % langsamer.',
      'Wegen der Höhe (4.921 ft) sind die Paces um 2,5 % langsamer.',
    ],
    [
      { metres: 2800, pct: 10.8, paces: false, reps: true },
      'Auf 2.800 m Höhe sind Pace-Vorgaben nicht mehr sinnvoll. Lauf nach Intensität und Puls.',
      'Auf 9.186 ft Höhe sind Pace-Vorgaben nicht mehr sinnvoll. Lauf nach Intensität und Puls.',
    ],
  ],
};

const rows = Object.entries(SENTENCES).flatMap(([code, cases]) =>
  (cases as readonly Case<unknown>[]).map(([params, km, mi]) => ({
    reason: (params === undefined ? { code } : { code, params }) as Reason,
    km,
    mi: mi ?? km,
  })),
);

describe('German reasons', () => {
  it.each(rows)('$reason.code: $km', ({ reason, km, mi }) => {
    expect(explain(reason, 'km')).toBe(km);
    expect(explain(reason, 'mi')).toBe(mi);
  });

  it('refuses what a stored plan may hold and this version does not know', () => {
    const odd = [
      { code: 'NOT_A_CODE' },
      { code: 'STRENGTH_DROPPED', params: { week: 1, type: 'legs' } },
      { code: 'STRENGTH_PLACEMENT', params: { type: 'legs', reason: 'restDay' } },
      { code: 'STRENGTH_PLACEMENT', params: { type: 'lower', reason: 'someday' } },
      {
        code: 'STRENGTH_DOWNGRADED',
        params: {
          week: 1,
          from: { type: 'lower', intensity: 'brutal' },
          to: { type: 'core', intensity: 'light' },
        },
      },
    ] as unknown as Reason[];
    for (const reason of odd) expect(() => explain(reason, 'km')).toThrow(InvalidRequestError);
  });
});

describe('German warnings', () => {
  const skipped = (week: number): Reason => ({ code: 'TIME_TRIAL_SKIPPED', params: { week } });

  it.each([
    [[1], 'In Woche 1'],
    [[4, 5], 'In den Wochen 4 und 5'],
    [[1, 2, 3], 'In den Wochen 1–3'],
    [[9, 4, 11, 5, 10], 'In den Wochen 4, 5 und 9–11'],
  ])('names the weeks %j', (weeks, expected) => {
    expect(warnings(weeks.map(skipped), 'km')).toEqual([
      `${expected} reicht der Umfang nicht für einen Testlauf über 5 km, deshalb entfällt er. Deine Paces bleiben, wie sie sind.`,
    ]);
  });

  it.each<[(week: number) => Reason, string]>([
    [
      (week) => ({ code: 'QUALITY_REDUCED', params: { week, from: 2, to: 1 } }),
      'In den Wochen 2 und 3 ist an deinen Lauftagen jeweils nur Platz für 1 harte Einheit statt 2, wenn nicht zwei harte Tage aufeinanderfolgen sollen.',
    ],
    [
      (week) => ({ code: 'QUALITY_REDUCED', params: { week, from: 2, to: 0 } }),
      'In den Wochen 2 und 3 ist an deinen Lauftagen jeweils kein Platz für 2 harte Einheiten, wenn nicht zwei harte Tage aufeinanderfolgen sollen.',
    ],
    [
      (week) => ({
        code: 'STRENGTH_DOWNGRADED',
        params: {
          week,
          from: { type: 'lower', intensity: 'light' },
          to: { type: 'core', intensity: 'light' },
        },
      }),
      'In den Wochen 2 und 3 wird aus leichtem Krafttraining für den Unterkörper leichtes Krafttraining für den Rumpf, damit deine harten Läufe nicht darunter leiden.',
    ],
    [
      (week) => ({ code: 'STRENGTH_DROPPED', params: { week, type: 'core' } }),
      'In den Wochen 2 und 3 entfällt das Krafttraining für den Rumpf, weil es an jedem Tag einem harten Lauf schaden würde.',
    ],
    [
      (week) => ({ code: 'RUNS_REDUCED', params: { week, from: 4, to: 3 } }),
      'In den Wochen 2 und 3 reicht der Umfang nicht für 4 Läufe von sinnvoller Länge, deshalb stehen jeweils nur 3 im Plan.',
    ],
    [
      (week) => ({ code: 'QUALITY_FIT_TO_WEEK', params: { week, from: 2, to: 1 } }),
      'In den Wochen 2 und 3 reicht der Umfang nicht für 2 harte Einheiten, auch nicht in gekürzter Form, deshalb steht jeweils nur 1 im Plan. Die anderen Läufe sind locker.',
    ],
    [
      (week) => ({ code: 'QUALITY_FIT_TO_WEEK', params: { week, from: 1, to: 0 } }),
      'In den Wochen 2 und 3 reicht der Umfang nicht für 1 harte Einheit, auch nicht in gekürzter Form, deshalb steht keine im Plan.',
    ],
  ])('is true for several weeks: %#', (reasonOf, expected) => {
    expect(warnings([reasonOf(2), reasonOf(3)], 'km')).toEqual([expected]);
  });

  it('keeps warnings that differ apart, in order', () => {
    const runs = (week: number, to: number): Reason => ({
      code: 'RUNS_REDUCED',
      params: { week, from: 4, to },
    });
    expect(warnings([{ code: 'INJURY_GROWTH_REDUCED' }, runs(2, 3), runs(3, 2)], 'km')).toEqual([
      'Dein Wochenumfang steigt langsamer, weil du schon verletzt warst.',
      'In Woche 2 reicht der Umfang nicht für 4 Läufe von sinnvoller Länge, deshalb stehen nur 3 im Plan.',
      'In Woche 3 reicht der Umfang nicht für 4 Läufe von sinnvoller Länge, deshalb stehen nur 2 im Plan.',
    ]);
  });
});

describe('the example plans', () => {
  it.each(
    Object.entries(RUNNERS).flatMap(([id, request]) =>
      (['km', 'mi'] as const).map((unit): [string, DistanceUnit, PlanRequest] => [
        id,
        unit,
        request,
      ]),
    ),
  )('says everything about %s in %s', (_id, unit, request) => {
    const plan = generatePlan(withUnit(request, unit));
    const reasons = plan.weeks.flatMap((w) => w.sessions.flatMap((s) => s.why));
    for (const text of [
      ...warnings(plan.warnings, unit),
      ...reasons.map((r) => explain(r, unit)),
    ]) {
      expect(text).toMatch(/^[\p{Lu}\d].*\.$/u);
      expect(text).not.toMatch(/undefined|NaN/);
    }
  });
});
