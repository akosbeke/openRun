import { describe, expect, it } from 'vitest';
import { vdotFromResult } from '@openrun/engine';
import type { FitnessEntry } from '@openrun/engine';
import { basisLine, causeTitle, tenKChange, trendPath, trendPoints } from './fitnessTrend';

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
    expect(tenKChange([entry('2026-09-22', 3300), entry('2026-12-01', 3121)])).toBe(
      '10K 2:59 faster since 22 Sep',
    );
  });

  it('says how much slower the 10K got', () => {
    expect(tenKChange([entry('2026-09-22', 3121), entry('2026-12-01', 3300)])).toBe(
      '10K 2:59 slower since 22 Sep',
    );
  });

  it('says nothing for one entry or an unchanged time', () => {
    expect(tenKChange([entry('2026-09-22', 3300)])).toBeUndefined();
    expect(tenKChange([entry('2026-09-22', 3300), entry('2026-12-01', 3300)])).toBeUndefined();
  });
});

describe('causeTitle', () => {
  it('names each cause', () => {
    expect(
      causeTitle(entry('2026-09-22', 3300, { cause: { kind: 'plan', planKind: 'recovery' } })),
    ).toBe('Recovery started');
    expect(
      causeTitle(entry('2026-09-22', 3300, { cause: { kind: 'plan', planKind: 'base' } })),
    ).toBe('Plan started');
    expect(
      causeTitle(
        entry('2026-09-22', 3300, {
          cause: { kind: 'change', label: 'Pace raised', changeId: 'c1' },
        }),
      ),
    ).toBe('Pace raised');
    expect(causeTitle(entry('2026-09-22', 3300, { cause: { kind: 'raceResult' } }))).toBe(
      'Race result',
    );
  });
});

describe('basisLine', () => {
  const basis = { distanceM: 10000, timeS: 3171, date: '2026-11-14' };

  it('says the level was estimated when there is no basis', () => {
    expect(basisLine(entry('2026-09-22', 3300))).toBe('Estimated from your level');
  });

  it('names the source of the basis', () => {
    expect(basisLine(entry('2026-11-14', 3171, { basis: { ...basis, source: 'timeTrial' } }))).toBe(
      'Time trial: 10K in 52:51',
    );
    expect(basisLine(entry('2026-11-14', 3171, { basis: { ...basis, source: 'tuneUp' } }))).toBe(
      'Race: 10K in 52:51',
    );
    expect(basisLine(entry('2026-11-14', 3171, { basis: { ...basis, source: 'training' } }))).toBe(
      'From your training: 10K in 52:51',
    );
    expect(
      basisLine(entry('2026-09-22', 3300, { basis: { ...basis, timeS: 3300, distanceM: 10000 } })),
    ).toBe('10K in 55:00, entered by you');
  });
});
