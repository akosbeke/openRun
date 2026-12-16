import { render, screen } from '@testing-library/react';
import { generatePlan } from '@openrun/engine';
import type { TuneUpSession } from '@openrun/engine';
import { raceSession } from '../lib/dates';
import { expectNoKm, renderInMiles } from '../test/miles';
import { customRacePlan, fixturePlans } from '../test/plans';
import { RaceSummary } from './RaceSummary';

const { benchmark } = fixturePlans;

const tuneUp: TuneUpSession = {
  kind: 'tuneUp',
  id: '2026-12-19-tuneUp-1',
  date: '2026-12-19',
  name: 'Parkrun',
  distanceM: 5000,
  targetTimeS: 1500,
  goal: false,
  effort: 5,
  why: [],
};

describe('RaceSummary', () => {
  it('shows distance, forecast and fitness today on a race page, with no target', () => {
    const race = raceSession(benchmark);
    if (!race) throw new Error('expected a race');
    render(<RaceSummary plan={benchmark} race={race} today="2026-12-11" />);
    for (const label of ['Distance', 'Estimated finish', 'Fitness today']) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    expect(screen.queryByText('Your goal')).toBeNull();
    expect(screen.queryByText('Target')).toBeNull();
  });

  it('shows the goal on a race page when one is set', () => {
    const request = benchmark.request;
    if (request.kind !== 'race') throw new Error('benchmark is a race');
    const plan = generatePlan({ ...request, race: { ...request.race, goalTimeS: 3000 } });
    const race = raceSession(plan);
    if (!race) throw new Error('expected a race');
    render(<RaceSummary plan={plan} race={race} today="2026-12-11" />);
    expect(screen.getByText('Your goal').parentElement?.textContent).toContain('50:00');
  });

  it('keeps Distance and Target, unstacked, on a tune-up page', () => {
    const { container } = render(<RaceSummary plan={benchmark} race={tuneUp} today="2026-12-11" />);
    expect(screen.getByText('Distance')).toBeTruthy();
    expect(screen.getByText('Target')).toBeTruthy();
    expect(screen.queryByText('Fitness today')).toBeNull();
    expect(container.querySelector('.stats-stacked')).toBeNull();
  });

  it('shows the race distance in miles', () => {
    renderInMiles(
      <RaceSummary plan={benchmark} race={{ ...tuneUp, name: '' }} today="2026-12-11" />,
    );
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('5K race');
    expect(screen.getByText('Distance').parentElement?.textContent).toBe('Distance3.1 mi');
    expectNoKm();
  });

  it('names an unnamed race of another length in miles', () => {
    const plan = customRacePlan();
    const race = raceSession(plan);
    if (!race) throw new Error('expected a race');
    renderInMiles(<RaceSummary plan={plan} race={race} today="2026-12-11" />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('9.3 mi race');
    expectNoKm();
  });
});
