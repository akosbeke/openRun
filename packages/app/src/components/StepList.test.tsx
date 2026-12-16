import { screen } from '@testing-library/react';
import type { RunSession } from '@openrun/engine';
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
});
