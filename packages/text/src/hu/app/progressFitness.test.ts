import type { FitnessCause, PaceSession, RaceResult } from '@plansays/engine';
import type { FitnessSource } from '../../codes.js';
import { textFor } from '../../text.js';

const { fitness, paceCheck } = textFor('hu').progress;

describe('where the fitness comes from', () => {
  const date = '2026-12-11';
  const race = { distanceM: 5000, date };
  it.each<[FitnessSource, string, string]>([
    [{ from: 'level' }, 'A szinted alapján', 'a szinted alapján'],
    [
      { from: 'timeTrial', date },
      'A felmérő futásod alapján, dec. 11.',
      'a felmérő futásod alapján, dec. 11.',
    ],
    [{ from: 'training', date }, 'Az edzéseid alapján, dec. 11.', 'az edzéseid alapján, dec. 11.'],
    [
      { from: 'tuneUp', race, inPlan: true },
      'A versenyed alapján: Felkészülési 5 km, dec. 11.',
      'a versenyed alapján: Felkészülési 5 km, dec. 11.',
    ],
    [
      { from: 'tuneUp', race: { ...race, name: 'Parkrun' }, inPlan: true },
      'A versenyed alapján: Parkrun, dec. 11.',
      'a versenyed alapján: Parkrun, dec. 11.',
    ],
    [
      { from: 'tuneUp', race, inPlan: false },
      'A versenyed alapján: 5 km, dec. 11.',
      'a versenyed alapján: 5 km, dec. 11.',
    ],
    [
      { from: 'entered', race: { distanceM: 21_100, date } },
      'A megadott időd alapján: félmaraton, dec. 11.',
      'a megadott időd alapján: félmaraton, dec. 11.',
    ],
    [
      { from: 'entered', race: { distanceM: 8000, date } },
      'A megadott időd alapján: 8 km, dec. 11.',
      'a megadott időd alapján: 8 km, dec. 11.',
    ],
  ])('%o', (source, ownLine, inSentence) => {
    expect(fitness.source(source, 'ownLine', 'km')).toBe(ownLine);
    expect(fitness.source(source, 'inSentence', 'km')).toBe(inSentence);
  });

  it('gives an unnamed distance in the unit', () => {
    const source = { from: 'entered', race: { distanceM: 8046.72, date } } as const;
    expect(fitness.source(source, 'inSentence', 'mi')).toBe(
      'a megadott időd alapján: 5 mi, dec. 11.',
    );
  });

  it('names the time trial that will check it', () => {
    expect(fitness.timeTrialCheck('2027-01-07')).toBe(
      'Következő ellenőrzés: felmérő futás, jan. 7.',
    );
  });
});

it('says how the 10K changed', () => {
  expect(fitness.tenKChange(179, '2026-09-22')).toBe('2:59 javulás 10 km-en szept. 22. óta');
  expect(fitness.tenKChange(-179, '2026-09-22')).toBe('2:59 romlás 10 km-en szept. 22. óta');
});

it('has the texts of the page', () => {
  expect(fitness).toMatchObject({
    ifRacedToday: 'Ha ma versenyeznél',
    note: 'Az időket ugyanabból az edzettségből számoljuk, mint a terved tempóit. A valódi időd attól is függ, mennyit adsz bele aznap, és milyen az időjárás.',
    estimated: 'Becsült 10 km-es idő',
    fasterIsHigher: 'Minél feljebb, annál gyorsabb',
    whatChanged: 'Mitől változott?',
    rebuilt:
      'A korábbi edzettségi előzményeidet nem sikerült beolvasni, ezért a terveid alapján újra kiszámoltuk őket.',
    none: 'Itt látod majd az edzettségedet, ha lesz céltempós terved.',
  });
});

it('describes the trend', () => {
  const first = { timeS: 3300, date: '2026-09-22' };
  expect(fitness.trend([first])).toBe('Becsült 10 km-es idő: 55:00 (szept. 22.)');
  expect(fitness.trend([first, { timeS: 3121, date: '2026-12-01' }])).toBe(
    'Becsült 10 km-es idő: 55:00 (szept. 22.), 52:01 (dec. 1.)',
  );
});

it.each<[FitnessCause, string]>([
  [{ kind: 'plan', planKind: 'recovery' }, 'Regeneráció kezdete'],
  [{ kind: 'plan', planKind: 'race' }, 'Terv kezdete'],
  [{ kind: 'plan', planKind: 'base' }, 'Terv kezdete'],
  [{ kind: 'raceResult' }, 'Versenyeredmény'],
  [{ kind: 'change', note: { kind: 'goalTime', timeS: 3000 }, changeId: 'c1' }, 'Célidő: 50:00'],
])('names the cause %o', (cause, said) => {
  expect(fitness.cause(cause, { unit: 'km', today: '2026-12-15' })).toBe(said);
});

describe('the result behind it', () => {
  const result: RaceResult = { distanceM: 10_000, timeS: 3171, date: '2026-11-14' };
  it.each<[RaceResult | undefined, 'km' | 'mi', string]>([
    [undefined, 'km', 'A szinted alapján becsülve'],
    [result, 'km', 'Általad megadott idő: 10 km, 52:51'],
    [{ ...result, source: 'timeTrial' }, 'km', 'Felmérő futás: 10 km, 52:51'],
    [{ ...result, source: 'tuneUp' }, 'km', 'Verseny: 10 km, 52:51'],
    [{ ...result, source: 'training' }, 'km', 'Az edzéseid alapján: 10 km, 52:51'],
    [
      { ...result, distanceM: 21_097.5, timeS: 6300 },
      'km',
      'Általad megadott idő: félmaraton, 1:45:00',
    ],
    [{ ...result, distanceM: 8046.72 }, 'mi', 'Általad megadott idő: 5 mi, 52:51'],
  ])('%o in %s', (basis, unit, said) => {
    expect(fitness.basis(basis, unit)).toBe(said);
  });
});

describe('the pace check', () => {
  it('has the texts of the page', () => {
    expect(paceCheck).toMatchObject({
      title: 'Tempóellenőrzés',
      byEffort: 'Ebben a tervben az intenzitás számít, nem a tempó, ezért nincs tempóellenőrzés.',
      status: {
        onTarget: 'Jó tempóban futsz',
        runningFast: 'A célnál gyorsabban futsz',
        struggling: 'Nehezen tartod a tempót',
      },
      sessions: 'Edzések',
      kind: { speed: 'Gyorsasági', long: 'Hosszú' },
      noneLogged: 'Még nincs naplózott edzés.',
      legend: 'A szürke sáv a céltartomány. Minél feljebb, annál gyorsabb.',
      chart: 'Az ismétlések sebessége a céltartományhoz képest',
    });
  });

  it('says since when', () => {
    expect(paceCheck.since('2026-12-01')).toBe('dec. 1. óta');
    expect(paceCheck.noData('2026-12-01')).toBe('Nincs céltempós futás dec. 1. óta');
  });

  it('names an effort', () => {
    expect(paceCheck.effort(7)).toBe('7/10');
  });

  it.each<[NonNullable<PaceSession['conditions']>, string]>([
    ['heat', 'dec. 3. · Meleg nap: nem számít bele'],
    ['altitude', 'dec. 3. · Magaslaton: nem számít bele'],
    ['both', 'dec. 3. · Meleg és magaslat: nem számít bele'],
  ])('leaves out a session for %s', (conditions, said) => {
    expect(paceCheck.notCounted('2026-12-03', conditions)).toBe(said);
  });

  it('names a session without paces', () => {
    expect(paceCheck.noPaces('2026-12-03')).toBe('dec. 3. · nincs megadva az ismétlések tempója');
  });

  const band = { minKph: 12, maxKph: 13 };
  const session = { date: '2026-12-03', effort: 7, fastestKph: 13.4, slowestKph: 12.5 };
  it('describes a session', () => {
    expect(paceCheck.session(session, band, 'km')).toBe(
      'dec. 3., 7/10-es intenzitás: 12,5–13,4 km/h, a céltartomány 12,0–13,0 km/h',
    );
    expect(paceCheck.session(session, band, 'mi')).toBe(
      'dec. 3., 7/10-es intenzitás: 7,8–8,3 mph, a céltartomány 7,5–8,1 mph',
    );
  });

  it('describes a session of one speed, without an effort', () => {
    const steady = { date: '2026-12-03', fastestKph: 12.5, slowestKph: 12.5 };
    expect(paceCheck.session(steady, band, 'km')).toBe(
      'dec. 3., nincs megadva intenzitás: 12,5 km/h, a céltartomány 12,0–13,0 km/h',
    );
  });
});
