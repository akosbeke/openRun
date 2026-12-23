import { MissingUnitError } from '@plansays/training';
import { describe, expect, it } from 'vitest';
import type { CoachData } from './data.js';
import { unitOf } from './data.js';
import { noPlanData, raceData } from './fixtures.test-helpers.js';

const withoutUnit = (data: CoachData): CoachData => {
  const doc = { ...data.doc };
  delete doc.unit;
  return { ...data, doc };
};

describe('unitOf', () => {
  it('reads km for a document with no plan and no unit', () => {
    const data = noPlanData();
    expect(unitOf(withoutUnit(data))).toBe('km');
  });

  it('throws MissingUnitError for a plan with no unit', () => {
    const data = raceData();
    expect(() => unitOf(withoutUnit(data))).toThrow(MissingUnitError);
  });
});
