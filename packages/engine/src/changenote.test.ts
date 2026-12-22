import { checkChangeNote } from './changenote.js';
import type { ChangeNote } from './changenote.js';
import { InvalidRequestError } from './errors.js';

const NOTES: ChangeNote[] = [
  { kind: 'move', session: 'easy', toDate: '2026-12-19' },
  { kind: 'move', session: 'strength', toDate: '2026-12-19' },
  { kind: 'movedToRunDay', session: 'easy' },
  { kind: 'shorten', session: 'easy', target: { metres: 8046.72, unit: 'mi' } },
  { kind: 'shorten', session: 'easy', target: { seconds: 2400 } },
  { kind: 'easeOff', start: '2026-12-10', days: 5 },
  { kind: 'goAway', start: '2026-12-21', end: '2026-12-23', running: 'easy' },
  { kind: 'days', from: '2026-12-14' },
  { kind: 'style', from: '2026-12-14' },
  { kind: 'unit', from: '2026-12-14', unit: 'mi' },
  { kind: 'tuneUp', date: '2027-01-02', distanceM: 5000 },
  { kind: 'tuneUp', date: '2027-01-02', distanceM: 5000, name: '<b>x</b>' },
  { kind: 'goalTime' },
  { kind: 'goalTime', timeS: 3000 },
  { kind: 'easeBackIn' },
  { kind: 'pacesFromTraining' },
  { kind: 'addActivity', type: 'hike' },
  { kind: 'removeActivity', type: 'hike' },
  { kind: 'hotDay', date: '2026-12-22', value: 72, unit: 'F' },
  { kind: 'notHot', date: '2026-12-22' },
  { kind: 'altitude', start: '2026-12-21', end: '2026-12-25', value: 6500, unit: 'ft' },
  { kind: 'raceTime', distanceM: 10_000, timeS: 2700 },
  { kind: 'shortenAfter', type: 'cycle' },
  { kind: 'easeAfter' },
];

const refusal = (v: unknown): string => {
  try {
    checkChangeNote(v, 'note');
  } catch (e) {
    if (e instanceof InvalidRequestError) return e.field;
    throw e;
  }
  return 'accepted';
};

describe('checkChangeNote', () => {
  it.each(NOTES)('takes %j as it is, and refuses it with another field', (note) => {
    expect(checkChangeNote(structuredClone(note), 'note')).toEqual(note);
    expect(refusal({ ...note, label: 'Changed' })).toBe('note.label');
  });

  it.each([
    [undefined, 'note'],
    ['Moved a run', 'note'],
    [{}, 'note.kind'],
    [{ kind: 'magic' }, 'note.kind'],
    [{ kind: 'toString' }, 'note.kind'],
    [{ kind: 'move', session: 'strides', toDate: '2026-12-19' }, 'note.session'],
    [{ kind: 'move', session: 'easy', toDate: '2026-13-01' }, 'note.toDate'],
    [{ kind: 'movedToRunDay', session: 'strength' }, 'note.session'],
    [{ kind: 'shorten', session: 'easy', target: {} }, 'note.target.metres'],
    [{ kind: 'shorten', session: 'easy', target: { metres: 5000 } }, 'note.target.unit'],
    [
      { kind: 'shorten', session: 'easy', target: { seconds: 60, metres: 5000, unit: 'km' } },
      'note.target.metres',
    ],
    [{ kind: 'shorten', session: 'easy', target: { seconds: 0 } }, 'note.target.seconds'],
    [{ kind: 'easeOff', start: '2026-12-10', days: 400 }, 'note.days'],
    [{ kind: 'goAway', start: '2026-12-10', end: '2026-12-09', running: 'none' }, 'note.end'],
    [{ kind: 'unit', from: '2026-12-14', unit: 'ly' }, 'note.unit'],
    [{ kind: 'tuneUp', date: '2027-01-02', distanceM: NaN }, 'note.distanceM'],
    [{ kind: 'tuneUp', date: '2027-01-02', distanceM: 5000, name: ' ' }, 'note.name'],
    [{ kind: 'tuneUp', date: '2027-01-02', distanceM: 5e3, name: 'x'.repeat(10_000) }, 'note.name'],
    [{ kind: 'goalTime', timeS: Infinity }, 'note.timeS'],
    [{ kind: 'addActivity' }, 'note.type'],
    [{ kind: 'easeAfter', type: 'nap' }, 'note.type'],
    [{ kind: 'hotDay', date: '2026-12-22', value: 72, unit: 'C' }, 'note.value'],
    [{ kind: 'hotDay', date: '2026-12-22', value: 22.5, unit: 'C' }, 'note.value'],
    [
      { kind: 'altitude', start: '2026-12-21', end: '2026-12-25', value: 1e9, unit: 'ft' },
      'note.value',
    ],
    [{ kind: 'raceTime', distanceM: 1e9, timeS: 2700 }, 'note.distanceM'],
  ])('refuses %j', (note, field) => {
    expect(refusal(note)).toBe(field);
  });

  // The least and most °F and ft the sheets offer
  it.each([
    ['hotDay', 60, 'F', 59],
    ['hotDay', 122, 'F', 123],
    ['altitude', 3283, 'ft', 3282],
    ['altitude', 16405, 'ft', 16407],
  ])('takes a %s of %d %s but not %d', (kind, value, unit, outside) => {
    const dates =
      kind === 'hotDay' ? { date: '2026-12-22' } : { start: '2026-12-21', end: '2026-12-25' };
    expect(refusal({ kind, ...dates, value, unit })).toBe('accepted');
    expect(refusal({ kind, ...dates, value: outside, unit })).toBe('note.value');
  });
});
