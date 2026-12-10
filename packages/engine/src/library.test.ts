import { InvalidRequestError } from './errors.js';
import { getTemplate, LIBRARY, selectTemplate } from './library.js';
import type { SelectInput } from './library.js';
import type { PhaseName, StandardDistance, TemplateId } from './types.js';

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
  });

  it('gives a hilly course hill repeats in the first build quality slot', () => {
    expect(pick({ elevation: 'hilly' })).toBe('hill-repeats');
    expect(pick({ elevation: 'rolling' })).toBe('hill-repeats');
    expect(pick({ elevation: 'flat' })).not.toBe('hill-repeats');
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
    const peakIds = new Set<TemplateId>();
    for (let i = 0; i < 30; i++) {
      peakIds.add(pick({ phase: 'peak', history: [...peakIds] }));
    }
    const ids = [...peakIds];
    expect(pick({ phase: 'peak', history: ids })).toBe(ids[0]);
  });

  it('respects distance scope and level', () => {
    const ids = (d: StandardDistance) => {
      const out: TemplateId[] = [];
      for (let i = 0; i < 20; i++) out.push(pick({ distance: d, history: [...out] }));
      return out;
    };
    expect(ids('marathon')).toContain('marathon-pace');
    expect(ids('10k')).not.toContain('marathon-pace');
    expect(ids('10k')).toContain('reps-200');
    expect(ids('half')).not.toContain('reps-200');
    expect(pick({ level: 1, history: [] })).not.toBe('pyramid');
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

  it('throws when no template fits the phase', () => {
    expect(() => selectTemplate({ ...base, phase: 'runWalk' })).toThrow(InvalidRequestError);
  });
});
