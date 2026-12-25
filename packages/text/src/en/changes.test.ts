import { addActivity, generatePlan } from '@plansays/engine';
import type { ActivitySuggestion, ChangeNote, DistanceUnit, Plan } from '@plansays/engine';
import { changeNote } from '@plansays/training';
import type { NoteExtra, PlanChangeBody } from '@plansays/training';
import { benchmarkRequest } from '../../../engine/src/fixtures/requests.js';
import { textFor } from '../text.js';

const TODAY = '2026-12-09';

const hike = { date: '2026-12-12', type: 'hike' as const, minutes: 90 };
const plan = addActivity(generatePlan(benchmarkRequest()), hike, TODAY).proposed;
const idOf = (find: (s: Plan['weeks'][number]['sessions'][number]) => boolean): string => {
  const found = plan.weeks.flatMap((w) => w.sessions).find(find);
  if (!found) throw new Error('no such session');
  return found.id;
};
const easyRun = idOf((s) => s.kind === 'run' && s.nameId === 'easy');
const strength = idOf((s) => s.kind === 'strength');
const suggestion: ActivitySuggestion = {
  activityId: 'a1',
  sessionId: easyRun,
  run: 'long',
  ratio: 1.2,
  comparison: 'harder',
  when: 'yesterday',
  runDay: 'today',
  canShorten: true,
  canEase: true,
};
const altitude = (metres: number): PlanChangeBody => ({
  op: 'atAltitude',
  args: { stay: { window: { start: '2026-12-21', days: 5 }, metres } },
});

const { change } = textFor('en');
const label = (body: PlanChangeBody, unit: DistanceUnit, extra?: NoteExtra): string =>
  change(changeNote(body, plan, unit, extra), { unit, today: TODAY });

// One change of every kind: its label for a runner in km, and in miles
const LABELS: [body: PlanChangeBody, km: string, mi: string, extra?: NoteExtra][] = [
  [
    { op: 'moveSession', args: { sessionId: easyRun, toDate: '2026-11-28' } },
    'Move Easy run to Saturday',
    'Move Easy run to Saturday',
  ],
  [
    { op: 'moveSession', args: { sessionId: strength, toDate: '2026-11-24' } },
    'Move strength to Tuesday',
    'Move strength to Tuesday',
  ],
  [
    { op: 'shortenSession', args: { sessionId: easyRun, target: { metres: 8046.72 } } },
    'Shorten Easy run to 8 km',
    'Shorten Easy run to 5 mi',
  ],
  [
    { op: 'shortenSession', args: { sessionId: easyRun, target: { seconds: 5400 } } },
    'Shorten Easy run to 1 h 30 min',
    'Shorten Easy run to 1 h 30 min',
  ],
  [
    { op: 'shortenSession', args: { sessionId: easyRun, target: { seconds: 2400 } } },
    'Shorten Easy run to 40 min',
    'Shorten Easy run to 40 min',
  ],
  [
    { op: 'easeOff', args: { window: { start: '2026-12-10', days: 5 } } },
    'Not feeling 100% · 5 days from 10 Dec',
    'Not feeling 100% · 5 days from 10 Dec',
  ],
  [
    { op: 'goAway', args: { trip: { start: '2026-12-21', end: '2026-12-23', running: 'none' } } },
    'Going away 21–23 Dec',
    'Going away 21–23 Dec',
  ],
  [
    { op: 'goAway', args: { trip: { start: '2026-12-29', end: '2027-01-02', running: 'easy' } } },
    'Going away 29 Dec–2 Jan · easy runs',
    'Going away 29 Dec–2 Jan · easy runs',
  ],
  [
    { op: 'goAway', args: { trip: { start: '2026-12-21', end: '2026-12-21', running: 'none' } } },
    'Going away 21 Dec',
    'Going away 21 Dec',
  ],
  [
    {
      op: 'changeDays',
      args: {
        change: {
          from: '2026-12-14',
          days: { availableDays: ['mon', 'wed', 'sat'], longRunDay: 'sat', runsPerWeek: 3 },
        },
      },
    },
    'Change running days: from 14 Dec',
    'Change running days: from 14 Dec',
  ],
  [
    {
      op: 'changeStyle',
      args: { change: { from: '2026-12-14', style: { volume: 'steady', difficulty: 'balanced' } } },
    },
    'Volume and difficulty: from 14 Dec',
    'Volume and difficulty: from 14 Dec',
  ],
  [
    { op: 'addTuneUp', args: { race: { date: '2027-01-02', distanceM: 5000 } } },
    'Tune-up race: Tune-up 5K, 2 Jan',
    'Tune-up race: Tune-up 5K, 2 Jan',
  ],
  [
    { op: 'addTuneUp', args: { race: { date: '2027-01-02', distanceM: 8047 } } },
    'Tune-up race: Tune-up 8 km, 2 Jan',
    'Tune-up race: Tune-up 5 mi, 2 Jan',
  ],
  [{ op: 'setGoalTime', args: { goalTimeS: 3725 } }, 'Goal time: 1:02:05', 'Goal time: 1:02:05'],
  [{ op: 'setGoalTime', args: {} }, 'Goal time cleared', 'Goal time cleared'],
  [{ op: 'easeBackIn', args: {} }, 'Ease back in', 'Ease back in'],
  [{ op: 'addActivity', args: { activity: hike } }, 'Add hike', 'Add hike'],
  [
    { op: 'removeActivity', args: { sessionId: idOf((s) => s.kind === 'activity') } },
    'Remove hike',
    'Remove hike',
  ],
  [
    { op: 'hotDay', args: { day: { date: TODAY, celsius: 30 } } },
    'Hot today: 30 °C',
    'Hot today: 86 °F',
  ],
  [
    { op: 'hotDay', args: { day: { date: '2026-12-12', celsius: 22 } } },
    'Hot on 12 Dec: 22 °C',
    'Hot on 12 Dec: 72 °F',
  ],
  [{ op: 'clearHotDay', args: { date: TODAY } }, 'Not hot today', 'Not hot today'],
  [{ op: 'clearHotDay', args: { date: '2026-12-12' } }, 'Not hot on 12 Dec', 'Not hot on 12 Dec'],
  [altitude(1500), 'At 1,500 m 21–25 Dec', 'At 4,921 ft 21–25 Dec'],
  [
    { op: 'recalibrate', args: { result: { distanceM: 10_000, timeS: 2700, date: TODAY } } },
    'Update race time: 10 km in 45:00',
    'Update race time: 10K in 45:00',
  ],
  [
    { op: 'recalibrate', args: { result: { distanceM: 21_097.5, timeS: 6000, date: TODAY } } },
    'Update race time: 21.1 km in 1:40:00',
    'Update race time: Half marathon in 1:40:00',
  ],
  [
    { op: 'recalibrate', args: { result: { distanceM: 8047, timeS: 2400, date: TODAY } } },
    'Update race time: 8 km in 40:00',
    'Update race time: 5 mi in 40:00',
  ],
  [
    { op: 'changeUnit', args: { from: '2026-12-14', unit: 'mi' } },
    'Plan in miles: from 14 Dec',
    'Plan in miles: from 14 Dec',
  ],
  [
    { op: 'changeUnit', args: { from: '2026-12-14', unit: 'km' } },
    'Plan in kilometres: from 14 Dec',
    'Plan in kilometres: from 14 Dec',
  ],
  [
    { op: 'addTuneUp', args: { race: { date: '2027-01-02', distanceM: 5000, name: 'Parkrun' } } },
    'Tune-up race: Parkrun, 2 Jan',
    'Tune-up race: Parkrun, 2 Jan',
  ],
  [
    { op: 'shortenForActivity', args: { suggestion } },
    'Shorten after your activity',
    'Shorten after your activity',
  ],
  [
    { op: 'easeForActivity', args: { suggestion } },
    'Ease after your activity',
    'Ease after your activity',
  ],
  [
    { op: 'shortenForActivity', args: { suggestion } },
    'Shorten after your ride',
    'Shorten after your ride',
    { activityType: 'cycle' },
  ],
  [
    { op: 'easeForActivity', args: { suggestion } },
    'Ease after your ski day',
    'Ease after your ski day',
    { activityType: 'downhillSki' },
  ],
];

describe('change descriptions', () => {
  it.each(LABELS)('%j reads as today', (body, km, mi, extra) => {
    expect(label(body, 'km', extra)).toBe(km);
    expect(label(body, 'mi', extra)).toBe(mi);
  });

  it('keeps the number the runner typed', () => {
    const hot: PlanChangeBody = {
      op: 'hotDay',
      args: { day: { date: '2026-12-12', celsius: 22 } },
    };
    expect(label(hot, 'mi', { value: 71 })).toBe('Hot on 12 Dec: 71 °F');
    expect(label(altitude(1981), 'mi', { value: 6500 })).toBe('At 6,500 ft 21–25 Dec');
  });

  it('names the date too when a session moves to another week', () => {
    const { change: american } = textFor('en', 'US');
    const move = (session: 'long-easy' | 'strength', fromDate: string, toDate: string) =>
      [change, american].map((words) =>
        words({ kind: 'move', session, fromDate, toDate }, { unit: 'km', today: TODAY }),
      );
    expect(move('long-easy', '2026-12-07', '2026-12-06')).toEqual([
      'Move Long run to Sun 6 Dec',
      'Move Long run to Sun, Dec 6',
    ]);
    expect(move('strength', '2027-01-03', '2027-01-04')).toEqual([
      'Move strength to Mon 4 Jan',
      'Move strength to Mon, Jan 4',
    ]);
    // Monday to Sunday of one week
    expect(move('long-easy', '2026-12-07', '2026-12-13')[0]).toBe('Move Long run to Sunday');
  });

  it('words the notes no plan change makes by itself', () => {
    const on = { unit: 'km', today: TODAY } as const;
    const days = { fromDate: '2026-12-11', toDate: '2026-12-10' } as const;
    expect(change({ kind: 'movedToRunDay', session: 'easy', ...days }, on)).toBe(
      'Moved Easy run to the day you ran it',
    );
    expect(change({ kind: 'pacesFromTraining' }, on)).toBe('Update paces from training');
  });

  it('says today only on the day of the note', () => {
    const hot: ChangeNote = { kind: 'hotDay', date: '2026-12-22', value: 22, unit: 'C' };
    const cool: ChangeNote = { kind: 'notHot', date: '2026-12-22' };
    const on = (note: ChangeNote, today: string) => change(note, { unit: 'km', today });
    expect(on(hot, '2026-12-22')).toBe('Hot today: 22 °C');
    expect(on(hot, '2026-12-23')).toBe('Hot on 22 Dec: 22 °C');
    expect(on(cool, '2026-12-22')).toBe('Not hot today');
    expect(on(cool, '2026-12-23')).toBe('Not hot on 22 Dec');
  });

  it('keeps typed values in their unit after a unit switch, and shows race distances in the new one', () => {
    const inKm = (note: ChangeNote) => change(note, { unit: 'km', today: TODAY });
    expect(inKm({ kind: 'hotDay', date: '2026-12-22', value: 72, unit: 'F' })).toBe(
      'Hot on 22 Dec: 72 °F',
    );
    const target = { metres: 8046.72, unit: 'mi' } as const;
    expect(inKm({ kind: 'shorten', session: 'easy', date: '2026-12-19', target })).toBe(
      'Shorten Easy run to 5 mi',
    );
    expect(inKm({ kind: 'tuneUp', date: '2027-01-02', distanceM: 8047 })).toBe(
      'Tune-up race: Tune-up 8 km, 2 Jan',
    );
  });
});
