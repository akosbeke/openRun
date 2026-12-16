import { render, screen } from '@testing-library/react';
import { generatePlan } from '@openrun/engine';
import { raceSession } from '../lib/dates';
import { fixturePlans } from '../test/plans';
import { RaceFigures } from './RaceFigures';

const { benchmark } = fixturePlans;

describe('RaceFigures', () => {
  it('shows forecast and fitness today, with no target', () => {
    const race = raceSession(benchmark);
    if (!race) throw new Error('expected a race');
    render(<RaceFigures plan={benchmark} race={race} today="2026-12-11" />);
    for (const label of ['Estimated finish', 'Fitness today']) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    expect(screen.queryByText('Your goal')).toBeNull();
    expect(screen.queryByText('Target')).toBeNull();
  });

  it('shows the goal when one is set', () => {
    const request = benchmark.request;
    if (request.kind !== 'race') throw new Error('benchmark is a race');
    const plan = generatePlan({ ...request, race: { ...request.race, goalTimeS: 3000 } });
    const race = raceSession(plan);
    if (!race) throw new Error('expected a race');
    render(<RaceFigures plan={plan} race={race} today="2026-12-11" />);
    expect(screen.getByText('Your goal').parentElement?.textContent).toContain('50:00');
  });
});
