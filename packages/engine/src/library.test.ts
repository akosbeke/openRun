import { InvalidRequestError } from './errors.js';
import { candidatesFor, getTemplate, inUnit, LIBRARY, selectTemplate } from './library.js';
import type { SelectInput } from './library.js';
import type { Level, PhaseName, StandardDistance, TemplateId } from './types.js';

const base: SelectInput = {
  role: 'quality',
  phase: 'build',
  distance: '10k',
  level: 4,
  elevation: 'flat',
  planBy: 'distance',
  isCutback: false,
  weekNumber: 5,
  history: [],
};

function pick(over: Partial<SelectInput>): TemplateId {
  return selectTemplate({ ...base, ...over }).id;
}

describe('LIBRARY', () => {
  it('has unique ids', () => {
    const ids = LIBRARY.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(28);
  });

  it('uses no borrowed session names', () => {
    for (const t of LIBRARY) {
      expect(t.name).not.toMatch(/drop set|broken miles|rolling 300|madness|2-1-1|block long/i);
    }
  });

  it.each([
    ['base', ['long', 'easy']],
    ['build', ['long', 'quality', 'easy']],
    ['peak', ['long', 'quality', 'easy']],
    ['taper', ['long', 'quality', 'easy']],
  ] as const)('covers every role used in %s', (phase, roles) => {
    for (const role of roles) {
      expect(LIBRARY.some((t) => t.role === role && t.phases.includes(phase))).toBe(true);
    }
  });

  it('looks templates up by id and rejects unknown ids', () => {
    expect(getTemplate('easy').name).toBe('Easy run');
    expect(() => getTemplate('nope' as TemplateId)).toThrow(InvalidRequestError);
  });
});

describe('selectTemplate', () => {
  it('returns 7 distinct quality sessions over the benchmark build/peak slots', () => {
    const phases: PhaseName[] = ['build', 'build', 'build', 'build', 'peak', 'peak', 'peak'];
    const history: TemplateId[] = [];
    phases.forEach((phase, i) => {
      history.push(pick({ phase, weekNumber: i + 2, history: [...history] }));
    });
    expect(new Set(history).size).toBe(7);
    const purposes = history.map((id) => getTemplate(id).purpose);
    expect(purposes.filter((p) => p === 'threshold').length).toBeGreaterThanOrEqual(2);
    expect(purposes.filter((p) => p === 'vo2max').length).toBeGreaterThanOrEqual(2);
  });

  it('rotates purposes in the build order', () => {
    expect(getTemplate(pick({ history: [] })).purpose).toBe('threshold');
    expect(getTemplate(pick({ history: ['cruise-1k'] })).purpose).toBe('vo2max');
    expect(getTemplate(pick({ history: ['cruise-1k', 'fartlek-structured'] })).purpose).toBe(
      'speed',
    );
  });

  it('has no quality sessions outside build, peak and taper', () => {
    for (const phase of ['leadIn', 'runWalk', 'base', 'recovery'] as const) {
      expect(() => selectTemplate({ ...base, phase })).toThrow(InvalidRequestError);
    }
  });

  it('describes the pyramid as a ladder of rep distances', () => {
    expect(getTemplate('pyramid').params).toMatchObject({
      kind: 'ladder',
      repsM: [400, 800, 1200, 800, 400],
    });
  });

  it('puts hill repeats first among the vo2max sessions on a hilly course', () => {
    const history: TemplateId[] = ['cruise-1k'];
    expect(pick({ elevation: 'hilly', history })).toBe('hill-repeats');
    expect(pick({ elevation: 'rolling', history })).toBe('hill-repeats');
    expect(pick({ elevation: 'flat', history })).not.toBe('hill-repeats');
  });

  it('makes every 3rd build or peak quality pick a hill session on a hilly course, even a repeat', () => {
    for (const phase of ['build', 'peak'] as const) {
      const history: TemplateId[] = [];
      for (let i = 1; i <= 9; i++) {
        const id = pick({ phase, elevation: 'hilly', history: [...history] });
        if (i % 3 === 0) expect(id).toBe('hill-repeats');
        history.push(id);
      }
      expect(history.filter((id) => id === 'hill-repeats').length).toBeGreaterThanOrEqual(3);
    }
  });

  it('keeps the rotation on flat and rolling courses', () => {
    // The 3rd pick, a speed session in rotation, is a hill turn only on a hilly course
    const history: TemplateId[] = ['cruise-1k', 'intervals-800'];
    expect(pick({ elevation: 'hilly', history })).toBe('hill-repeats');
    expect(getTemplate(pick({ elevation: 'flat', history })).purpose).toBe('speed');
    expect(getTemplate(pick({ elevation: 'rolling', history })).purpose).toBe('speed');
  });

  it('never gives a time planner a distance-only rep session', () => {
    for (const phase of ['build', 'peak'] as const) {
      const history: TemplateId[] = [];
      for (let i = 0; i < 12; i++) {
        const t = selectTemplate({ ...base, phase, planBy: 'time', history: [...history] });
        const p = t.params;
        expect(p.kind === 'reps' && p.repM !== undefined && p.repS === undefined).toBe(false);
        history.push(t.id);
      }
    }
  });

  it('is deterministic', () => {
    const input = { ...base, history: ['reps-400', 'cruise-1k'] as TemplateId[] };
    expect(selectTemplate(input)).toEqual(selectTemplate(input));
  });

  it('reuses the least recently used candidate once all were used', () => {
    expect(pick({ phase: 'taper', history: ['sharpener'] })).toBe('sharpener');
    const history: TemplateId[] = [
      'intervals-1200',
      'hill-repeats',
      'intervals-800',
      'intervals-1000',
      'intervals-3min',
      'pyramid',
      'cruise-1k',
      'tempo-continuous',
      'threshold-speed',
    ];
    expect(pick({ phase: 'peak', history })).toBe('intervals-1200');
  });

  it('respects distance scope and level', () => {
    const ids = (d: StandardDistance, phase: PhaseName) => {
      const out: TemplateId[] = [];
      for (let i = 0; i < 20; i++) out.push(pick({ distance: d, phase, history: [...out] }));
      return out;
    };
    expect(ids('marathon', 'peak')).toContain('marathon-pace');
    expect(ids('10k', 'peak')).not.toContain('marathon-pace');
    expect(ids('10k', 'build')).toContain('reps-200');
    expect(ids('half', 'build')).not.toContain('reps-200');
    expect(ids('10k', 'peak')).toContain('pyramid');
    expect(ids('10k', 'peak').slice(0, 1)).not.toContain('pyramid');
    expect(pick({ level: 1, phase: 'peak', history: [] })).not.toBe('pyramid');
  });

  it('never returns the time trial or run/walk', () => {
    for (const role of ['quality', 'long'] as const) {
      for (const phase of ['base', 'build', 'peak', 'taper'] as const) {
        if (role === 'quality' && phase === 'base') continue;
        const id = pick({ role, phase });
        expect(['time-trial-5k', 'run-walk']).not.toContain(id);
      }
    }
  });

  it('uses the plain long run in cutback weeks, early weeks and base', () => {
    const long = { role: 'long' } as const;
    expect(pick({ ...long, isCutback: true })).toBe('long-easy');
    expect(pick({ ...long, weekNumber: 2 })).toBe('long-easy');
    expect(pick({ ...long, phase: 'base' })).toBe('long-easy');
  });

  it('rotates long-run variants in loaded weeks', () => {
    const history: TemplateId[] = ['long-easy'];
    for (let i = 0; i < 2; i++) {
      history.push(pick({ role: 'long', phase: 'peak', weekNumber: 6 + i, history: [...history] }));
    }
    expect(new Set(history).size).toBe(history.length);
    expect(history[1]).not.toBe('long-easy');
  });
});

describe('selection coverage', () => {
  it('finds a candidate for every combination the generator asks for', () => {
    const levels = [1, 2, 3, 4, 5] as const;
    const distances = ['5k', '10k', 'half', 'marathon'] as const;
    const planBys = ['time', 'distance'] as const;
    const allPhases = ['leadIn', 'runWalk', 'base', 'build', 'peak', 'taper', 'recovery'] as const;
    for (const level of levels) {
      for (const distance of distances) {
        for (const planBy of planBys) {
          for (const phase of ['build', 'peak', 'taper'] as const) {
            for (const elevation of ['flat', 'hilly'] as const) {
              expect(() =>
                pick({ role: 'quality', phase, level, distance, planBy, elevation }),
              ).not.toThrow();
            }
          }
          for (const phase of allPhases) {
            for (const isCutback of [true, false]) {
              expect(() =>
                pick({ role: 'long', phase, level, distance, planBy, isCutback, weekNumber: 6 }),
              ).not.toThrow();
            }
          }
        }
      }
    }
  });

  it('never gives a time planner the pyramid', () => {
    const history: TemplateId[] = [];
    for (let i = 0; i < 12; i++) {
      history.push(pick({ phase: 'peak', planBy: 'time', level: 5, history: [...history] }));
    }
    expect(history).not.toContain('pyramid');
  });
});

describe('level gating', () => {
  const LEVELS: readonly Level[] = [1, 2, 3, 4, 5];
  const DISTANCES: readonly StandardDistance[] = ['5k', '10k', 'half', 'marathon'];
  const ALL: readonly PhaseName[] = [
    'leadIn',
    'runWalk',
    'base',
    'build',
    'peak',
    'taper',
    'recovery',
  ];
  const inputs = (level: Level): SelectInput[] =>
    DISTANCES.flatMap((distance) =>
      (['time', 'distance'] as const).flatMap((planBy) => [
        ...(['build', 'peak', 'taper'] as const).map((phase): SelectInput => ({
          ...base,
          role: 'quality',
          phase,
          level,
          distance,
          planBy,
        })),
        ...ALL.map((phase): SelectInput => ({
          ...base,
          role: 'long',
          phase,
          level,
          distance,
          planBy,
        })),
      ]),
    );
  const offered = (level: Level): Set<TemplateId> =>
    new Set(inputs(level).flatMap((input) => candidatesFor(input).map((t) => t.id)));

  it.each(LEVELS)('offers a level-%i runner no session above that level', (level) => {
    for (const input of inputs(level)) {
      const history: TemplateId[] = [];
      for (let i = 0; i < 12; i++) history.push(selectTemplate({ ...input, history }).id);
      for (const id of [...history, ...candidatesFor(input).map((t) => t.id)]) {
        expect(getTemplate(id).minLevel, `${id} for ${JSON.stringify(input)}`).toBeLessThanOrEqual(
          level,
        );
      }
    }
  });

  it('keeps every session above level 1 from a level-1 runner', () => {
    const aboveOne = LIBRARY.filter((t) => t.minLevel > 1 && offered(5).has(t.id));
    expect(aboveOne.length).toBeGreaterThan(0);
    for (const t of aboveOne) expect(offered(1).has(t.id), t.id).toBe(false);
  });

  it('opens the level-4 sessions at level 4 and not below', () => {
    const levelFour = LIBRARY.filter((t) => t.minLevel === 4 && offered(5).has(t.id));
    expect(levelFour.length).toBeGreaterThan(0);
    for (const t of levelFour) {
      expect(offered(4).has(t.id), t.id).toBe(true);
      expect(offered(3).has(t.id), t.id).toBe(false);
    }
  });
});

describe('inUnit', () => {
  it('returns the same template for km', () => {
    for (const t of LIBRARY) expect(inUnit(t, 'km')).toBe(t);
  });

  it('restates the three metric-named templates in miles and keeps their ids', () => {
    const cruise = inUnit(getTemplate('cruise-1k'), 'mi');
    expect(cruise.id).toBe('cruise-1k');
    expect(cruise.name).toBe('Cruise miles');
    expect(inUnit(getTemplate('cruise-2k'), 'mi').name).toBe('Cruise 1.5 miles');
    expect(inUnit(getTemplate('intervals-1000'), 'mi').name).toBe('1000 m intervals');
  });

  it('leaves other templates unchanged in miles', () => {
    for (const id of ['easy', 'intervals-800', 'tempo-continuous'] as const) {
      expect(inUnit(getTemplate(id), 'mi')).toBe(getTemplate(id));
    }
  });
});
