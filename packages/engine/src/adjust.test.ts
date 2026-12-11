import { easedStrength, rebuiltWeek, toEasy, withoutPaceTargets } from './adjust.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { generatePlan } from './generate.js';
import { MIN_EASY_RUN_S } from './tables.js';
import type { Reason, RunSession, StrengthSession, Week } from './types.js';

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

  it('does not repeat a reason already on the session', () => {
    const once = toEasy(plan, find('easy'), 2400, reason);
    const again = toEasy(plan, { ...once, why: once.why }, 2400, once.why[0] as Reason);
    expect(again.why).toHaveLength(1);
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
});

describe('rebuiltWeek', () => {
  const week = (adjustment?: Week['adjustment']): Week => {
    const w = plan.weeks[2] as Week;
    return { ...w, ...(adjustment && { adjustment }) };
  };

  it('recomputes totals and keeps the stronger marker', () => {
    const w = week();
    const [last, ...rest] = [...w.sessions].reverse();
    const out = rebuiltWeek(w, rest, undefined);
    expect(out.sessions.map((s) => s.id)).toEqual(
      w.sessions.filter((s) => s !== last).map((s) => s.id),
    );
    const lost = last?.kind === 'run' ? last.estimatedDurationS : 0;
    expect(out.plannedDurationS).toBe(w.plannedDurationS - lost);
    expect(rebuiltWeek(week('return'), [...w.sessions], 'away').adjustment).toBe('away');
    expect(rebuiltWeek(week('away'), [...w.sessions], 'easing').adjustment).toBe('away');
    expect(rebuiltWeek(w, [...w.sessions], undefined).adjustment).toBeUndefined();
  });
});
