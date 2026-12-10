import { InvalidRequestError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { MAX_CUSTOM_DISTANCE_M, MIN_RACE_RUNS_PER_WEEK } from './tables.js';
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

  it('returns a whitelisted copy without unknown properties', () => {
    const input = mutated((r) => {
      r.extra = 1;
      r.runner.extra = 2;
    });
    const out = validateRequest(input) as unknown as Json;
    expect(out).not.toBe(input);
    expect(out.extra).toBeUndefined();
    expect(out.runner.extra).toBeUndefined();
    expect(out).toEqual(benchmarkRequest());
  });

  it('does not leak a JSON __proto__ payload', () => {
    const input = JSON.parse(
      JSON.stringify(benchmarkRequest()).replace(
        '{"kind"',
        '{"__proto__":{"polluted":true},"kind"',
      ),
    ) as unknown;
    const out = validateRequest(input) as unknown as Json;
    expect(Object.hasOwn(out, '__proto__')).toBe(false);
    expect(out.polluted).toBeUndefined();
    expect(({} as Json).polluted).toBeUndefined();
  });

  it('accepts a result dated during the plan, up to race day', () => {
    for (const date of ['2026-12-17', '2027-01-24']) {
      const input = mutated((r) => (r.fitness.results[0].date = date));
      expect(validateRequest(input).fitness.results[0]?.date).toBe(date);
    }
  });

  it('accepts a late result on a plan without a race', () => {
    const input = mutated((r) => {
      r.kind = 'runWalk';
      delete r.race;
      r.fitness.results[0].date = '2030-01-01';
    });
    expect(validateRequest(input).fitness.results[0]?.date).toBe('2030-01-01');
  });

  it('does not echo the date when rejecting a result after race day', () => {
    const input = mutated((r) => (r.fitness.results[0].date = '2027-02-01'));
    expect(() => validateRequest(input)).toThrow(/must not be after race\.date/);
    expect(() => validateRequest(input)).not.toThrow(/2027-02-01/);
  });

  it('accepts a world-record marathon and a slow 5K', () => {
    for (const result of [
      { distanceM: 42195, timeS: 7235, date: '2026-11-15' },
      { distanceM: 5000, timeS: 2700, date: '2026-11-15' },
    ]) {
      const input = mutated((r) => (r.fitness.results = [result]));
      expect(validateRequest(input).fitness.results).toEqual([result]);
    }
  });

  it('keeps a pinned conversion pace', () => {
    const input = mutated((r) => (r.fitness.conversionPace = 412.5));
    expect(validateRequest(input).fitness.conversionPace).toBe(412.5);
  });

  it('rejects sparse arrays', () => {
    // eslint-disable-next-line no-sparse-arrays
    expect(fieldOf(mutated((r) => (r.runner.availableDays = ['mon', , 'thu', 'sat'])))).toBe(
      'runner.availableDays[1]',
    );
  });

  it.each([
    [
      'result after race day',
      (r: Json) => (r.fitness.results[0].date = '2027-01-25'),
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
    ['zero conversion pace', (r: Json) => (r.fitness.conversionPace = 0), 'fitness.conversionPace'],
    [
      'conversion pace faster than any runner',
      (r: Json) => (r.fitness.conversionPace = 150),
      'fitness.conversionPace',
    ],
    [
      'conversion pace slower than a walk',
      (r: Json) => (r.fitness.conversionPace = 1000),
      'fitness.conversionPace',
    ],
    [
      'a 5K in one minute',
      (r: Json) => (r.fitness.results[0] = { distanceM: 5000, timeS: 60, date: '2026-11-15' }),
      'fitness.results[0]',
    ],
    [
      'a 5K in two hours',
      (r: Json) => (r.fitness.results[0] = { distanceM: 5000, timeS: 7200, date: '2026-11-15' }),
      'fitness.results[0]',
    ],
    [
      'string conversion pace',
      (r: Json) => (r.fitness.conversionPace = '400'),
      'fitness.conversionPace',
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
    [
      'weeks 1e9',
      (r: Json) => ((r.kind = 'base'), (r.base = { ceilingKm: 30, weeks: 1e9 })),
      'base.weeks',
    ],
    [
      'weeks 53',
      (r: Json) => ((r.kind = 'base'), (r.base = { ceilingKm: 30, weeks: 53 })),
      'base.weeks',
    ],
    [
      'ceiling 251',
      (r: Json) => ((r.kind = 'base'), (r.base = { ceilingKm: 251 })),
      'base.ceilingKm',
    ],
    ['weekly volume 301', (r: Json) => (r.fitness.weeklyVolumeKm = 301), 'fitness.weeklyVolumeKm'],
    ['longest run 101', (r: Json) => (r.fitness.longestRunKm = 101), 'fitness.longestRunKm'],
    [
      'continuous minutes 601',
      (r: Json) => (r.runner.canRunContinuouslyMinutes = 601),
      'runner.canRunContinuouslyMinutes',
    ],
    [
      'result distance 100001',
      (r: Json) => (r.fitness.results[0].distanceM = 100001),
      'fitness.results[0].distanceM',
    ],
    [
      'result time 172801',
      (r: Json) => (r.fitness.results[0].timeS = 172801),
      'fitness.results[0].timeS',
    ],
    [
      'injuryNotes too long',
      (r: Json) => (r.runner.injuryNotes = 'x'.repeat(501)),
      'runner.injuryNotes',
    ],
    ['race name too long', (r: Json) => (r.race.name = 'x'.repeat(501)), 'race.name'],
    [
      'eight weekdays',
      (r: Json) => (r.runner.availableDays = Array(8).fill('mon')),
      'runner.availableDays',
    ],
    [
      'hrZones 6 long',
      (r: Json) => (r.runner.hrZones = Array(6).fill({ min: 1, max: 2 })),
      'runner.hrZones',
    ],
    [
      'hrZones max too high',
      (r: Json) => (r.runner.hrZones = [{ min: 100, max: 1e9 }, 1, 2, 3, 4]),
      'runner.hrZones[0].max',
    ],
    [
      'hrZones negative min',
      (r: Json) => (r.runner.hrZones = [{ min: -5, max: 100 }, 1, 2, 3, 4]),
      'runner.hrZones[0].min',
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
    [
      'a race plan on one run a week',
      (r: Json) => (r.runner.runsPerWeek = 1),
      'runner.runsPerWeek',
    ],
    ['race on start date', (r: Json) => (r.race.date = '2026-11-23'), 'race.date'],
    ['bad race date', (r: Json) => (r.race.date = '2027-02-30'), 'race.date'],
    ['unknown distance', (r: Json) => (r.race.distance = '15k'), 'race.distance'],
    ['customM zero', (r: Json) => (r.race.distance = { customM: 0 }), 'race.distance.customM'],
    [
      'customM too long',
      (r: Json) => (r.race.distance = { customM: MAX_CUSTOM_DISTANCE_M + 1 }),
      'race.distance.customM',
    ],
    [
      'customM an ultra',
      (r: Json) => (r.race.distance = { customM: 60000 }),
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

  it('accepts a race plan on the fewest runs a race needs', () => {
    const req = mutated((r) => (r.runner.runsPerWeek = MIN_RACE_RUNS_PER_WEEK));
    expect(validateRequest(req).runner.runsPerWeek).toBe(MIN_RACE_RUNS_PER_WEEK);
  });

  describe('other kinds', () => {
    it.each(['runWalk', 'base', 'recovery'])('accepts one run a week on a %s plan', (kind) => {
      const req = mutated((r) => {
        r.kind = kind;
        r.runner.runsPerWeek = 1;
        r.base = { ceilingKm: 30 };
        r.recoveringFrom = { distance: 'half', date: '2026-11-23' };
      });
      expect(validateRequest(req).runner.runsPerWeek).toBe(1);
    });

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
