import { textFor } from '@openrun/text';
import { describe, expect, it } from 'vitest';
import { vdotFromResult } from '@openrun/engine';
import type { FitnessEntry } from '@openrun/engine';
import { tenKChange, trendPath, trendPoints, trendTicks } from './fitnessTrend';

const text = textFor('en');

const entry = (date: string, tenKS: number, extra: Partial<FitnessEntry> = {}): FitnessEntry => ({
  date,
  vdot: vdotFromResult(10000, tenKS),
  cause: { kind: 'plan', planKind: 'race' },
  ...extra,
});

const log = [entry('2026-09-22', 3300), entry('2026-11-14', 3171), entry('2026-12-01', 3121)];

describe('trendPoints', () => {
  it('puts a faster 10K higher', () => {
    const points = trendPoints(log, '2026-12-15', 300, 140);
    expect(points).toHaveLength(3);
    expect(points[0]?.x).toBe(0);
    expect(points[1]?.x).toBeCloseTo((300 * 53) / 84, 5);
    const [a = 0, b = 0, c = 0] = points.map((p) => p.y);
    expect(a).toBeGreaterThan(b);
    expect(b).toBeGreaterThan(c);
  });

  it('keeps an entry dated after today at the right edge', () => {
    const points = trendPoints(
      [entry('2026-12-01', 3171), entry('2026-12-21', 3121)],
      '2026-12-15',
      300,
      140,
    );
    expect(points.map((p) => p.x)).toEqual([0, 300]);
  });

  it('returns no points for an empty log', () => {
    expect(trendPoints([], '2026-12-15', 300, 140)).toEqual([]);
  });

  it('keeps two same-day entries at one x', () => {
    const points = trendPoints(
      [entry('2026-09-22', 3300), entry('2026-11-14', 3171), entry('2026-11-14', 3121)],
      '2026-12-15',
      300,
      140,
    );
    const [, b, c] = points;
    expect(b?.x).toBe(c?.x);
    expect(c?.y).toBeLessThan(b?.y ?? 0);
  });
});

describe('trendTicks', () => {
  const height = 140;

  it('draws whole-minute lines inside the plotted range on the points scale', () => {
    const entries = [entry('2026-09-22', 3300), entry('2026-12-01', 3121)];
    const ticks = trendTicks(entries, height);
    expect(ticks.map((t) => t.timeS)).toEqual([3120, 3180, 3240, 3300]);
    const [a, b] = trendPoints(entries, '2026-12-15', 300, height);
    const slope = ((b?.y ?? 0) - (a?.y ?? 0)) / (3121 - 3300);
    for (const t of ticks) expect(t.y).toBeCloseTo((a?.y ?? 0) + slope * (t.timeS - 3300), 1);
  });

  it('steps by 5 minutes over a wide spread', () => {
    const ticks = trendTicks([entry('2026-09-22', 3300), entry('2026-12-01', 4200)], height);
    expect(ticks.map((t) => t.timeS)).toEqual([3300, 3600, 3900, 4200]);
  });

  it('steps by 2 minutes over a medium spread', () => {
    const ticks = trendTicks([entry('2026-09-22', 3300), entry('2026-12-01', 3000)], height);
    expect(ticks.map((t) => t.timeS)).toEqual([3000, 3120, 3240]);
  });

  it('steps by 10 minutes over a 30-minute spread', () => {
    const ticks = trendTicks([entry('2026-09-22', 4800), entry('2026-12-01', 3000)], height);
    expect(ticks.length).toBeLessThanOrEqual(4);
    expect(ticks.map((t) => t.timeS)).toEqual([3000, 3600, 4200, 4800]);
  });

  it('draws whole-minute lines around a single entry', () => {
    const ticks = trendTicks([entry('2026-12-01', 3300)], height);
    expect(ticks.length).toBeLessThanOrEqual(4);
    expect(ticks.map((t) => t.timeS)).toContain(3300);
    for (const t of ticks) {
      expect(t.timeS % 60).toBe(0);
      expect(t.timeS).toBeGreaterThanOrEqual(3240);
      expect(t.timeS).toBeLessThanOrEqual(3360);
    }
  });

  it('draws nothing for an empty log', () => {
    expect(trendTicks([], height)).toEqual([]);
  });
});

describe('trendPath', () => {
  it('steps horizontally then vertically and runs to the right edge', () => {
    expect(
      trendPath(
        [
          { x: 0, y: 100 },
          { x: 150, y: 40 },
        ],
        300,
      ),
    ).toBe('M0 100H150V40H300');
  });
});

describe('tenKChange', () => {
  it('says how much faster the 10K got since the first entry', () => {
    expect(tenKChange([entry('2026-09-22', 3300), entry('2026-12-01', 3121)], text)).toBe(
      '10K 2:59 faster since 22 Sep',
    );
  });

  it('says how much slower the 10K got', () => {
    expect(tenKChange([entry('2026-09-22', 3121), entry('2026-12-01', 3300)], text)).toBe(
      '10K 2:59 slower since 22 Sep',
    );
  });

  it('says nothing for one entry or an unchanged time', () => {
    expect(tenKChange([entry('2026-09-22', 3300)], text)).toBeUndefined();
    expect(
      tenKChange([entry('2026-09-22', 3300), entry('2026-12-01', 3300)], text),
    ).toBeUndefined();
  });
});

describe('the cause of a change', () => {
  const title = (cause: FitnessEntry['cause'], today = '2026-12-15') =>
    text.progress.fitness.cause(cause, { unit: 'km', today });

  it('names each cause', () => {
    expect(title({ kind: 'plan', planKind: 'recovery' })).toBe('Recovery started');
    expect(title({ kind: 'plan', planKind: 'base' })).toBe('Plan started');
    expect(title({ kind: 'change', note: { kind: 'pacesFromTraining' }, changeId: 'c1' })).toBe(
      'Update paces from training',
    );
    expect(title({ kind: 'raceResult' })).toBe('Race result');
  });
});

describe('the result behind an entry', () => {
  const basis = { distanceM: 10000, timeS: 3171, date: '2026-11-14' };

  it('says the level was estimated when there is no basis', () => {
    expect(text.progress.fitness.basis(entry('2026-09-22', 3300).basis, 'km')).toBe(
      'Estimated from your level',
    );
  });

  it('names the source of the basis', () => {
    expect(
      text.progress.fitness.basis(
        entry('2026-11-14', 3171, { basis: { ...basis, source: 'timeTrial' } }).basis,
        'km',
      ),
    ).toBe('Time trial: 10K in 52:51');
    expect(
      text.progress.fitness.basis(
        entry('2026-11-14', 3171, { basis: { ...basis, source: 'tuneUp' } }).basis,
        'km',
      ),
    ).toBe('Race: 10K in 52:51');
    expect(
      text.progress.fitness.basis(
        entry('2026-11-14', 3171, { basis: { ...basis, source: 'training' } }).basis,
        'km',
      ),
    ).toBe('From your training: 10K in 52:51');
    expect(
      text.progress.fitness.basis(
        entry('2026-09-22', 3300, { basis: { ...basis, timeS: 3300, distanceM: 10000 } }).basis,
        'km',
      ),
    ).toBe('10K in 55:00, entered by you');
  });

  it('gives an unnamed distance in the unit', () => {
    const custom = entry('2026-11-14', 3171, { basis: { ...basis, distanceM: 8046.72 } });
    expect(text.progress.fitness.basis(custom.basis, 'mi')).toBe('5 mi in 52:51, entered by you');
  });
});
