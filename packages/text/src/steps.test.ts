import { generatePlan } from '@plansays/engine';
import type { RunSession } from '@plansays/engine';
import { benchmarkRequest } from '../../engine/src/fixtures/requests.js';
import { stepSections } from './steps.js';

const intervals = generatePlan(benchmarkRequest())
  .weeks.flatMap((w) => w.sessions)
  .find((s): s is RunSession => s.kind === 'run' && s.templateId === 'intervals-1000');
if (!intervals) throw new Error('no intervals in the plan');
const { warmup, cooldown, ...bare } = intervals;

describe('stepSections', () => {
  it('splits a session into warm-up, main and cool-down', () => {
    expect(warmup).toBeDefined();
    expect(cooldown).toBeDefined();
    expect(stepSections(intervals)).toEqual([
      { group: 'warmup', blocks: [{ repeat: 1, steps: [warmup] }] },
      { group: 'main', blocks: intervals.blocks },
      { group: 'cooldown', blocks: [{ repeat: 1, steps: [cooldown] }] },
    ]);
  });

  it('leaves out empty sections', () => {
    expect(stepSections(bare).map(({ group }) => group)).toEqual(['main']);
  });
});
