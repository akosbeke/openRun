import { textFor } from '@plansays/text';
import { render, screen } from '@testing-library/react';
import type { Plan } from '@plansays/engine';
import { raceSession } from '../lib/dates';
import { toHash } from '../lib/route';
import { fixturePlans } from '../test/plans';
import { Paces } from './Paces';

const { benchmark, runWalkFirstTimer } = fixturePlans;
const TODAY = '2026-12-11';

const show = (plan: Plan) => render(<Paces plan={plan} date={TODAY} today={TODAY} />);
const titles = () => screen.getAllByRole('heading').map((h) => h.textContent);

describe('Paces', () => {
  it('goes back to Plan', () => {
    show(benchmark);
    expect(screen.getByRole('link', { name: 'Back to Plan' }).getAttribute('href')).toBe(
      toHash({ name: 'plan' }, TODAY),
    );
  });

  it('opens the pace check from the fitness of a race plan', () => {
    show(benchmark);
    const link = screen.getByRole('link', { name: /^Fitness today/ });
    expect(link.getAttribute('href')).toBe(toHash({ name: 'insights' }, TODAY));
    const race = raceSession(benchmark);
    if (!race) throw new Error('expected a race');
    expect(link.textContent).toContain(textFor('en').format.raceTime(race.targetTimeS));
    expect(link.textContent).toContain('from the 10K time you entered, 15 Nov');
  });

  it('has the zones and the notes of the plan', () => {
    show(benchmark);
    expect(titles()).toEqual([
      'Paces and zones',
      'Pace zones',
      'Heart rate zones',
      'Notes on your plan',
    ]);
  });

  it('shows no fitness for a plan without a race', () => {
    show(runWalkFirstTimer);
    expect(screen.queryByText('Fitness today')).toBeNull();
    expect(screen.getByText('Your sessions go by effort, not by pace.')).toBeTruthy();
  });
});
