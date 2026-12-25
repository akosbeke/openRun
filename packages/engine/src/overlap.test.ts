import { describe, expect, it } from 'vitest';
import { countedRuns, withCopies } from './overlap.js';
import type { RunSummary } from './types.js';

type R = Pick<RunSummary, 'id' | 'start' | 'end' | 'hasTrack' | 'source' | 'distanceM'>;

const STRAVA = { bundleId: 'com.strava.stravaride', app: 'Strava' };
const APPLE = { bundleId: 'com.apple.health.ABC' };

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

describe('withCopies', () => {
  const a = run('a', '07:00', '07:40');
  const b = run('b', '07:10', '07:50');
  const c = run('c', '07:25', '08:05');
  const other = run('o', '09:00', '09:30');

  it('adds the other copy of a run, whichever of them is counted', () => {
    const apple = run('b', '07:00', '07:40', { source: APPLE });
    expect(withCopies([a, apple, other], new Set(['a']))).toEqual(new Set(['a', 'b']));
    expect(withCopies([a, apple, other], new Set(['b']))).toEqual(new Set(['a', 'b']));
  });

  it('adds every run of a chain of overlaps', () => {
    expect(withCopies([a, b, c, other], new Set(['a']))).toEqual(new Set(['a', 'b', 'c']));
  });

  it('adds nothing to runs without a copy', () => {
    expect(withCopies([a, other], new Set(['o']))).toEqual(new Set(['o']));
    expect(withCopies([a, b], new Set())).toEqual(new Set());
  });

  it('keeps the id of a run that is not in the list', () => {
    expect(withCopies([a, b], new Set(['gone']))).toEqual(new Set(['gone']));
  });

  // Two runs are copies when they share more than half of the shorter one's time, and so are copies
  // of copies: compares every pair, over and over until nothing changes
  const copiesByPairs = (runs: readonly R[], id: string): Set<string> => {
    const span = (r: R) => ({ from: Date.parse(r.start), to: Date.parse(r.end) });
    const copies = (x: R, y: R): boolean => {
      const [a, b] = [span(x), span(y)];
      const shared = Math.min(a.to, b.to) - Math.max(a.from, b.from);
      return shared > Math.min(a.to - a.from, b.to - b.from) / 2;
    };
    const found = new Set([id]);
    for (let size = 0; size < found.size;) {
      size = found.size;
      for (const r of runs) {
        if (runs.some((x) => found.has(x.id) && copies(x, r))) found.add(r.id);
      }
    }
    return found;
  };

  it('finds the same copies as comparing every pair', () => {
    // The same numbers on every run of the test
    let seed = 7;
    const random = (below: number): number => {
      seed = (seed * 48271) % 2147483647;
      return seed % below;
    };
    const clock = (minutes: number): string =>
      `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
    for (let round = 0; round < 400; round++) {
      const longest = [4, 15, 60, 240][round % 4] as number;
      const runs = Array.from({ length: 12 }, (_, i) => {
        const from = random(200);
        return run(`r${i}`, clock(from), clock(from + random(longest)));
      });
      for (const { id } of runs) {
        expect(withCopies(runs, new Set([id]))).toEqual(copiesByPairs(runs, id));
      }
    }
  });

  // Comparing every pair takes most of a minute
  it('handles very many runs at the same moment', () => {
    const runs = Array.from({ length: 40_000 }, (_, i) => run(`r${i}`, '07:00', '07:40'));
    expect(withCopies(runs, new Set(['r0'])).size).toBe(40_000);
  });
});
