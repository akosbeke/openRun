import { describe, expect, it } from 'vitest';
import { checkRunRecord } from './activity.js';
import { InvalidRequestError } from './errors.js';
import type { RunRecord } from './types.js';

const record: RunRecord = {
  id: 'run-1',
  source: 'appleWatch',
  start: '2026-12-13T08:00:00.000Z',
  end: '2026-12-13T08:31:00.000Z',
  date: '2026-12-13',
  location: 'outdoor',
  distanceM: 5000,
  movingS: 1800,
  elapsedS: 1860,
  effort: 6,
  steps: [{ durationS: 1800, distanceM: 5000 }],
  planned: {
    sessionName: 'Tempo',
    where: 'outdoors',
    reps: [{ band: { minKph: 10, maxKph: 12 }, kph: 11 }],
  },
  track: [
    { t: 0, d: 0, hr: 120 },
    { t: 5, d: 15, hr: 130 },
    { t: 10, d: 30 },
  ],
};

const field = (fn: () => unknown): string | undefined => {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(InvalidRequestError);
    return (e as InvalidRequestError).field;
  }
  return undefined;
};
const check = (patch: Record<string, unknown>) => () => checkRunRecord({ ...record, ...patch });

describe('checkRunRecord', () => {
  it('accepts a complete record and returns an equal object', () => {
    expect(checkRunRecord(record)).toEqual(record);
  });

  it('rejects an unknown field', () => {
    expect(field(check({ extra: 1 }))).toBe('run.extra');
  });

  it('rejects a track whose time or distance goes backwards', () => {
    const back = (b: object) => [{ t: 0, d: 0 }, { t: 5, d: 10 }, b];
    expect(field(check({ track: back({ t: 3, d: 20 }) }))).toBe('run.track[2].t');
    expect(field(check({ track: back({ t: 8, d: 5 }) }))).toBe('run.track[2].d');
    expect(
      field(
        check({
          track: [
            { t: 5, d: 10 },
            { t: 4, d: 12 },
          ],
        }),
      ),
    ).toBe('run.track[1].t');
    expect(
      field(
        check({
          track: [
            { t: 5, d: 10 },
            { t: 6, d: 9 },
          ],
        }),
      ),
    ).toBe('run.track[1].d');
  });

  it('rejects heart rate outside 25-250 bpm', () => {
    expect(field(check({ track: [{ t: 0, d: 0, hr: 24 }] }))).toBe('run.track[0].hr');
    expect(field(check({ track: [{ t: 0, d: 0, hr: 251 }] }))).toBe('run.track[0].hr');
  });

  it('rejects moving time longer than elapsed time', () => {
    expect(field(check({ movingS: 1861 }))).toBe('run.movingS');
  });

  it('rejects an end before the start', () => {
    expect(field(check({ end: '2026-12-13T07:59:00.000Z' }))).toBe('run.end');
  });

  it('rejects more than 20000 track points', () => {
    const track = Array.from({ length: 20_001 }, (_, i) => ({ t: i, d: i }));
    expect(field(check({ track }))).toBe('run.track');
  });

  it('rejects an empty or over-100-character id', () => {
    expect(field(check({ id: '' }))).toBe('run.id');
    expect(field(check({ id: 'x'.repeat(101) }))).toBe('run.id');
  });
});
