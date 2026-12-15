import { describe, expect, it } from 'vitest';
import { countedRuns } from './overlap.js';
import type { RunSummary } from './types.js';

type R = Pick<RunSummary, 'id' | 'start' | 'end' | 'hasTrack' | 'source' | 'distanceM'>;

const STRAVA = { bundleId: 'com.strava.stravaride', app: 'Strava' };
const APPLE = { bundleId: 'com.apple.health.ABC', app: 'Workout' };

function run(id: string, from: string, to: string, over: Partial<R> = {}): R {
  return {
    id,
    start: `2026-12-01T${from}:00Z`,
    end: `2026-12-01T${to}:00Z`,
    hasTrack: true,
    source: STRAVA,
    distanceM: 5000,
    ...over,
  };
}

describe('countedRuns', () => {
  it('counts the Apple copy when both have a track', () => {
    const a = run('a', '07:00', '07:30');
    const b = run('b', '07:00', '07:30', { source: APPLE, distanceM: 4990 });
    expect(countedRuns([a, b])).toEqual([b]);
  });

  it('counts the copy with a track over a longer one without', () => {
    const a = run('a', '07:00', '07:30', { hasTrack: false, distanceM: 5100 });
    const b = run('b', '07:00', '07:30');
    expect(countedRuns([a, b])).toEqual([b]);
  });

  it('counts the longer run when neither is Apple', () => {
    const a = run('a', '07:00', '07:30', { distanceM: 4990 });
    const b = run('b', '07:00', '07:30', { distanceM: 5000 });
    expect(countedRuns([a, b])).toEqual([b]);
  });

  it('breaks a full tie by the smaller id', () => {
    const a = run('a', '07:00', '07:30');
    const b = run('b', '07:00', '07:30');
    expect(countedRuns([b, a])).toEqual([a]);
  });

  it('brings the other copy back when the counted one is deleted', () => {
    const a = run('a', '07:00', '07:30');
    const b = run('b', '07:00', '07:30', { source: APPLE });
    expect(countedRuns([a, b])).toEqual([b]);
    expect(countedRuns([a])).toEqual([a]);
  });

  it('keeps runs that overlap by half or less', () => {
    const a = run('a', '07:00', '07:40');
    const b = run('b', '07:20', '08:00');
    expect(countedRuns([a, b])).toEqual([a, b]);
  });

  it('joins a chain of overlaps into one group', () => {
    const a = run('a', '07:00', '07:40', { distanceM: 4000 });
    const b = run('b', '07:10', '07:50', { distanceM: 5000 });
    const c = run('c', '07:25', '08:05', { distanceM: 4500 });
    expect(countedRuns([a, b, c])).toEqual([b]);
  });

  it('counts a zero-length run on its own', () => {
    const a = run('a', '07:00', '07:30');
    const z = run('z', '07:10', '07:10');
    expect(countedRuns([a, z])).toEqual([a, z]);
  });

  it('keeps the input order', () => {
    const newer = run('n', '09:00', '09:30');
    const older = run('o', '07:00', '07:30');
    expect(countedRuns([newer, older])).toEqual([newer, older]);
  });
});
