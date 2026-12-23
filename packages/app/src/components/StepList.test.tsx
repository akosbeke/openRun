import { render, screen } from '@testing-library/react';
import type { RunSession } from '@plansays/engine';
import { expectNoKm, renderInMiles } from '../test/miles';
import { fixturePlans } from '../test/plans';
import { StepList } from './StepList';

const runs = fixturePlans.benchmark.weeks
  .flatMap((w) => w.sessions)
  .filter((s): s is RunSession => s.kind === 'run');

const session = (templateId: string): RunSession => {
  const s = runs.find((r) => r.templateId === templateId);
  if (!s) throw new Error(`no ${templateId} session`);
  return s;
};

describe('StepList', () => {
  it('shows mile steps and paces, and keeps track reps in metres', () => {
    const { rerender } = renderInMiles(
      <StepList session={session('intervals-1000')} mode="outdoor" />,
    );
    expect(screen.getAllByText('1000').length).toBeGreaterThan(0);
    expect(screen.getAllByText('mi').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/ \/mi$/).length).toBeGreaterThan(0);
    expectNoKm();
    rerender(<StepList session={session('intervals-1000')} mode="treadmill" />);
    expect(screen.getAllByText(/ mph$/).length).toBeGreaterThan(0);
    expectNoKm();
  });

  it('names the time trial 5K in miles, and an easy run of the same length by its distance', () => {
    const goals = () =>
      [...document.querySelectorAll('.step-goal')].map((goal) => goal.textContent?.trim());
    const { rerender } = renderInMiles(
      <StepList session={session('time-trial-5k')} mode="outdoor" />,
    );
    expect(goals()).toContain('5K');
    const easy = session('easy');
    const fiveKm: RunSession = {
      ...easy,
      blocks: easy.blocks.map((block) => ({
        ...block,
        steps: block.steps.map((step) => ({ ...step, goal: { type: 'distance', metres: 5000 } })),
      })),
    };
    rerender(<StepList session={fiveKm} mode="outdoor" />);
    expect(goals()).toEqual(['3.1 mi']);
  });

  it('says the effort of a step once when its target is that effort', () => {
    const walk = fixturePlans.runWalkFirstTimer.weeks[0]?.sessions.find((s) => s.kind === 'run');
    if (!walk) throw new Error('no run/walk session');
    render(<StepList session={walk} mode="outdoor" />);
    const steps = [...document.querySelectorAll('.step')].map((step) => step.textContent);
    expect(steps.length).toBeGreaterThan(0);
    for (const text of steps) expect(text?.match(/Recovery|Easy/g)).toHaveLength(1);
  });

  it('still says the effort of a step that has a pace', () => {
    render(<StepList session={session('intervals-1000')} mode="outdoor" />);
    expect(screen.getAllByText('Hard').length).toBeGreaterThan(0);
  });

  it('groups repeats under how often they run, and leaves single steps out of a group', () => {
    const run = session('intervals-1000');
    render(<StepList session={run} mode="outdoor" />);
    const repeats = run.blocks.filter((b) => b.repeat > 1);
    expect(repeats.length).toBeGreaterThan(0);
    expect(screen.getAllByRole('group')).toHaveLength(repeats.length);
    const group = screen.getByRole('group', { name: `${repeats[0]?.repeat} times` });
    const warmup = screen.getByRole('heading', { level: 2, name: 'Warm-up' });
    expect(group.contains(warmup)).toBe(false);
  });
});
