import { InvalidRequestError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { MAX_CUSTOM_DISTANCE_M, MIN_RACE_RUNS_PER_WEEK } from './tables.js';
import type { PlanKind, PlanRequest } from './types.js';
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

function errorOf(fn: () => unknown): unknown {
  try {
    fn();
  } catch (e) {
    return e;
  }
  throw new Error('expected a throw');
}

const zonesWith = (extra: Json): Json[] =>
  [100, 120, 140, 160, 180].map((min, i) => ({ min, max: min + 20, ...(i === 0 && extra) }));

// Turns the race request into a plan of another kind
function asKind(r: Json, kind: string, fields: Json = {}): void {
  delete r.race;
  Object.assign(r, { kind, ...fields });
}

// Every optional field is there too, so a field added to a request fails the typecheck here first
type Full<T> = { readonly [K in keyof T]-?: Full<T[K]> };
type FullRequests = { [K in PlanKind]: Full<Extract<PlanRequest, { kind: K }>> };

function fullRequests(): FullRequests {
  const common = {
    startDate: '2026-11-16',
    runner: {
      level: 3,
      runsPerWeek: 4,
      availableDays: ['mon', 'tue', 'thu', 'sat'],
      longRunDay: 'sat',
      injuryHistory: true,
      injuryNotes: 'Left calf, spring',
      age: 38,
      maxHr: 190,
      lthr: 170,
      hrZones: [
        { min: 95, max: 114 },
        { min: 114, max: 133 },
        { min: 133, max: 152 },
        { min: 152, max: 171 },
        { min: 171, max: 190 },
      ],
      canRunContinuouslyMinutes: 45,
    },
    fitness: {
      results: [{ distanceM: 5000, timeS: 1500, date: '2026-10-04', source: 'training' }],
      weeklyVolumeKm: 30,
      longestRunKm: 12,
      conversionPace: 360,
    },
    style: { volume: 'steady', difficulty: 'balanced' },
    strength: {
      enabled: true,
      sessionsPerWeek: 2,
      availableDays: ['mon', 'thu'],
      legDay: 'withHardRuns',
      focus: 'running',
      minutes: 45,
      equipment: 'gym',
    },
    unit: 'mi',
  } as const;
  return {
    race: {
      ...common,
      kind: 'race',
      race: {
        date: '2027-02-14',
        distance: { customM: 12000 },
        elevation: 'rolling',
        name: 'Lake run',
        goalTimeS: 3900,
      },
    },
    runWalk: { ...common, kind: 'runWalk' },
    base: { ...common, kind: 'base', base: { ceilingKm: 40, weeks: 8 } },
    recovery: {
      ...common,
      kind: 'recovery',
      recoveringFrom: { distance: 'half', date: '2026-11-15' },
    },
  };
}

const toBase = (r: Json, base: Json): void => asKind(r, 'base', { base });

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

  it.each(Object.entries(fullRequests()))('keeps every field of a %s request', (_, request) => {
    expect(validateRequest(request)).toEqual(request);
  });

  it('rejects non-objects with an empty field', () => {
    expect(fieldOf(null)).toBe('');
    expect(fieldOf('race')).toBe('');
    expect(fieldOf([])).toBe('');
  });

  it('rejects an unknown kind', () => {
    expect(fieldOf(mutated((r) => (r.kind = 'ultra')))).toBe('kind');
  });

  it('returns a copy', () => {
    const input = bench();
    const out = validateRequest(input);
    expect(out).not.toBe(input);
    expect(out).toEqual(benchmarkRequest());
  });

  it.each([
    ['extra', (r: Json) => (r.extra = 1)],
    ['runner.extra', (r: Json) => (r.runner.extra = 1)],
    ['runner.hrZones[0].extra', (r: Json) => (r.runner.hrZones = zonesWith({ extra: 1 }))],
    ['fitness.extra', (r: Json) => (r.fitness.extra = 1)],
    ['fitness.results[0].extra', (r: Json) => (r.fitness.results[0].extra = 1)],
    ['style.extra', (r: Json) => (r.style.extra = 1)],
    ['strength.extra', (r: Json) => (r.strength.extra = 1)],
    ['race.extra', (r: Json) => (r.race.extra = 1)],
    ['race.distance.extra', (r: Json) => (r.race.distance = { customM: 8000, extra: 1 })],
    ['base', (r: Json) => (r.base = { ceilingKm: 30 })],
  ])('rejects the unknown field %s', (field, change) => {
    const e = errorOf(() => validateRequest(mutated(change)));
    expect(e).toBeInstanceOf(InvalidRequestError);
    expect((e as InvalidRequestError).field).toBe(field);
    expect((e as InvalidRequestError).message).toBe('is not a known field');
  });

  it('rejects unknown fields of base and recovery requests', () => {
    const base = mutated((r) => toBase(r, { ceilingKm: 30, extra: 1 }));
    expect(fieldOf(base)).toBe('base.extra');
    const recovery = mutated((r) =>
      asKind(r, 'recovery', { recoveringFrom: { distance: 'half', date: '2026-11-23', extra: 1 } }),
    );
    expect(fieldOf(recovery)).toBe('recoveringFrom.extra');
  });

  it('rejects a JSON __proto__ key without leaking it', () => {
    const input = JSON.parse(
      JSON.stringify(benchmarkRequest()).replace(
        '{"kind"',
        '{"__proto__":{"polluted":true},"kind"',
      ),
    ) as unknown;
    expect(fieldOf(input)).toBe('__proto__');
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

  it("keeps a result's time-trial source", () => {
    const result = { distanceM: 5000, timeS: 1500, date: '2026-11-15', source: 'timeTrial' };
    const input = mutated((r) => (r.fitness.results = [result]));
    expect(validateRequest(input).fitness.results).toEqual([result]);
  });

  it("keeps a result's training source", () => {
    const result = { distanceM: 10000, timeS: 3000, date: '2026-11-15', source: 'training' };
    const input = mutated((r) => (r.fitness.results = [result]));
    expect(validateRequest(input).fitness.results).toEqual([result]);
  });

  it('rejects an unknown result source', () => {
    const input = mutated((r) => (r.fitness.results[0].source = 'parkrun'));
    expect(fieldOf(input)).toBe('fitness.results[0].source');
  });

  it('leaves source out when absent', () => {
    expect(validateRequest(bench()).fitness.results[0]).not.toHaveProperty('source');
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
    ['age 101', (r: Json) => (r.runner.age = 101), 'runner.age'],
    ['maxHr 231', (r: Json) => (r.runner.maxHr = 231), 'runner.maxHr'],
    ['lthr 79', (r: Json) => (r.runner.lthr = 79), 'runner.lthr'],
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
          { min: 120, max: 120 },
          { min: 120, max: 140 },
          { min: 140, max: 150 },
          { min: 150, max: 160 },
          { min: 160, max: 180 },
        ]),
      'runner.hrZones[0]',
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
    ['weeks 1e9', (r: Json) => toBase(r, { ceilingKm: 30, weeks: 1e9 }), 'base.weeks'],
    ['weeks 53', (r: Json) => toBase(r, { ceilingKm: 30, weeks: 53 }), 'base.weeks'],
    ['ceiling 251', (r: Json) => toBase(r, { ceilingKm: 251 }), 'base.ceilingKm'],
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
    ['startDate past 9000', (r: Json) => (r.startDate = '9001-01-01'), 'startDate'],
    ['missing runner', (r: Json) => delete r.runner, 'runner'],
    ['style volume', (r: Json) => (r.style.volume = 'wild'), 'style.volume'],
    ['style difficulty', (r: Json) => (r.style.difficulty = 'x'), 'style.difficulty'],
    ['strength enabled not boolean', (r: Json) => (r.strength.enabled = 1), 'strength.enabled'],
    [
      'strength sessions 5',
      (r: Json) => {
        r.strength.availableDays = ['mon', 'tue', 'wed', 'thu', 'fri'];
        r.strength.sessionsPerWeek = 5;
      },
      'strength.sessionsPerWeek',
    ],
    [
      'strength sessions above days',
      (r: Json) => (r.strength.sessionsPerWeek = 3),
      'strength.sessionsPerWeek',
    ],
    ['strength focus', (r: Json) => (r.strength.focus = 'legs'), 'strength.focus'],
    ['strength minutes', (r: Json) => (r.strength.minutes = 40), 'strength.minutes'],
    ['strength equipment', (r: Json) => (r.strength.equipment = 'home'), 'strength.equipment'],
    ['strength focus missing', (r: Json) => delete r.strength.focus, 'strength.focus'],
    ['strength minutes missing', (r: Json) => delete r.strength.minutes, 'strength.minutes'],
    ['strength equipment missing', (r: Json) => delete r.strength.equipment, 'strength.equipment'],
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
    ['race past 9000', (r: Json) => (r.race.date = '9001-01-07'), 'race.date'],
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
            focus: 'overall',
            minutes: 45,
            equipment: 'gym',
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
        asKind(r, kind, {
          ...(kind === 'base' && { base: { ceilingKm: 30 } }),
          ...(kind === 'recovery' && { recoveringFrom: { distance: 'half', date: '2026-11-23' } }),
        });
        r.runner.runsPerWeek = 1;
      });
      expect(validateRequest(req).runner.runsPerWeek).toBe(1);
    });

    it('accepts runWalk without extra fields', () => {
      expect(() => validateRequest(mutated((r) => asKind(r, 'runWalk')))).not.toThrow();
    });

    it('validates base requests', () => {
      const base = (b: unknown) => mutated((r) => asKind(r, 'base', { base: b }));
      expect(() => validateRequest(base({ ceilingKm: 30 }))).not.toThrow();
      expect(() => validateRequest(base({ ceilingKm: 30, weeks: 8 }))).not.toThrow();
      expect(fieldOf(base(undefined))).toBe('base');
      expect(fieldOf(base({ ceilingKm: 0 }))).toBe('base.ceilingKm');
      expect(fieldOf(base({ ceilingKm: 30, weeks: 3 }))).toBe('base.weeks');
      expect(fieldOf(base({ ceilingKm: 30, weeks: 4.5 }))).toBe('base.weeks');
    });

    it('validates recovery requests', () => {
      const rec = (b: unknown) => mutated((r) => asKind(r, 'recovery', { recoveringFrom: b }));
      expect(() => validateRequest(rec({ distance: 'half', date: '2026-11-23' }))).not.toThrow();
      expect(fieldOf(rec({ distance: 'half', date: '2026-11-24' }))).toBe('recoveringFrom.date');
      expect(fieldOf(rec({ distance: 'x', date: '2026-11-01' }))).toBe('recoveringFrom.distance');
      expect(fieldOf(rec(null))).toBe('recoveringFrom');
    });
  });
});

describe('validateRequest unit', () => {
  it('keeps a miles unit', () => {
    expect(validateRequest({ ...bench(), unit: 'mi' }).unit).toBe('mi');
  });

  it('adds no unit key to a request without one', () => {
    expect('unit' in validateRequest(bench())).toBe(false);
  });

  it('rejects an unknown unit', () => {
    expect(() => validateRequest({ ...bench(), unit: 'miles' })).toThrow(InvalidRequestError);
  });
});
