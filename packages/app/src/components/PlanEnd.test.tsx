import { textFor } from '@plansays/text';
import { render, screen, within } from '@testing-library/react';
import { followOn, generatePlan } from '@plansays/engine';
import type { Reason } from '@plansays/engine';
import type { ArchiveList } from '../lib/archiveStore';
import { expectNoKm, renderInMiles } from '../test/miles';
import { fixturePlans, raceChain } from '../test/plans';
import { PlanDetails, plansSummary } from './PlanEnd';
import type { Chain } from './PlanEnd';

const text = textFor('en');

const { benchmark, runWalkFirstTimer } = fixturePlans;
const { recovery } = raceChain();

const region = (name: string) => screen.getByRole('region', { name });

describe('plansSummary', () => {
  const summary = (chain: Chain, unread: Partial<ArchiveList> = {}) =>
    plansSummary(chain, { entries: [], dropped: 0, indexReadable: true, ...unread }, 'km', text);
  const next = { plan: recovery, lined: false, id: 'n1' };

  it('names the next plan', () => {
    expect(summary({ next })).toBe('Next: Recovery, 1 week');
    expect(summary({ next: { ...next, plan: generatePlan(followOn(recovery)) } })).toBe(
      'Next: easy running until you pick a goal',
    );
    expect(summary({ next: { ...next, plan: runWalkFirstTimer, lined: true } })).toBe(
      'Next: Run/walk plan, starts 14 Dec',
    );
  });

  it('says first why the next plan could not be built, or this one extended', () => {
    const error = { code: 'plan-too-short', params: { minWeeks: 4, availableWeeks: 1 } } as const;
    expect(summary({ nextError: error, lined: runWalkFirstTimer.request })).toBe(
      "Your next plan couldn't be built. This race needs at least 4 weeks of training, and only 1 fits before it.",
    );
    expect(summary({ next, extendError: { code: 'general' } })).toBe(
      "Your plan couldn't be extended.",
    );
  });

  it('says that past plans could not be read, after what is wrong with the next one', () => {
    expect(summary({ next }, { dropped: 1 })).toBe("Some past plans couldn't be read.");
    expect(summary({}, { indexReadable: false })).toBe("Past plans couldn't be read.");
    expect(summary({ nextError: { code: 'general' } }, { dropped: 1 })).toBe(
      "Your next plan couldn't be built.",
    );
    expect(summary({ next, extendError: { code: 'general' } }, { indexReadable: false })).toBe(
      "Your plan couldn't be extended.",
    );
  });

  it('says what the page holds when nothing follows', () => {
    expect(summary({})).toBe('Past and next plans');
  });
});

describe('PlanDetails', () => {
  it('shows the VDOT, the pace zones and the heart rate zones of a paced plan', () => {
    render(<PlanDetails plan={benchmark} />);
    expect(
      within(region('Notes on your plan')).getByText(/^Your paces come from a VDOT of \d+\.\d\.$/),
    ).toBeTruthy();
    const paces = within(region('Pace zones')).getByRole('table', { name: 'Pace zones' });
    expect(within(paces).getByText(/^no faster than \d+:\d\d \/km$/)).toBeTruthy();
    expect(within(paces).getAllByRole('row')).toHaveLength(5);
    const hr = within(region('Heart rate zones')).getByRole('table', { name: 'Heart rate zones' });
    expect(within(hr).getAllByText(/^\d+–\d+ bpm$/)).toHaveLength(5);
  });

  it('lists the warnings before the VDOT', () => {
    render(<PlanDetails plan={benchmark} />);
    const notes = region('Notes on your plan');
    const warning = within(notes).getByText(/^Weekly volume stops growing/);
    const vdot = within(notes).getByText(/^Your paces come from/);
    expect(warning.compareDocumentPosition(vdot)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('says that a VDOT is estimated', () => {
    const { profile } = benchmark;
    render(
      <PlanDetails
        plan={{ ...benchmark, profile: { ...profile, vdot: 38.3, vdotEstimated: true } }}
      />,
    );
    expect(screen.getByText('Your paces come from a VDOT of 38.3 (estimated).')).toBeTruthy();
  });

  it('shows a warning that repeats by week as one line', () => {
    const week = (w: number): Reason => ({ code: 'TIME_TRIAL_SKIPPED', params: { week: w } });
    render(<PlanDetails plan={{ ...benchmark, warnings: [week(2), week(3), week(4)] }} />);
    const details = within(region('Notes on your plan'));
    expect(details.getAllByText(/^Weeks 2–4 are too small for a 5K time trial/)).toHaveLength(1);
    expect(details.queryByText(/^Week 2 /)).toBeNull();
  });

  it('says a plan without paces goes by effort', () => {
    render(<PlanDetails plan={{ ...runWalkFirstTimer, warnings: [] }} />);
    expect(screen.getByText('Your sessions go by effort, not by pace.')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Pace zones' })).toBeNull();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('shows paces and warnings in miles', () => {
    renderInMiles(
      <PlanDetails
        plan={{
          ...benchmark,
          warnings: [
            {
              code: 'START_VOLUME_RAISED',
              params: { fromKm: 16.09344, toKm: 32.18688, stated: true },
            },
          ],
        }}
      />,
    );
    const zones = within(screen.getByRole('table', { name: 'Pace zones' }));
    expect(zones.getAllByRole('cell').every((c) => /\s\/mi$/.test(c.textContent ?? ''))).toBe(true);
    expect(screen.getByText(/starts at about 20 mi a week/)).toBeTruthy();
    expectNoKm();
  });
});
