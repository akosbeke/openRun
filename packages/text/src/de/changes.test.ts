import type { ActivityType, ChangeNote, DistanceUnit } from '@plansays/engine';
import { changeText } from './changes.js';
import { germanFormat } from './format.js';

const change = changeText(germanFormat());
const TODAY = '2026-12-09';
const say = (note: ChangeNote, unit: DistanceUnit = 'km') => change(note, { unit, today: TODAY });

// The run a change after an activity is about
const ON = { session: 'easy', date: TODAY } as const;

type Shorten = Extract<ChangeNote, { kind: 'shorten' }>;
const shorten = (target: Shorten['target'], session: Shorten['session'] = 'easy'): Shorten => ({
  kind: 'shorten',
  session,
  date: '2026-12-19',
  target,
});
const move = (
  session: Extract<ChangeNote, { kind: 'move' }>['session'],
  toDate = '2026-12-19',
  fromDate = '2026-12-17',
): ChangeNote => ({ kind: 'move', session, fromDate, toDate });

// Every kind: in km, and in miles where it differs
const TITLES: [note: ChangeNote, km: string, mi?: string][] = [
  [move('easy', '2026-12-14'), 'Lockeren Lauf auf Montag verschieben'],
  [move('easy', '2026-12-16'), 'Lockeren Lauf auf Mittwoch verschieben'],
  [move('hill-sprints'), 'Kurze Bergsprints auf Samstag verschieben'],
  [move('fartlek-light'), 'Leichtes Fahrtspiel auf Samstag verschieben'],
  [move('reps-400'), '400er-Wiederholungen auf Samstag verschieben'],
  [move('sharpener'), 'Kurze Einheit in der Wettkampfwoche auf Samstag verschieben'],
  [move('strength', '2026-12-15'), 'Krafttraining auf Dienstag verschieben'],
  [move('long-easy', '2026-12-06', '2026-12-07'), 'Langen Lauf auf So, 6. Dez. verschieben'],
  [move('easy', '2027-01-04', '2027-01-03'), 'Lockeren Lauf auf Mo, 4. Jan. verschieben'],
  [move('strength', '2026-12-14', '2026-12-13'), 'Krafttraining auf Mo, 14. Dez. verschieben'],
  [
    { kind: 'movedToRunDay', session: 'easy', fromDate: '2026-12-11', toDate: '2026-12-10' },
    'Lockeren Lauf auf den Tag verschoben, an dem du gelaufen bist',
  ],
  [shorten({ metres: 1000, unit: 'km' }), 'Lockeren Lauf auf 1 km kürzen'],
  [
    shorten({ metres: 5200, unit: 'km' }, 'long-fast-finish'),
    'Langen Lauf mit Endbeschleunigung auf 5,2 km kürzen',
  ],
  [shorten({ metres: 10_000, unit: 'km' }), 'Lockeren Lauf auf 10 km kürzen'],
  [shorten({ metres: 8046.72, unit: 'mi' }), 'Lockeren Lauf auf 5 mi kürzen'],
  [shorten({ seconds: 2400 }, 'run-walk'), 'Geh-Lauf-Training auf 40 min kürzen'],
  [shorten({ seconds: 5400 }), 'Lockeren Lauf auf 1 h 30 min kürzen'],
  [{ kind: 'easeOff', start: '2026-12-10', days: 5 }, 'Nicht ganz fit · 5 Tage ab 10. Dez.'],
  [
    { kind: 'goAway', start: '2026-12-21', end: '2026-12-23', running: 'none' },
    'Unterwegs: 21.–23. Dez.',
  ],
  [
    { kind: 'goAway', start: '2026-12-29', end: '2027-01-02', running: 'easy' },
    'Unterwegs: 29. Dez. – 2. Jan. · lockere Läufe',
  ],
  [
    { kind: 'goAway', start: '2026-12-21', end: '2026-12-21', running: 'none' },
    'Unterwegs: 21. Dez.',
  ],
  [{ kind: 'days', from: '2026-12-14' }, 'Lauftage ändern: ab 14. Dez.'],
  [{ kind: 'style', from: '2027-02-01' }, 'Umfang und Schwierigkeit: ab 1. Febr.'],
  [{ kind: 'unit', unit: 'mi', from: '2026-12-14' }, 'Plan in Meilen: ab 14. Dez.'],
  [{ kind: 'unit', unit: 'km', from: '2026-12-14' }, 'Plan in Kilometern: ab 14. Dez.'],
  [{ kind: 'tuneUp', date: '2027-01-02', distanceM: 5000 }, 'Testwettkampf: 5 km, 2. Jan.'],
  [{ kind: 'tuneUp', date: '2027-01-02', distanceM: 1609 }, 'Testwettkampf: 1 Meile, 2. Jan.'],
  [
    { kind: 'tuneUp', date: '2027-01-02', distanceM: 8047 },
    'Testwettkampf: 8 km, 2. Jan.',
    'Testwettkampf: 5 mi, 2. Jan.',
  ],
  [
    { kind: 'tuneUp', date: '2027-01-02', distanceM: 21_097.5 },
    'Testwettkampf: Halbmarathon, 2. Jan.',
  ],
  [
    { kind: 'tuneUp', date: '2027-01-02', distanceM: 21_097.5, name: 'Rund um Wien' },
    'Testwettkampf: Rund um Wien, 2. Jan.',
  ],
  [{ kind: 'goalTime', timeS: 3725 }, 'Zielzeit: 1:02:05'],
  [{ kind: 'goalTime' }, 'Zielzeit entfernt'],
  [{ kind: 'easeBackIn' }, 'Langsam wieder einsteigen'],
  [{ kind: 'pacesFromTraining' }, 'Paces anhand des Trainings aktualisieren'],
  [{ kind: 'addActivity', date: TODAY, type: 'hike' }, 'Wanderung hinzufügen'],
  [{ kind: 'addActivity', date: TODAY, type: 'other' }, 'Aktivität hinzufügen'],
  [{ kind: 'removeActivity', date: TODAY, type: 'cycle' }, 'Radfahrt entfernen'],
  [{ kind: 'hotDay', date: TODAY, value: 30, unit: 'C' }, 'Hitze heute: 30 °C'],
  [{ kind: 'hotDay', date: '2026-12-12', value: 72, unit: 'F' }, 'Hitze am 12. Dez.: 72 °F'],
  [{ kind: 'notHot', date: TODAY }, 'Heute keine Hitze'],
  [{ kind: 'notHot', date: '2027-01-01' }, 'Keine Hitze am 1. Jan.'],
  [
    { kind: 'altitude', start: '2026-12-21', end: '2026-12-25', value: 1500, unit: 'm' },
    'Auf 1.500 m Höhe: 21.–25. Dez.',
  ],
  [
    { kind: 'altitude', start: '2026-12-21', end: '2026-12-25', value: 4921, unit: 'ft' },
    'Auf 4.921 ft Höhe: 21.–25. Dez.',
  ],
  [
    { kind: 'raceTime', distanceM: 10_000, timeS: 2700 },
    'Wettkampfzeit aktualisieren: 10 km in 45:00',
  ],
  [
    { kind: 'raceTime', distanceM: 21_097.5, timeS: 6000 },
    'Wettkampfzeit aktualisieren: 21,1 km in 1:40:00',
    'Wettkampfzeit aktualisieren: Halbmarathon in 1:40:00',
  ],
  [{ kind: 'shortenAfter', ...ON, type: 'cycle' }, 'Nach deiner Radfahrt kürzen'],
  [{ kind: 'shortenAfter', ...ON }, 'Nach deiner Aktivität kürzen'],
];

describe('German change titles', () => {
  it.each(TITLES)('%j', (note, km, mi = km) => {
    expect(say(note, 'km')).toBe(km);
    expect(say(note, 'mi')).toBe(mi);
  });

  it.each<[ActivityType, string]>([
    ['walk', 'Nach deinem Spaziergang leichter machen'],
    ['hike', 'Nach deiner Wanderung leichter machen'],
    ['stairs', 'Nach deinem Treppentraining leichter machen'],
    ['downhillSki', 'Nach deinem Skitag leichter machen'],
  ])('eases after an activity: %s', (type, title) => {
    expect(say({ kind: 'easeAfter', ...ON, type })).toBe(title);
  });

  it('says today only on the day of the note', () => {
    const note: ChangeNote = { kind: 'hotDay', date: '2026-12-22', value: 22, unit: 'C' };
    expect(change(note, { unit: 'km', today: '2026-12-22' })).toBe('Hitze heute: 22 °C');
    expect(change(note, { unit: 'km', today: '2026-12-23' })).toBe('Hitze am 22. Dez.: 22 °C');
  });
});
