import { screen } from '@testing-library/react';
import type { RunSession } from '@openrun/engine';
import { expectNoKm, renderInMiles } from '../test/miles';
import { fixturePlans } from '../test/plans';
import { RunStats } from './RunStats';

const run = fixturePlans.benchmark.weeks
  .flatMap((w) => w.sessions)
  .find((s): s is RunSession => s.kind === 'run' && s.templateId === 'cruise-1k');
if (!run) throw new Error('expected a cruise session');

const value = (label: string) => screen.getByText(label).nextElementSibling?.textContent;

describe('RunStats', () => {
  it('shows distance, pace and treadmill speed in miles', () => {
    const { rerender } = renderInMiles(<RunStats run={run} />);
    expect(value('Distance')).toMatch(/^\d+(\.\d)? mi$/);
    expect(value('Pace')).toMatch(/ \/mi$/);
    rerender(<RunStats run={run} mode="treadmill" />);
    expect(value('Pace')).toMatch(/ mph$/);
    expectNoKm();
  });
});
