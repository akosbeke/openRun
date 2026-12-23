import type { FitnessCause, PaceSession, RaceResult } from '@plansays/engine';
import type { FitnessSource } from '../../codes.js';
import { textFor } from '../../text.js';

const { fitness, paceCheck } = textFor('de').progress;

describe('where the fitness comes from', () => {
  const date = '2026-12-11';
  const race = { distanceM: 5000, date };
  it.each<[FitnessSource, string, string]>([
    [{ from: 'level' }, 'Aus deinem Niveau', 'aus deinem Niveau'],
    [{ from: 'timeTrial', date }, 'Aus deinem Testlauf, 11. Dez.', 'aus deinem Testlauf, 11. Dez.'],
    [{ from: 'training', date }, 'Aus deinem Training, 11. Dez.', 'aus deinem Training, 11. Dez.'],
    [
      { from: 'tuneUp', race, inPlan: true },
      'Aus deinem Testwettkampf über 5 km, 11. Dez.',
      'aus deinem Testwettkampf über 5 km, 11. Dez.',
    ],
    [
      { from: 'tuneUp', race: { ...race, name: 'Parkrun' }, inPlan: true },
      'Aus deinem Testwettkampf „Parkrun“, 11. Dez.',
      'aus deinem Testwettkampf „Parkrun“, 11. Dez.',
    ],
    [
      { from: 'tuneUp', race: { distanceM: 21_097.5, date }, inPlan: false },
      'Aus deinem Halbmarathon, 11. Dez.',
      'aus deinem Halbmarathon, 11. Dez.',
    ],
    [
      { from: 'entered', race: { distanceM: 21_100, date } },
      'Aus der Zeit, die du eingegeben hast: Halbmarathon, 11. Dez.',
      'aus der Zeit, die du eingegeben hast: Halbmarathon, 11. Dez.',
    ],
    [
      { from: 'entered', race: { distanceM: 8000, date } },
      'Aus der Zeit, die du eingegeben hast: 8 km, 11. Dez.',
      'aus der Zeit, die du eingegeben hast: 8 km, 11. Dez.',
    ],
  ])('%o', (source, ownLine, inSentence) => {
    expect(fitness.source(source, 'ownLine', 'km')).toBe(ownLine);
    expect(fitness.source(source, 'inSentence', 'km')).toBe(inSentence);
  });

  it('gives an unnamed distance in the unit', () => {
    const source = { from: 'entered', race: { distanceM: 8046.72, date } } as const;
    expect(fitness.source(source, 'inSentence', 'mi')).toBe(
      'aus der Zeit, die du eingegeben hast: 5 mi, 11. Dez.',
    );
  });

  it('names the time trial that will check it', () => {
    expect(fitness.timeTrialCheck('2027-01-07')).toBe('Der Testlauf am 7. Jan. überprüft das');
  });
});

it('says how the 10K changed', () => {
  expect(fitness.tenKChange(179, '2026-09-22')).toBe('10 km: 2:59 schneller als am 22. Sept.');
  expect(fitness.tenKChange(-179, '2026-09-22')).toBe('10 km: 2:59 langsamer als am 22. Sept.');
});

it('has the texts of the page', () => {
  expect(fitness).toMatchObject({
    ifRacedToday: 'Bei einem Wettkampf heute',
    note: 'Diese Zeiten beruhen auf derselben Form wie die Paces in deinem Plan. Welche Zeit du wirklich läufst, hängt auch von deinem Einsatz und vom Wetter an dem Tag ab.',
    estimated: 'Prognose über 10 km',
    fasterIsHigher: 'Höher ist schneller',
    whatChanged: 'Was sie verändert hat',
    rebuilt:
      'Dein früherer Formverlauf ließ sich nicht lesen und wurde deshalb aus deinen Plänen neu erstellt.',
    none: 'Deine Form erscheint hier, sobald du einen Plan mit Paces hast.',
  });
});

it('describes the trend', () => {
  const first = { timeS: 3300, date: '2026-09-22' };
  expect(fitness.trend([first])).toBe('Prognose über 10 km: 55:00 am 22. Sept.');
  expect(fitness.trend([first, { timeS: 3121, date: '2026-12-01' }])).toBe(
    'Prognose über 10 km: 55:00 am 22. Sept., 52:01 am 1. Dez.',
  );
});

it.each<[FitnessCause, string]>([
  [{ kind: 'plan', planKind: 'recovery' }, 'Regeneration begonnen'],
  [{ kind: 'plan', planKind: 'race' }, 'Plan gestartet'],
  [{ kind: 'raceResult' }, 'Wettkampfergebnis'],
  [{ kind: 'change', note: { kind: 'goalTime', timeS: 3000 }, changeId: 'c1' }, 'Zielzeit: 50:00'],
])('names the cause %o', (cause, said) => {
  expect(fitness.cause(cause, { unit: 'km', today: '2026-12-15' })).toBe(said);
});

describe('the result behind it', () => {
  const result: RaceResult = { distanceM: 10_000, timeS: 3171, date: '2026-11-14' };
  it.each<[RaceResult | undefined, 'km' | 'mi', string]>([
    [undefined, 'km', 'Aus deinem Niveau geschätzt'],
    [result, 'km', '10 km in 52:51, von dir eingegeben'],
    [{ ...result, source: 'timeTrial' }, 'km', 'Testlauf: 10 km in 52:51'],
    [{ ...result, source: 'tuneUp' }, 'km', 'Wettkampf: 10 km in 52:51'],
    [{ ...result, source: 'training' }, 'km', 'Aus deinem Training: 10 km in 52:51'],
    [
      { ...result, distanceM: 21_097.5, timeS: 6300 },
      'km',
      'Halbmarathon in 1:45:00, von dir eingegeben',
    ],
    [{ ...result, distanceM: 8046.72 }, 'mi', '5 mi in 52:51, von dir eingegeben'],
  ])('%o in %s', (basis, unit, said) => {
    expect(fitness.basis(basis, unit)).toBe(said);
  });
});

describe('the pace check', () => {
  it('has the texts of the page', () => {
    expect(paceCheck).toMatchObject({
      title: 'Pace-Check',
      byEffort: 'In diesem Plan läufst du nach Intensität, deshalb gibt es keinen Pace-Check.',
      status: {
        onTarget: 'Im Zielbereich',
        runningFast: 'Schneller als geplant',
        struggling: 'Es fällt dir schwer',
      },
      sessions: 'Einheiten',
      kind: { speed: 'Tempo', long: 'Lang' },
      noneLogged: 'Noch nichts eingetragen.',
      legend: 'Grau hinterlegt: der Zielbereich. Höher ist schneller.',
      chart: 'Geschwindigkeit der Wiederholungen im Vergleich zum Zielbereich',
    });
  });

  it('says since when', () => {
    expect(paceCheck.since('2026-12-01')).toBe('Seit 1. Dez.');
    expect(paceCheck.noData('2026-12-01')).toBe('Keine Läufe mit Pace-Vorgabe seit 1. Dez.');
  });

  it('names an effort', () => {
    expect(paceCheck.effort(7)).toBe('7/10');
  });

  it.each<[NonNullable<PaceSession['conditions']>, string]>([
    ['heat', '3. Dez. · Heißer Tag: zählt nicht'],
    ['altitude', '3. Dez. · In der Höhe: zählt nicht'],
    ['both', '3. Dez. · Hitze und Höhe: zählt nicht'],
  ])('leaves out a session for %s', (conditions, said) => {
    expect(paceCheck.notCounted('2026-12-03', conditions)).toBe(said);
  });

  it('names a session without paces', () => {
    expect(paceCheck.noPaces('2026-12-03')).toBe('3. Dez. · keine Paces der Wiederholungen');
  });

  const band = { minKph: 12, maxKph: 13 };
  const session = { date: '2026-12-03', effort: 7, fastestKph: 13.4, slowestKph: 12.5 };
  it('describes a session', () => {
    expect(paceCheck.session(session, band, 'km')).toBe(
      '3. Dez., Anstrengung 7: 12,5–13,4 km/h, Zielbereich 12,0–13,0 km/h',
    );
    expect(paceCheck.session(session, band, 'mi')).toBe(
      '3. Dez., Anstrengung 7: 7,8–8,3 mph, Zielbereich 7,5–8,1 mph',
    );
  });

  it('describes a session of one speed, without an effort', () => {
    const steady = { date: '2026-12-03', fastestKph: 12.5, slowestKph: 12.5 };
    expect(paceCheck.session(steady, band, 'km')).toBe(
      '3. Dez., ohne Anstrengungswert: 12,5 km/h, Zielbereich 12,0–13,0 km/h',
    );
  });
});
