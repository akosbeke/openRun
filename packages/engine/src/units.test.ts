import { describe, expect, it } from 'vitest';
import { metresPer, MILE_M } from './units.js';

describe('metresPer', () => {
  it('gives the length of a kilometre and of a mile', () => {
    expect(metresPer('km')).toBe(1000);
    expect(metresPer('mi')).toBe(1609.344);
    expect(MILE_M).toBe(1609.344);
  });
});
