import { textFor } from '@plansays/text';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { PlanInvariantError, generatePlan, shortenLimits, shortenSession } from '@plansays/engine';
import type { Plan } from '@plansays/engine';
import type { ReactElement } from 'react';
import { vi } from 'vitest';
import { proposing } from '../test/propose';
import { findSession } from '../lib/dates';
import { expectNoKm, renderInMiles } from '../test/miles';
import { fixturePlans, milesPlan } from '../test/plans';
import { renderInRegion } from '../test/region';
import { ShortenSheet } from './ShortenSheet';

const text = textFor('en');

// An engine bug cannot be reached with a valid plan, so the operation is made to throw one
vi.mock('@plansays/engine', async (importOriginal) => {
  const engine = await importOriginal<typeof import('@plansays/engine')>();
  return { ...engine, shortenSession: vi.fn(engine.shortenSession) };
});

const TODAY = '2026-12-11';
// Planned by time: a long run of 55 minutes, at least 15
const TIMED = fixturePlans.firstMarathonInjury;
const TIMED_RUN = '2026-12-20-run-1';
// Planned by distance: an easy run of 3.5 mi, at least 2 mi
const MILES_RUN = '2026-12-15-run-1';
// Planned by distance: an easy run of 5.5 km
const KM_RUN = '2026-12-15-run-1';

const show = (plan: Plan, id: string, render_: (ui: ReactElement) => unknown = render) => {
  const session = findSession(plan, id);
  if (session?.kind !== 'run') throw new Error(`expected a run ${id}`);
  const sheet = proposing(plan, TODAY, [], render_ === renderInMiles ? 'mi' : 'km');
  const onClose = vi.fn();
  render_(
    <ShortenSheet
      plan={plan}
      session={session}
      today={TODAY}
      propose={sheet.propose}
      onClose={onClose}
    />,
  );
  return { session, propose: sheet.proposed, onClose };
};

// With numbers as in Germany
const opened = (plan: Plan, id: string) => {
  const session = findSession(plan, id);
  if (session?.kind !== 'run') throw new Error(`expected a run ${id}`);
  const propose = vi.fn();
  renderInRegion(
    'DE',
    <ShortenSheet
      plan={plan}
      session={session}
      today={TODAY}
      propose={propose}
      onClose={() => undefined}
    />,
  );
  return { propose };
};

const input = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const type = (label: string, value: string) =>
  fireEvent.change(input(label), { target: { value } });
const preview = () => screen.getByRole('button', { name: 'Preview' }) as HTMLButtonElement;

const proposed = (propose: ReturnType<typeof show>['propose'], id: string) => {
  const proposal = propose.mock.calls[0]?.[0];
  const run = proposal && findSession(proposal.proposed, id);
  if (run?.kind !== 'run') throw new Error('expected the shortened run in the proposal');
  return run;
};

describe('ShortenSheet', () => {
  it('shortens a run of a plan by time to the minutes typed', () => {
    const { session, propose, onClose } = show(TIMED, TIMED_RUN);
    expect(screen.getByRole('heading', { name: 'Shorten' })).toBeTruthy();
    expect(input('Length in minutes').value).toBe('55');
    expect(screen.getByText('Between 15 and 54 min')).toBeTruthy();
    type('Length in minutes', '40');
    fireEvent.click(preview());
    expect(propose).toHaveBeenCalledOnce();
    expect(propose.mock.calls[0]?.[1]).toBe(`Shorten ${text.runName(session.nameId)} to 40 min`);
    expect(Math.abs(proposed(propose, TIMED_RUN).estimatedDurationS - 40 * 60)).toBeLessThan(120);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('shortens a run of a plan by distance in miles', () => {
    const { session, propose } = show(milesPlan(), MILES_RUN, renderInMiles);
    expect(input('Length in miles').value).toBe('3.5');
    expect(screen.getByText(/^Between [\d.]+ mi and 3\.4 mi$/)).toBeTruthy();
    expectNoKm();
    type('Length in miles', '3');
    fireEvent.click(preview());
    expect(propose.mock.calls[0]?.[1]).toBe(`Shorten ${text.runName(session.nameId)} to 3 mi`);
    expect(Math.abs((proposed(propose, MILES_RUN).estimatedDistanceM ?? 0) - 4828)).toBeLessThan(
      200,
    );
  });

  it('opens with the length in the numbers of the region, which goes back as it is', () => {
    const { propose } = opened(fixturePlans.benchmark, KM_RUN);
    expect(input('Length in km').value).toBe('5,5');
    expect(screen.getByText(/^Between [\d,]+ km and 5,4 km$/)).toBeTruthy();
    fireEvent.click(preview());
    expect(propose).toHaveBeenCalledWith({
      op: 'shortenSession',
      args: { sessionId: KM_RUN, target: { metres: 5500 } },
    });
  });

  it('takes a decimal comma', () => {
    const { session, propose } = show(fixturePlans.benchmark, KM_RUN);
    type('Length in km', '3,5');
    expect(preview().disabled).toBe(false);
    fireEvent.click(preview());
    expect(propose.mock.calls[0]?.[1]).toBe(`Shorten ${text.runName(session.nameId)} to 3.5 km`);
  });

  it('takes the least distance the hint gives', () => {
    // At least 3 km: 20 minutes at easy pace (2.929 km) up to whole 500 m steps
    const { propose } = show(fixturePlans.half205Hilly, '2026-12-17-run-1');
    expect(screen.getByText('Between 3 km and 7.9 km')).toBeTruthy();
    type('Length in km', '3');
    fireEvent.click(preview());
    expect(propose).toHaveBeenCalledOnce();
  });

  it.each([
    ['kilometres', fixturePlans.benchmark, render, 'Length in km', / and ([\d.]+) km$/],
    ['miles', milesPlan(), renderInMiles, 'Length in miles', / and ([\d.]+) mi$/],
    ['minutes', TIMED, render, 'Length in minutes', / and (\d+) min$/],
  ] as const)('takes the greatest length the hint gives in %s, for every run', (...given) => {
    const [, plan, render_, label, hint] = given;
    const runs = plan.weeks
      .flatMap((w) => w.sessions)
      .filter((s) => s.kind === 'run' && shortenLimits(plan, s.id, TODAY) !== undefined);
    expect(runs.length).toBeGreaterThan(10);
    for (const run of runs) {
      const { propose } = show(plan, run.id, render_);
      const most = hint.exec(screen.getByText(/^Between /).textContent.replaceAll('\u00a0', ' '));
      type(label, most?.[1] ?? '');
      fireEvent.click(preview());
      expect(screen.queryByRole('alert')).toBeNull();
      expect(propose).toHaveBeenCalledOnce();
      cleanup();
    }
  });

  it('takes the least distance the hint gives in miles', () => {
    // 2.5 mi is 4023.36 m, and the engine compares whole metres
    const plan = generatePlan({ ...fixturePlans.marathon315.request, unit: 'mi' });
    const run = plan.weeks
      .flatMap((w) => w.sessions)
      .find((s) => s.kind === 'run' && s.templateId === 'easy' && s.date >= TODAY);
    if (!run) throw new Error('expected an easy run');
    const { propose } = show(plan, run.id, renderInMiles);
    expect(screen.getByText(/^Between 2\.5 mi and [\d.]+ mi$/)).toBeTruthy();
    type('Length in miles', '2.5');
    fireEvent.click(preview());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(propose).toHaveBeenCalledOnce();
  });

  it('gives the range in the unit for a distance below the shortest, and proposes nothing', () => {
    const { propose } = show(milesPlan(), MILES_RUN, renderInMiles);
    type('Length in miles', '1.5');
    fireEvent.click(preview());
    expect(screen.getByRole('alert').textContent).toBe('Enter between 2\u00a0mi and 3.4\u00a0mi.');
    expectNoKm();
    expect(propose).not.toHaveBeenCalled();
  });

  it('shows the engine’s message and proposes nothing below the shortest length', () => {
    const { propose, onClose } = show(TIMED, TIMED_RUN);
    type('Length in minutes', '10');
    fireEvent.click(preview());
    expect(screen.getByRole('alert').textContent).toBe('Enter at least 15\u00a0minutes.');
    expect(propose).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('offers no Preview until a length is typed', () => {
    show(TIMED, TIMED_RUN);
    type('Length in minutes', '');
    expect(preview().disabled).toBe(true);
    type('Length in minutes', 'abc');
    expect(preview().disabled).toBe(true);
  });

  it('shows a plain message for an engine bug and keeps the plan', () => {
    vi.mocked(shortenSession).mockImplementationOnce(() => {
      throw new PlanInvariantError('dates', 3, 'out of order');
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { propose } = show(TIMED, TIMED_RUN);
    type('Length in minutes', '25');
    fireEvent.click(preview());
    expect(screen.getByRole('alert').textContent).toBe(
      "This change can't be applied. Your plan is unchanged.",
    );
    expect(console.error).toHaveBeenCalled();
    expect(propose).not.toHaveBeenCalled();
  });
});
