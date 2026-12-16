import { describe, expect, it } from 'vitest';
import { plannedKph } from './log.js';
import { metresPer, MILE_M, stepSpeed } from './units.js';

describe('metresPer', () => {
  it('gives the length of a kilometre and of a mile', () => {
    expect(metresPer('km')).toBe(1000);
    expect(metresPer('mi')).toBe(1609.344);
    expect(MILE_M).toBe(1609.344);
  });
});

describe('stepSpeed', () => {
  const mph = (kph: number) => kph / 1.609344;

  it('steps a planned speed by 0.1 mph', () => {
    const pace = { fast: 290, slow: 300 };
    const planned = plannedKph(pace, 'mi');
    const plannedMph = mph(planned);
    expect(plannedMph).toBeCloseTo(7.6, 9);
    expect(mph(stepSpeed(planned, 1, 'mi'))).toBeCloseTo(plannedMph + 0.1, 9);
    expect(mph(stepSpeed(planned, -1, 'mi'))).toBeCloseTo(plannedMph - 0.1, 9);
  });

  it('stops at the last 0.1 mph inside the allowed range', () => {
    expect(mph(stepSpeed(3, -1, 'mi'))).toBeCloseTo(1.9, 9);
    expect(mph(stepSpeed(25, 1, 'mi'))).toBeCloseTo(15.5, 9);
  });

  it('steps by 0.1 km/h from 3 to 25', () => {
    expect(stepSpeed(12.3, 1, 'km')).toBe(12.4);
    expect(stepSpeed(12.34, 0, 'km')).toBe(12.3);
    expect(stepSpeed(3, -1, 'km')).toBe(3);
    expect(stepSpeed(25, 1, 'km')).toBe(25);
  });

  it('does not drift over many presses', () => {
    const up = Array.from({ length: 50 }).reduce<number>(
      (v) => stepSpeed(v, 1, 'mi'),
      stepSpeed(8, 0, 'mi'),
    );
    const down = Array.from({ length: 50 }).reduce<number>((v) => stepSpeed(v, -1, 'mi'), up);
    expect(down).toBe(stepSpeed(8, 0, 'mi'));
  });
});
