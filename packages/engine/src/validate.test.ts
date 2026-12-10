import { InvalidRequestError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { validateRequest } from './validate.js';

// Loose on purpose: tests mutate valid requests into invalid ones.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

function bench(): Json {
  return structuredClone(benchmarkRequest()) as Json;
}

function fieldOf(input: unknown): string {
  try {
    validateRequest(input);
  } catch (e) {
    expect(e).toBeInstanceOf(InvalidRequestError);
    return (e as InvalidRequestError).field;
  }
  throw new Error('expected validateRequest to throw');
}

function mutated(fn: (r: Json) => void): unknown {
  const r = bench();
  fn(r);
  return r;
}

describe('validateRequest', () => {
  it('accepts the benchmark request unchanged', () => {
    const req = benchmarkRequest();
    expect(validateRequest(req)).toEqual(req);
  });

  it('rejects non-objects with an empty field', () => {
    expect(fieldOf(null)).toBe('');
    expect(fieldOf('race')).toBe('');
    expect(fieldOf([])).toBe('');
  });

  it('rejects an unknown kind', () => {
    expect(fieldOf(mutated((r) => (r.kind = 'ultra')))).toBe('kind');
  });

  it('ignores unknown extra properties', () => {
    expect(() => validateRequest(mutated((r) => (r.extra = 1)))).not.toThrow();
  });

  it.each([
    [
      'result after start',
      (r: Json) => (r.fitness.results[0].date = '2026-12-01'),
      'fitness.results[0].date',
    ],
    ['zero timeS', (r: Json) => (r.fitness.results[0].timeS = 0), 'fitness.results[0].timeS'],
    [
      'NaN distance',
      (r: Json) => (r.fitness.results[0].distanceM = NaN),
      'fitness.results[0].distanceM',
    ],
    [
      'string timeS',
      (r: Json) => (r.fitness.results[0].timeS = '3120'),
      'fitness.results[0].timeS',
    ],
    [
      'bad result date',
      (r: Json) => (r.fitness.results[0].date = 'nope'),
      'fitness.results[0].date',
    ],
    [
      'three results',
      (r: Json) => (r.fitness.results = Array(3).fill(r.fitness.results[0])),
      'fitness.results',
    ],
    ['results not array', (r: Json) => (r.fitness.results = {}), 'fitness.results'],
    [
      'negative weekly volume',
      (r: Json) => (r.fitness.weeklyVolumeKm = -1),
      'fitness.weeklyVolumeKm',
    ],
    ['negative longest run', (r: Json) => (r.fitness.longestRunKm = -1), 'fitness.longestRunKm'],
    ['fractional runsPerWeek', (r: Json) => (r.runner.runsPerWeek = 3.5), 'runner.runsPerWeek'],
    ['zero runsPerWeek', (r: Json) => (r.runner.runsPerWeek = 0), 'runner.runsPerWeek'],
    ['runsPerWeek above days', (r: Json) => (r.runner.runsPerWeek = 5), 'runner.runsPerWeek'],
    [
      'duplicate days',
      (r: Json) => (r.runner.availableDays = ['mon', 'mon', 'thu', 'sat']),
      'runner.availableDays',
    ],
    [
      'unknown weekday',
      (r: Json) => (r.runner.availableDays[0] = 'monday'),
      'runner.availableDays[0]',
    ],
    [
      'availableDays not array',
      (r: Json) => (r.runner.availableDays = 'mon'),
      'runner.availableDays',
    ],
    ['long run day unavailable', (r: Json) => (r.runner.longRunDay = 'sun'), 'runner.longRunDay'],
    ['level 6', (r: Json) => (r.runner.level = 6), 'runner.level'],
    ['level string', (r: Json) => (r.runner.level = '4'), 'runner.level'],
    [
      'injuryHistory not boolean',
      (r: Json) => (r.runner.injuryHistory = 'no'),
      'runner.injuryHistory',
    ],
    ['injuryNotes not string', (r: Json) => (r.runner.injuryNotes = 5), 'runner.injuryNotes'],
    ['age 9', (r: Json) => (r.runner.age = 9), 'runner.age'],
    ['age fractional', (r: Json) => (r.runner.age = 35.5), 'runner.age'],
    ['maxHr 99', (r: Json) => (r.runner.maxHr = 99), 'runner.maxHr'],
    ['lthr 221', (r: Json) => (r.runner.lthr = 221), 'runner.lthr'],
    [
      'negative continuous minutes',
      (r: Json) => (r.runner.canRunContinuouslyMinutes = -1),
      'runner.canRunContinuouslyMinutes',
    ],
    [
      'hrZones wrong length',
      (r: Json) => (r.runner.hrZones = [{ min: 100, max: 120 }]),
      'runner.hrZones',
    ],
    [
      'hrZones min >= max',
      (r: Json) =>
        (r.runner.hrZones = [
          { min: 100, max: 120 },
          { min: 120, max: 140 },
          { min: 150, max: 140 },
          { min: 150, max: 160 },
          { min: 160, max: 180 },
        ]),
      'runner.hrZones[2]',
    ],
    [
      'hrZones not ascending',
      (r: Json) =>
        (r.runner.hrZones = [
          { min: 100, max: 120 },
          { min: 90, max: 110 },
          { min: 120, max: 140 },
          { min: 140, max: 160 },
          { min: 160, max: 180 },
        ]),
      'runner.hrZones[1]',
    ],
    ['bad startDate', (r: Json) => (r.startDate = '2026-13-01'), 'startDate'],
    ['startDate not string', (r: Json) => (r.startDate = 20261123), 'startDate'],
    ['missing runner', (r: Json) => delete r.runner, 'runner'],
    ['style volume', (r: Json) => (r.style.volume = 'wild'), 'style.volume'],
    ['style difficulty', (r: Json) => (r.style.difficulty = 'x'), 'style.difficulty'],
    ['strength enabled not boolean', (r: Json) => (r.strength.enabled = 1), 'strength.enabled'],
    [
      'strength sessions 5',
      (r: Json) => (r.strength.sessionsPerWeek = 5),
      'strength.sessionsPerWeek',
    ],
    [
      'strength sessions above days',
      (r: Json) => (r.strength.sessionsPerWeek = 3),
      'strength.sessionsPerWeek',
    ],
    ['strength legDay', (r: Json) => (r.strength.legDay = 'always'), 'strength.legDay'],
    [
      'strength duplicate days',
      (r: Json) => (r.strength.availableDays = ['wed', 'wed']),
      'strength.availableDays',
    ],
    ['race on start date', (r: Json) => (r.race.date = '2026-11-23'), 'race.date'],
    ['bad race date', (r: Json) => (r.race.date = '2027-02-30'), 'race.date'],
    ['unknown distance', (r: Json) => (r.race.distance = '15k'), 'race.distance'],
    ['customM zero', (r: Json) => (r.race.distance = { customM: 0 }), 'race.distance.customM'],
    [
      'customM too long',
      (r: Json) => (r.race.distance = { customM: 100001 }),
      'race.distance.customM',
    ],
    ['bad elevation', (r: Json) => (r.race.elevation = 'steep'), 'race.elevation'],
    ['race name not string', (r: Json) => (r.race.name = 3), 'race.name'],
  ])('rejects %s', (_label, mutate, field) => {
    expect(fieldOf(mutated(mutate))).toBe(field);
  });

  it('accepts a custom distance and a named race', () => {
    expect(() =>
      validateRequest(
        mutated((r) => {
          r.race.distance = { customM: 15000 };
          r.race.name = 'Local 15K';
        }),
      ),
    ).not.toThrow();
  });

  it('accepts explicit valid hrZones', () => {
    const zones = [
      { min: 100, max: 120 },
      { min: 120, max: 140 },
      { min: 140, max: 150 },
      { min: 150, max: 165 },
      { min: 165, max: 185 },
    ];
    expect(() => validateRequest(mutated((r) => (r.runner.hrZones = zones)))).not.toThrow();
  });

  it('accepts disabled strength with no days', () => {
    expect(() =>
      validateRequest(
        mutated((r) => {
          r.strength = {
            enabled: false,
            sessionsPerWeek: 0,
            availableDays: [],
            legDay: 'separate',
          };
        }),
      ),
    ).not.toThrow();
  });

  describe('other kinds', () => {
    it('accepts runWalk without extra fields', () => {
      expect(() => validateRequest(mutated((r) => (r.kind = 'runWalk')))).not.toThrow();
    });

    it('validates base requests', () => {
      const base = (b: unknown) =>
        mutated((r) => {
          r.kind = 'base';
          r.base = b;
        });
      expect(() => validateRequest(base({ ceilingKm: 30 }))).not.toThrow();
      expect(() => validateRequest(base({ ceilingKm: 30, weeks: 8 }))).not.toThrow();
      expect(fieldOf(base(undefined))).toBe('base');
      expect(fieldOf(base({ ceilingKm: 0 }))).toBe('base.ceilingKm');
      expect(fieldOf(base({ ceilingKm: 30, weeks: 3 }))).toBe('base.weeks');
      expect(fieldOf(base({ ceilingKm: 30, weeks: 4.5 }))).toBe('base.weeks');
    });

    it('validates recovery requests', () => {
      const rec = (b: unknown) =>
        mutated((r) => {
          r.kind = 'recovery';
          r.recoveringFrom = b;
        });
      expect(() => validateRequest(rec({ distance: 'half', date: '2026-11-23' }))).not.toThrow();
      expect(fieldOf(rec({ distance: 'half', date: '2026-11-24' }))).toBe('recoveringFrom.date');
      expect(fieldOf(rec({ distance: 'x', date: '2026-11-01' }))).toBe('recoveringFrom.distance');
      expect(fieldOf(rec(null))).toBe('recoveringFrom');
    });
  });
});
