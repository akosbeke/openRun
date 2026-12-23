import { stepDurationS } from '@plansays/engine';
import type { Profile, RunSession, ShapeBar, Step } from '@plansays/engine';

export function shapeBars(s: RunSession, profile: Profile): readonly ShapeBar[] {
  const bar = (step: Step): ShapeBar => ({
    weight: stepDurationS(step, profile),
    effort: step.target.effort,
    rest: step.kind === 'recover' || step.kind === 'walk',
  });
  const main = s.blocks.flatMap((b) =>
    Array.from({ length: b.repeat }, () => b.steps.map(bar)).flat(),
  );
  return [...(s.warmup ? [bar(s.warmup)] : []), ...main, ...(s.cooldown ? [bar(s.cooldown)] : [])];
}
