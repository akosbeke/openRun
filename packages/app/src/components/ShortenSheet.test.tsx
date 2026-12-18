import { fireEvent, render, screen } from '@testing-library/react';
import { PlanInvariantError, shortenSession } from '@openrun/engine';
import type { Plan, Proposal } from '@openrun/engine';
import { vi } from 'vitest';
import { findSession } from '../lib/dates';
import { expectNoKm, renderInMiles } from '../test/miles';
import { fixturePlans, milesPlan } from '../test/plans';
import { ShortenSheet } from './ShortenSheet';

// An engine bug cannot be reached with a valid plan, so the operation is made to throw one
vi.mock('@openrun/engine', async (importOriginal) => {
  const engine = await importOriginal<typeof import('@openrun/engine')>();
  return { ...engine, shortenSession: vi.fn(engine.shortenSession) };
});

const TODAY = '2026-12-11';
// Planned by time: a long run of 55 minutes, at least 15
const TIMED = fixturePlans.firstMarathonInjury;
const TIMED_RUN = '2026-12-20-run-1';
// Planned by distance: an easy run of 3.5 mi
const MILES_RUN = '2026-12-15-run-1';

const show = (plan: Plan, id: string, render_ = render) => {
  const session = findSession(plan, id);
  if (session?.kind !== 'run') throw new Error(`expected a run ${id}`);
  const propose = vi.fn<(proposal: Proposal, label: string) => void>();
  const onClose = vi.fn();
  render_(
    <ShortenSheet
      plan={plan}
      session={session}
      today={TODAY}
      propose={propose}
      onClose={onClose}
    />,
  );
  return { session, propose, onClose };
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
    expect(screen.getByText('Between 15 min and 55 min')).toBeTruthy();
    type('Length in minutes', '40');
    fireEvent.click(preview());
    expect(propose).toHaveBeenCalledOnce();
    expect(propose.mock.calls[0]?.[1]).toBe(`Shorten ${session.name} to 40 min`);
    expect(Math.abs(proposed(propose, TIMED_RUN).estimatedDurationS - 40 * 60)).toBeLessThan(120);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('shortens a run of a plan by distance in miles', () => {
    const { session, propose } = show(milesPlan(), MILES_RUN, renderInMiles);
    expect(input('Length in miles').value).toBe('3.5');
    expect(screen.getByText(/^Between [\d.]+ mi and 3\.5 mi$/)).toBeTruthy();
    expectNoKm();
    type('Length in miles', '3');
    fireEvent.click(preview());
    expect(propose.mock.calls[0]?.[1]).toBe(`Shorten ${session.name} to 3 mi`);
    expect(Math.abs((proposed(propose, MILES_RUN).estimatedDistanceM ?? 0) - 4828)).toBeLessThan(
      200,
    );
  });

  it('shows the engine’s message and proposes nothing below the shortest length', () => {
    const { propose, onClose } = show(TIMED, TIMED_RUN);
    type('Length in minutes', '10');
    fireEvent.click(preview());
    expect(screen.getByRole('alert').textContent).toBe('Target must be at least 15 minutes.');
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
      throw new PlanInvariantError('broken');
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
