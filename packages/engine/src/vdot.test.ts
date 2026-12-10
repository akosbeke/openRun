import { InvalidRequestError } from './errors.js';
import {
  distanceMetres,
  paceAtFraction,
  paceZones,
  predictRaceTimeS,
  vdotFromResult,
} from './vdot.js';

describe('vdotFromResult', () => {
  it('gives about 38.2 for a 52:00 10K', () => {
    expect(Math.abs(vdotFromResult(10000, 3120) - 38.2)).toBeLessThan(0.1);
  });

  it('rejects non-positive distance or time', () => {
    expect(() => vdotFromResult(0, 3120)).toThrow(InvalidRequestError);
    expect(() => vdotFromResult(10000, -1)).toThrow(InvalidRequestError);
  });
});

describe('predictRaceTimeS', () => {
  it('round-trips a result within one second', () => {
    const vdot = vdotFromResult(10000, 3120);
    expect(Math.abs(predictRaceTimeS(vdot, 10000) - 3120)).toBeLessThan(1);
  });

  it('rejects a non-finite vdot and an unreachable one', () => {
    expect(() => predictRaceTimeS(Number.NaN, 10000)).toThrow(InvalidRequestError);
    expect(() => predictRaceTimeS(1e6, 10000)).toThrow(InvalidRequestError);
  });
});

describe('paceAtFraction', () => {
  it('rejects a non-finite vdot', () => {
    expect(() => paceAtFraction(Number.POSITIVE_INFINITY, 0.88)).toThrow(InvalidRequestError);
  });
});

describe('paceZones', () => {
  const zones = paceZones(38.2);
  const expected = {
    easyCeiling: 364,
    marathon: 342,
    threshold: 317,
    interval: 292,
    repetition: 275,
  };

  it.each(Object.entries(expected))('puts %s within 5 s of %d s/km', (name, value) => {
    expect(Math.abs(zones[name as keyof typeof zones] - value)).toBeLessThanOrEqual(5);
  });

  it('orders zones from repetition (fastest) to easy ceiling (slowest)', () => {
    expect(zones.repetition).toBeLessThan(zones.interval);
    expect(zones.interval).toBeLessThan(zones.threshold);
    expect(zones.threshold).toBeLessThan(zones.marathon);
    expect(zones.marathon).toBeLessThan(zones.easyCeiling);
  });
});

describe('distanceMetres', () => {
  it('maps standard distances', () => {
    expect(distanceMetres('5k')).toBe(5000);
    expect(distanceMetres('10k')).toBe(10000);
    expect(distanceMetres('half')).toBe(21097.5);
    expect(distanceMetres('marathon')).toBe(42195);
  });

  it('passes custom distances through', () => {
    expect(distanceMetres({ customM: 15000 })).toBe(15000);
  });
});
