import { ACTIVITY_TYPES } from '@plansays/engine';
import type { ActivityType, ChangeNote, DistanceUnit } from '@plansays/engine';
import { changeText } from './changes.js';
import { hungarianFormat } from './format.js';

const change = changeText(hungarianFormat());
const TODAY = '2026-12-09';
const say = (note: ChangeNote, unit: DistanceUnit = 'km') => change(note, { unit, today: TODAY });

// The run a change after an activity is about
const ON = { session: 'easy', date: TODAY } as const;

type Shorten = Extract<ChangeNote, { kind: 'shorten' }>;
const shorten = (target: Shorten['target']): Shorten => ({
  kind: 'shorten',
  session: 'easy',
  date: '2026-12-19',
  target,
});

// Every kind: in km, and in miles where it differs
const TITLES: [note: ChangeNote, km: string, mi?: string][] = [
  ...(
    [
      ['2026-12-14', 'hétfőre'],
      ['2026-12-15', 'keddre'],
      ['2026-12-16', 'szerdára'],
      ['2026-12-17', 'csütörtökre'],
      ['2026-12-18', 'péntekre'],
      ['2026-12-19', 'szombatra'],
      ['2026-12-20', 'vasárnapra'],
    ] as const
  ).map(([toDate, day]): [ChangeNote, string] => [
    { kind: 'move', session: 'easy-strides', fromDate: '2026-12-17', toDate },
    `Áthelyezés ${day}: Könnyű futás stride-okkal`,
  ]),
  [
    { kind: 'move', session: 'strength', fromDate: '2026-12-14', toDate: '2026-12-15' },
    'Áthelyezés keddre: Erősítés',
  ],
  [
    { kind: 'move', session: 'long-easy', fromDate: '2026-12-07', toDate: '2026-12-06' },
    'Áthelyezés dec. 6-ára, vasárnapra: Hosszú futás',
  ],
  [
    { kind: 'move', session: 'easy', fromDate: '2027-01-03', toDate: '2027-01-04' },
    'Áthelyezés jan. 4-ére, hétfőre: Könnyű futás',
  ],
  [
    { kind: 'move', session: 'strength', fromDate: '2027-01-03', toDate: '2026-12-26' },
    'Áthelyezés dec. 26-ára, szombatra: Erősítés',
  ],
  [
    { kind: 'movedToRunDay', session: 'easy', fromDate: '2026-12-11', toDate: '2026-12-10' },
    'Áthelyezve a futás napjára: Könnyű futás',
  ],
  [shorten({ metres: 1000, unit: 'km' }), 'Rövidítés 1 km-re: Könnyű futás'],
  [shorten({ metres: 5200, unit: 'km' }), 'Rövidítés 5,2 km-re: Könnyű futás'],
  [shorten({ metres: 10_000, unit: 'km' }), 'Rövidítés 10 km-re: Könnyű futás'],
  [shorten({ metres: 8046.72, unit: 'mi' }), 'Rövidítés 5 mi-re: Könnyű futás'],
  [shorten({ seconds: 2400 }), 'Rövidítés 40 percre: Könnyű futás'],
  [shorten({ seconds: 3600 }), 'Rövidítés 1 órára: Könnyű futás'],
  [shorten({ seconds: 5400 }), 'Rövidítés 1 óra 30 percre: Könnyű futás'],
  [{ kind: 'easeOff', start: '2026-12-10', days: 5 }, 'Nem vagyok 100%-os · 5 nap dec. 10-étől'],
  [
    { kind: 'goAway', start: '2026-12-21', end: '2026-12-23', running: 'none' },
    'Távollét: dec. 21–23.',
  ],
  [
    { kind: 'goAway', start: '2026-12-29', end: '2027-01-02', running: 'easy' },
    'Távollét: dec. 29.–jan. 2. · könnyű futások',
  ],
  [
    { kind: 'goAway', start: '2026-12-21', end: '2026-12-21', running: 'none' },
    'Távollét: dec. 21.',
  ],
  [{ kind: 'days', from: '2026-12-14' }, 'Új futónapok dec. 14-étől'],
  [{ kind: 'style', from: '2027-02-01' }, 'Új heti táv és nehézség febr. 1-jétől'],
  [{ kind: 'unit', unit: 'mi', from: '2026-12-14' }, 'Terv mérföldben dec. 14-étől'],
  [{ kind: 'unit', unit: 'km', from: '2026-12-14' }, 'Terv kilométerben dec. 14-étől'],
  [{ kind: 'tuneUp', date: '2027-01-02', distanceM: 5000 }, 'Felkészülési verseny: 5 km, jan. 2.'],
  [
    { kind: 'tuneUp', date: '2027-01-02', distanceM: 8047 },
    'Felkészülési verseny: 8 km, jan. 2.',
    'Felkészülési verseny: 5 mi, jan. 2.',
  ],
  [
    { kind: 'tuneUp', date: '2027-01-02', distanceM: 21_097.5 },
    'Felkészülési verseny: félmaraton, jan. 2.',
  ],
  [
    { kind: 'tuneUp', date: '2027-01-02', distanceM: 21_097.5, name: 'Balaton Félmaraton' },
    'Felkészülési verseny: Balaton Félmaraton, jan. 2.',
  ],
  [{ kind: 'goalTime', timeS: 3725 }, 'Célidő: 1:02:05'],
  [{ kind: 'goalTime' }, 'Célidő törölve'],
  [{ kind: 'easeBackIn' }, 'Fokozatos visszatérés'],
  [{ kind: 'pacesFromTraining' }, 'Tempók frissítése az edzések alapján'],
  [{ kind: 'addActivity', date: TODAY, type: 'hike' }, 'Túra hozzáadása'],
  [{ kind: 'removeActivity', date: TODAY, type: 'racketSport' }, 'Ütős sport törlése'],
  [{ kind: 'hotDay', date: TODAY, value: 30, unit: 'C' }, 'Meleg nap ma: 30 °C'],
  [{ kind: 'hotDay', date: '2026-12-12', value: 72, unit: 'F' }, 'Meleg nap dec. 12-én: 72 °F'],
  [{ kind: 'notHot', date: TODAY }, 'Ma nincs meleg'],
  [{ kind: 'notHot', date: '2027-01-01' }, 'Nincs meleg jan. 1-jén'],
  [
    { kind: 'altitude', start: '2026-12-21', end: '2026-12-25', value: 1500, unit: 'm' },
    'Magaslati tartózkodás: 1500 m, dec. 21–25.',
  ],
  [
    { kind: 'altitude', start: '2026-12-21', end: '2026-12-25', value: 4921, unit: 'ft' },
    'Magaslati tartózkodás: 4921 ft, dec. 21–25.',
  ],
  [{ kind: 'raceTime', distanceM: 10_000, timeS: 2700 }, 'Versenyidő frissítése: 10 km, 45:00'],
  [
    { kind: 'raceTime', distanceM: 21_097.5, timeS: 6000 },
    'Versenyidő frissítése: 21,1 km, 1:40:00',
    'Versenyidő frissítése: Félmaraton, 1:40:00',
  ],
  [{ kind: 'shortenAfter', ...ON, type: 'cycle' }, 'Rövidítés a kerékpározás után'],
  [{ kind: 'easeAfter', ...ON, type: 'downhillSki' }, 'Könnyítés a síelés után'],
];

describe('Hungarian change titles', () => {
  it.each(TITLES)('%j', (note, km, mi = km) => {
    expect(say(note, 'km')).toBe(km);
    expect(say(note, 'mi')).toBe(mi);
  });

  it('names every activity with its article', () => {
    const AFTER: Record<ActivityType, string> = {
      walk: 'a séta',
      hike: 'a túra',
      cycle: 'a kerékpározás',
      swim: 'az úszás',
      row: 'az evezés',
      elliptical: 'az ellipszistréneres edzés',
      stairs: 'a lépcsőzés',
      crossCountrySki: 'a sífutás',
      downhillSki: 'a síelés',
      snowboard: 'a snowboardozás',
      strength: 'az erősítés',
      hiit: 'a HIIT-edzés',
      yoga: 'a jóga',
      pilates: 'a pilates',
      dance: 'a tánc',
      climbing: 'a mászás',
      paddle: 'a kajak-kenu',
      teamSport: 'a csapatsport',
      racketSport: 'az ütős sport',
      other: 'a tevékenység',
    };
    for (const type of ACTIVITY_TYPES) {
      expect(say({ kind: 'easeAfter', ...ON, type })).toBe(`Könnyítés ${AFTER[type]} után`);
    }
  });

  it.each<[ActivityType, string]>([
    ['swim', 'Úszás'],
    ['elliptical', 'Ellipszistréneres edzés'],
    ['snowboard', 'Snowboardozás'],
    ['hiit', 'HIIT-edzés'],
    ['pilates', 'Pilates'],
    ['other', 'Tevékenység'],
  ])('adds and removes %s as "%s"', (type, title) => {
    expect(say({ kind: 'addActivity', date: TODAY, type })).toBe(`${title} hozzáadása`);
    expect(say({ kind: 'removeActivity', date: TODAY, type })).toBe(`${title} törlése`);
  });

  it('names an activity whose type is not known', () => {
    expect(say({ kind: 'shortenAfter', ...ON })).toBe('Rövidítés a tevékenység után');
  });

  it('says today only on the day of the note', () => {
    const note: ChangeNote = { kind: 'hotDay', date: '2026-12-22', value: 22, unit: 'C' };
    expect(change(note, { unit: 'km', today: '2026-12-22' })).toBe('Meleg nap ma: 22 °C');
    expect(change(note, { unit: 'km', today: '2026-12-23' })).toBe('Meleg nap dec. 22-én: 22 °C');
  });
});
