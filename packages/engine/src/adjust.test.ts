import { InvalidRequestError } from './errors.js';
import { easedStrength, rebuiltWeek, toEasy, withoutPaceTargets } from './adjust.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { generatePlan } from './generate.js';
import { STRENGTH_CHECKLISTS, MIN_EASY_RUN_S } from './tables.js';
import type { Reason, RunSession, Session, StrengthSession, Week } from './types.js';

const plan = generatePlan(benchmarkRequest());
const reason: Reason = { code: 'EASING', params: { week: 3 } };

const runs = plan.weeks.flatMap((w) => w.sessions.filter((s): s is RunSession => s.kind === 'run'));
const find = (id: string): RunSession => {
  const s = runs.find((r) => r.templateId === id);
  if (!s) throw new Error(`fixture plan has no ${id}`);
  return s;
};

describe('toEasy', () => {
  it('turns intervals into an easy run of the given length', () => {
    const hard = runs.find((r) => r.quality && !r.templateId.startsWith('long'));
    if (!hard) throw new Error('no hard run');
    const easy = toEasy(plan, hard, 2400, reason);
    expect(easy.templateId).toBe('easy');
    expect(easy.quality).toBe(false);
    expect(Math.abs(easy.estimatedDurationS - 2400)).toBeLessThan(150);
    expect(easy.why).toContainEqual(reason);
    expect(easy.id).toBe(hard.id);
  });

  it('turns a long run with a fast finish into long-easy', () => {
    const long = runs.find((r) => r.templateId.startsWith('long') && r.templateId !== 'long-easy');
    if (!long) throw new Error('no varied long run');
    expect(toEasy(plan, long, 4000, reason).templateId).toBe('long-easy');
  });

  it('never goes below the easy minimum', () => {
    const easy = toEasy(plan, find('easy'), 60, reason);
    expect(easy.estimatedDurationS).toBeGreaterThanOrEqual(
      MIN_EASY_RUN_S[plan.request.runner.level] - 150,
    );
  });

  it('keeps distances consistent on a distance-planned plan', () => {
    const easy = toEasy(plan, find('easy'), 2400, reason);
    expect(easy.estimatedDistanceM).toBeGreaterThan(0);
  });

  it('keeps earlier adjustment reasons and does not repeat one', () => {
    const easing: Reason = { code: 'EASING', params: { week: 3 } };
    const back: Reason = { code: 'RETURN', params: { week: 3 } };
    const codes = (s: RunSession) => s.why.map((r) => r.code);
    const once = toEasy(plan, find('easy'), 2400, easing);
    const twice = toEasy(plan, once, 2400, back);
    expect(codes(twice)).toEqual(['SESSION_PURPOSE', 'EASING', 'RETURN']);
    expect(codes(toEasy(plan, twice, 2400, easing))).toEqual(codes(twice));
  });

  it('turns a recovery-plan run into a recovery run', () => {
    const { runner, fitness, style, strength } = benchmarkRequest();
    const recovery = generatePlan({
      runner,
      fitness,
      style,
      strength,
      kind: 'recovery',
      startDate: '2027-01-25',
      recoveringFrom: { distance: 'marathon', date: '2027-01-24' },
    });
    const run = recovery.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'run');
    if (run?.kind !== 'run') throw new Error('no recovery run');
    expect(toEasy(recovery, run, 1800, reason).templateId).toBe('recovery-run');
  });

  it('throws for a session that is not in the plan', () => {
    const ghost = { ...find('easy'), id: '2020-01-01-run-1' };
    expect(() => toEasy(plan, ghost, 2400, reason)).toThrow(InvalidRequestError);
  });

  it('keeps the id of a second-slot run', () => {
    const easy = find('easy');
    const slot2 = { ...easy, id: easy.id.replace(/-1$/, '-2') };
    const weeks = plan.weeks.map((w) =>
      w.sessions.includes(easy)
        ? { ...w, sessions: w.sessions.map((s) => (s === easy ? slot2 : s)) }
        : w,
    );
    expect(toEasy({ ...plan, weeks }, slot2, 2400, reason).id).toBe(slot2.id);
  });

  it('keeps movedFrom', () => {
    const moved = { ...find('easy'), movedFrom: '2026-11-20' as const };
    expect(toEasy(plan, moved, 2400, reason).movedFrom).toBe('2026-11-20');
  });
});

describe('withoutPaceTargets', () => {
  it('keeps effort and removes paces', () => {
    const hard = runs.find((r) => r.quality);
    if (!hard) throw new Error('no hard run');
    expect(JSON.stringify(hard)).toContain('"pace"');
    const out = withoutPaceTargets(hard);
    expect(JSON.stringify(out)).not.toMatch(/"pace(Ceiling)?"/);
    expect(out.effort).toBe(hard.effort);
    expect(out.blocks[0]?.steps[0]?.target.effort).toBe(hard.blocks[0]?.steps[0]?.target.effort);
  });
});

describe('easedStrength', () => {
  const strength = (type: StrengthSession['type'], intensity: StrengthSession['intensity']) =>
    ({
      kind: 'strength',
      id: '2026-12-09-strength-1',
      date: '2026-12-09',
      type,
      intensity,
      checklist: [],
      why: [],
      movedFrom: '2026-12-08',
    }) satisfies StrengthSession;

  it('turns heavy lower strength into light core and moderate upper into light upper', () => {
    const lower = easedStrength(strength('lower', 'heavy'), reason);
    expect([lower.type, lower.intensity]).toEqual(['core', 'light']);
    expect(lower.why).toEqual([reason]);
    expect(lower.movedFrom).toBe('2026-12-08');
    const upper = easedStrength(strength('upper', 'moderate'), reason);
    expect([upper.type, upper.intensity]).toEqual(['upper', 'light']);
  });

  it.each([
    ['lower', 'heavy', 'core'],
    ['full', 'moderate', 'core'],
    ['core', 'moderate', 'core'],
    ['upper', 'heavy', 'upper'],
  ] as const)('eases %s %s to light %s with the matching checklist', (type, intensity, want) => {
    const out = easedStrength(strength(type, intensity), reason);
    expect([out.type, out.intensity]).toEqual([want, 'light']);
    expect(out.checklist).toEqual(STRENGTH_CHECKLISTS[want].light);
  });
});

describe('rebuiltWeek', () => {
  const week = (adjustment?: Week['adjustment']): Week => {
    const w = plan.weeks[2] as Week;
    return adjustment ? { ...w, adjustment } : w;
  };

  it('sorts sessions by date, run before strength', () => {
    const w = plan.weeks.find((x) => x.sessions.some((s) => s.kind === 'strength')) as Week;
    const out = rebuiltWeek(w, [...w.sessions].reverse(), undefined);
    expect(out.sessions.map((s) => s.id)).toEqual(w.sessions.map((s) => s.id));
  });

  it('puts a run before strength on the same date', () => {
    const w = plan.weeks.find((x) =>
      x.sessions.some(
        (s) =>
          s.kind === 'strength' && x.sessions.some((r) => r.kind === 'run' && r.date === s.date),
      ),
    ) as Week;
    const strength = w.sessions.find(
      (s) => s.kind === 'strength' && w.sessions.some((r) => r.kind === 'run' && r.date === s.date),
    ) as Session;
    const run = w.sessions.find((r) => r.kind === 'run' && r.date === strength.date) as Session;
    const out = rebuiltWeek(w, [strength, run], undefined);
    expect(out.sessions.map((s) => s.kind)).toEqual(['run', 'strength']);
  });

  it('subtracts a removed run from the duration and distance totals', () => {
    const w = plan.weeks[2] as Week;
    const run = w.sessions.find((s): s is RunSession => s.kind === 'run') as RunSession;
    const out = rebuiltWeek(
      w,
      w.sessions.filter((s) => s !== run),
      undefined,
    );
    expect(w.plannedDistanceM).toBeDefined();
    expect(out.plannedDurationS).toBe(w.plannedDurationS - run.estimatedDurationS);
    expect(out.plannedDistanceM).toBe(
      (w.plannedDistanceM as number) - (run.estimatedDistanceM as number),
    );
  });

  it('keeps the stronger marker', () => {
    const w = week();
    expect(rebuiltWeek(week('return'), [...w.sessions], 'away').adjustment).toBe('away');
    expect(rebuiltWeek(week('away'), [...w.sessions], 'easing').adjustment).toBe('away');
    expect(rebuiltWeek(w, [...w.sessions], undefined).adjustment).toBeUndefined();
  });
});
