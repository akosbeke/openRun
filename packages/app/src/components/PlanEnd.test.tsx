import { textFor } from '@plansays/text';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { followOn, generatePlan, logSession } from '@plansays/engine';
import type { Plan, Reason, RunSession } from '@plansays/engine';
import type { ComponentProps } from 'react';
import { vi } from 'vitest';
import type { ArchivedPlan } from '@plansays/training';
import { toHash } from '../lib/route';
import { expectNoKm, renderInMiles } from '../test/miles';
import { fixturePlans, raceChain } from '../test/plans';
import { PlanDetails, YourPlans } from './PlanEnd';

const text = textFor('en');

const { benchmark, runWalkFirstTimer, baseOpenEnded } = fixturePlans;
const { race, recovery } = raceChain();
const DATE = '2027-01-10';

const yourPlans = (plan: Plan, more: Partial<ComponentProps<typeof YourPlans>> = {}) => (
  <YourPlans
    plan={plan}
    date={DATE}
    chain={{}}
    archive={{ entries: [], dropped: 0, indexReadable: true }}
    onNewPlan={vi.fn()}
    onLineUp={vi.fn()}
    onRemoveLined={vi.fn()}
    {...more}
  />
);

const show = (...args: Parameters<typeof yourPlans>) => render(yourPlans(...args));

const region = (name: string) => screen.getByRole('region', { name });

const archivedPlan = (id: string, plan: Plan, more: Partial<ArchivedPlan> = {}): ArchivedPlan => ({
  id,
  plan,
  history: [],
  outcome: 'completed',
  archivedAt: '2027-01-27T10:00:00.000Z',
  ...more,
});

const archiveOf = (...entries: ArchivedPlan[]) => ({ entries, dropped: 0, indexReadable: true });

describe('YourPlans next plan', () => {
  it('opens the plan that follows from a row under Next plan', () => {
    show(race, { chain: { next: { plan: recovery, lined: false, id: 'n1' } } });
    const next = within(region('Next plan')).getByRole('link', { name: 'Recovery, 1 week' });
    expect(next.getAttribute('href')).toBe(toHash({ name: 'next' }, DATE));
  });

  it('says easy running follows when nothing is lined up', () => {
    const base = generatePlan(followOn(recovery));
    show(recovery, { chain: { next: { plan: base, lined: false, id: 'n1' } } });
    expect(screen.getByRole('link', { name: 'Easy running until you pick a goal' })).toBeTruthy();
  });

  it('names a lined-up plan and its start once', () => {
    show(recovery, {
      chain: {
        next: { plan: runWalkFirstTimer, lined: true, id: 'n1' },
        lined: runWalkFirstTimer.request,
      },
    });
    expect(screen.getByRole('link', { name: 'Run/walk plan, starts 14 Dec' })).toBeTruthy();
    expect(screen.getAllByText(/Run\/walk plan/)).toHaveLength(1);
  });

  it('a lined-up plan behind a race plan shows the start after the recovery', () => {
    show(race, {
      chain: {
        next: { plan: recovery, lined: false, id: 'n1' },
        lined: { ...runWalkFirstTimer.request, startDate: '2027-03-01' },
      },
    });
    const next = within(region('Next plan'));
    expect(next.getByRole('link', { name: 'Recovery, 1 week' })).toBeTruthy();
    expect(next.getByText('Run/walk plan, starts 1 Feb')).toBeTruthy();
  });

  it('a follower that could not be built shows the reason, and the plan can be changed', () => {
    show(recovery, {
      chain: {
        nextError: { code: 'plan-too-short', params: { minWeeks: 4, availableWeeks: 1 } },
        lined: runWalkFirstTimer.request,
      },
    });
    const next = within(region('Next plan'));
    expect(next.getByRole('status').textContent).toBe(
      "Your next plan couldn't be built. This race needs at least 4 weeks of training, and only 1 fits before it.",
    );
    expect(next.getByText(/^Run\/walk plan, starts /)).toBeTruthy();
    expect(next.queryByRole('link')).toBeNull();
    expect(next.getByRole('button', { name: 'Change' })).toBeTruthy();
  });

  it('a race too far away for a follower names the earliest start', () => {
    show(recovery, {
      chain: { nextError: { code: 'plan-too-long', params: { start: '2026-12-21' } } },
    });
    expect(screen.getByRole('status').textContent).toBe(
      "Your next plan couldn't be built. The race is too far away. The earliest start that makes sense is Mon 21 Dec 2026.",
    );
  });

  it('a base that could not be extended says so', () => {
    show(baseOpenEnded, { chain: { extendError: { code: 'no-layout', params: { runs: 4 } } } });
    expect(screen.getByRole('status').textContent).toMatch(/^Your plan couldn't be extended\. ./);
  });

  it('a reason the app has no words for is left out', () => {
    show(recovery, { chain: { nextError: { code: 'general' } } });
    expect(screen.getByText("Your next plan couldn't be built.")).toBeTruthy();
    cleanup();
    show(baseOpenEnded, { chain: { extendError: { code: 'general' } } });
    expect(screen.getByText("Your plan couldn't be extended.")).toBeTruthy();
  });

  it('sets up a next plan when none is lined up', () => {
    const onLineUp = vi.fn();
    show(baseOpenEnded, { onLineUp });
    const next = within(region('Next plan'));
    expect(next.queryByRole('link')).toBeNull();
    expect(next.queryByRole('button', { name: 'Change' })).toBeNull();
    expect(next.queryByRole('button', { name: 'Remove' })).toBeNull();
    fireEvent.click(next.getByRole('button', { name: 'Set up next plan' }));
    expect(onLineUp).toHaveBeenCalledOnce();
  });

  it('changes or removes the lined-up plan', () => {
    const onLineUp = vi.fn();
    const onRemoveLined = vi.fn();
    show(race, {
      onLineUp,
      onRemoveLined,
      chain: {
        next: { plan: recovery, lined: false, id: 'n1' },
        lined: { ...runWalkFirstTimer.request, startDate: '2027-02-01' },
      },
    });
    expect(screen.queryByRole('button', { name: 'Set up next plan' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    expect(onLineUp).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(onRemoveLined).toHaveBeenCalledOnce();
  });
});

describe('YourPlans past plans', () => {
  it('lists each with its dates, outcome, distance and race time', () => {
    const runs = race.weeks
      .flatMap((w) => w.sessions)
      .filter((s): s is RunSession => s.kind === 'run');
    const [first, second, third] = runs;
    if (!first || !second || !third) throw new Error('expected runs');
    const done = (plan: Plan, s: RunSession) =>
      logSession(plan, { sessionId: s.id, date: s.date, status: 'done' }, s.date);
    const logged = logSession(
      done(done(race, first), second),
      { sessionId: third.id, date: third.date, status: 'skipped', skipReason: 'noTime' },
      third.date,
    );
    const plannedM = runs.reduce((sum, s) => sum + (s.estimatedDistanceM ?? 0), 0);
    show(baseOpenEnded, {
      archive: archiveOf(
        archivedPlan('a2', recovery, { outcome: 'abandoned' }),
        archivedPlan('a1', logged, {
          raceResult: { distanceM: 10000, timeS: 2980, date: '2027-01-24' },
        }),
      ),
    });
    const rows = within(region('Past plans')).getAllByRole('link');
    expect(rows.map((r) => r.getAttribute('href'))).toEqual([
      toHash({ name: 'past', id: 'a2' }, DATE),
      toHash({ name: 'past', id: 'a1' }, DATE),
    ]);
    const [abandoned, completed] = rows;
    expect(abandoned?.textContent).toMatch(/^Recovery plan .* · Abandoned · /);
    expect(completed?.textContent?.trim()).toBe(
      `10\u00a0km race 23 Nov–24 Jan · Completed · 19\u00a0km of ${text.format.unbroken.distance(plannedM, 'km')} · Race ${text.format.raceTime(2980)}`,
    );
  });

  it('a plan timed by minutes shows no km', () => {
    show(baseOpenEnded, { archive: archiveOf(archivedPlan('a1', runWalkFirstTimer)) });
    const row = within(region('Past plans')).getByRole('link');
    expect(row.textContent).toContain('Completed');
    expect(row.textContent).not.toContain('km');
  });

  it('says when some of them or their list could not be read', () => {
    const { rerender } = show(baseOpenEnded, {
      archive: { ...archiveOf(archivedPlan('a1', runWalkFirstTimer)), dropped: 1 },
    });
    const past = () => within(region('Past plans'));
    expect(past().getByRole('status').textContent).toBe("Some past plans couldn't be read.");
    expect(past().getAllByRole('link')).toHaveLength(1);
    rerender(
      yourPlans(baseOpenEnded, { archive: { entries: [], dropped: 0, indexReadable: false } }),
    );
    expect(past().getByRole('status').textContent).toBe("Past plans couldn't be read.");
  });

  it('are left out before any plan is archived', () => {
    show(baseOpenEnded);
    expect(screen.queryByRole('region', { name: 'Past plans' })).toBeNull();
  });
});

describe('YourPlans', () => {
  it('starts a new plan and opens the picker', () => {
    const onNewPlan = vi.fn();
    show(benchmark, { onNewPlan });
    const plans = within(region('Your plans'));
    fireEvent.click(plans.getByRole('button', { name: 'New plan' }));
    expect(onNewPlan).toHaveBeenCalledOnce();
    expect(plans.getByRole('link', { name: 'Plans' }).getAttribute('href')).toBe(
      toHash({ name: 'plans' }, DATE),
    );
  });

  it('shows past plans in miles', () => {
    renderInMiles(yourPlans(benchmark, { archive: archiveOf(archivedPlan('a1', benchmark)) }));
    expect(within(region('Past plans')).getByRole('link').textContent?.trim()).toMatch(
      /^10K race .* · 0\u00a0mi of \d+(\.\d)?\u00a0mi$/,
    );
    expectNoKm();
  });
});

describe('PlanDetails', () => {
  it('shows the VDOT, the pace zones and the heart rate zones of a paced plan', () => {
    render(<PlanDetails plan={benchmark} />);
    expect(within(region('Plan details')).getByText(/^VDOT \d+\.\d$/)).toBeTruthy();
    const paces = within(region('Pace zones')).getByRole('table', { name: 'Pace zones' });
    expect(within(paces).getByText(/^no faster than \d+:\d\d \/km$/)).toBeTruthy();
    expect(within(paces).getAllByRole('row')).toHaveLength(5);
    const hr = within(region('Heart rate zones')).getByRole('table', { name: 'Heart rate zones' });
    expect(within(hr).getAllByText(/^\d+–\d+ bpm$/)).toHaveLength(5);
  });

  it('lists the warnings', () => {
    render(<PlanDetails plan={benchmark} />);
    const details = within(region('Plan details'));
    expect(details.getByRole('heading', { name: 'Warnings' })).toBeTruthy();
    expect(details.getByText(/^Weekly volume stops growing/)).toBeTruthy();
  });

  it('shows a warning that repeats by week as one line', () => {
    const week = (w: number): Reason => ({ code: 'TIME_TRIAL_SKIPPED', params: { week: w } });
    render(<PlanDetails plan={{ ...benchmark, warnings: [week(2), week(3), week(4)] }} />);
    const details = within(region('Plan details'));
    expect(details.getAllByText(/^Weeks 2–4 are too small for a 5K time trial/)).toHaveLength(1);
    expect(details.queryByText(/^Week 2 /)).toBeNull();
  });

  it('says a plan without paces goes by effort', () => {
    render(<PlanDetails plan={{ ...runWalkFirstTimer, warnings: [] }} />);
    expect(screen.getByText('Paces by effort')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Pace zones' })).toBeNull();
    expect(screen.queryByText('Warnings')).toBeNull();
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
