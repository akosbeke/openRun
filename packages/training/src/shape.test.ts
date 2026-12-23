import type { RunSession } from '@plansays/engine';
import { fixturePlans } from './plans.test-helpers.js';
import { shapeBars } from './shape.js';

const plan = fixturePlans.benchmark;
const intervals = plan.weeks
  .flatMap((w) => w.sessions)
  .find((s): s is RunSession => s.kind === 'run' && s.templateId === 'intervals-1000');

describe('shapeBars', () => {
  it('draws warm-up, each repeat and cool-down with rests flagged', () => {
    const s = intervals as RunSession;
    const reps = s.blocks.reduce((n, b) => n + b.repeat * b.steps.length, 0);
    const bars = shapeBars(s, plan.profile);
    expect(bars).toHaveLength(reps + (s.warmup ? 1 : 0) + (s.cooldown ? 1 : 0));
    expect(bars.filter((b) => b.rest).length).toBeGreaterThan(0);
    expect(bars.every((b) => b.weight > 0)).toBe(true);
    expect(bars[0]?.rest).toBe(false);
  });
});
