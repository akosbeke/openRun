import { fireEvent, render, screen, within } from '@testing-library/react';
import { generatePlan, moveDays, moveSession, recalibrate } from '@plansays/engine';
import { textFor } from '@plansays/text';
import type { Proposal, Reason, Session } from '@plansays/engine';
import { afterEach, vi } from 'vitest';
import { raceSession } from '../lib/dates';
import { FIXTURES } from '../lib/planSource';
import { expectNoKm, renderInMiles } from '../test/miles';
import { customRacePlan, fixturePlans } from '../test/plans';
import { ChangePreview } from './ChangePreview';

const text = textFor('en');
const explain = text.reason;

const tapHaptic = vi.hoisted(() => vi.fn());
vi.mock('../lib/haptics', () => ({ tapHaptic }));
afterEach(() => tapHaptic.mockReset());

const rowText = (s: Session) => ({
  name: text.sessionName(s, 'km'),
  size: text.plan.session.size(s, 'km'),
});

const { benchmark, runWalkFirstTimer } = fixturePlans;

// Thursday 31 Dec (800 m intervals + leg day) swaps with Saturday 2 Jan (easy run)
const swap = () => moveSession(benchmark, '2026-12-31-run-1', '2027-01-02');

const show = (proposal: Proposal, onApply = vi.fn(), onCancel = vi.fn()) =>
  render(
    <ChangePreview
      proposal={proposal}
      label="Move 800 m intervals to Saturday"
      onApply={onApply}
      onCancel={onCancel}
    />,
  );

it('asks to make an outdated change again instead of offering Apply', () => {
  render(
    <ChangePreview
      proposal={moveSession(benchmark, '2026-12-30-strength-1', '2026-12-31')}
      label="Move leg day"
      outdated
      onApply={vi.fn()}
      onCancel={vi.fn()}
    />,
  );
  expect(screen.getByRole('alert').textContent).toBe(
    'Your runs or your plan changed while this was open. Close it and make the change again.',
  );
  expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
});

const rows = () => screen.getAllByRole('listitem');

describe('ChangePreview', () => {
  it('shows the label and the week it changes', () => {
    show(swap());
    expect(screen.getByText('Week 6')).toBeTruthy();
    expect(
      screen.getByRole('heading', { name: 'Move 800\u00a0m intervals to Saturday' }),
    ).toBeTruthy();
  });

  it('lists only changed days, before and after', () => {
    const proposal = swap();
    show(proposal);
    expect(rows()).toHaveLength(proposal.diff.days.length);
    const [thu, sat] = proposal.diff.days;
    if (!thu || !sat) throw new Error('expected two changed days');
    const thuRow = rows()[0];
    if (!thuRow) throw new Error('expected a row');
    expect(within(thuRow).getByText('Thu 31')).toBeTruthy();
    const [intervals, legs] = thu.before.map(rowText);
    if (!intervals || !legs) throw new Error('expected a run and a strength session');
    expect(within(thuRow).getByText(`${intervals.name} + ${legs.name}`)).toBeTruthy();
    expect(within(thuRow).getByText(`${intervals.size} · ${legs.size}`)).toBeTruthy();
    const easy = thu.after.map(rowText);
    expect(within(thuRow).getByText(easy.map((t) => t.name).join(' + '))).toBeTruthy();
    expect(within(rows()[1] as HTMLElement).getByText('Sat 2')).toBeTruthy();
  });

  it('groups a change on week 1 Monday under week 1 when a lead-in week starts mid-week', () => {
    const request = FIXTURES.find((f) => f.id === 'marathon315')?.request;
    if (!request) throw new Error('no marathon fixture');
    const plan = generatePlan({ ...request, startDate: '2026-12-09' });
    show(moveSession(plan, '2026-12-14-run-1', '2026-12-19'));
    expect(screen.getByText('Week 1')).toBeTruthy();
  });

  it('says between the two sides of a day that one becomes the other', () => {
    show(moveSession(benchmark, '2027-01-02-run-1', '2027-01-01'));
    expect(rows()[0]?.textContent).toMatch(/^Fri 1Rest→becomes.*Easy run/);
  });

  it('says Rest for a day with no sessions', () => {
    const proposal = moveSession(benchmark, '2027-01-02-run-1', '2027-01-01');
    show(proposal);
    expect(within(rows()[0] as HTMLElement).getByText('Rest')).toBeTruthy();
  });

  it('a change over several weeks shows two weeks and collapses the rest', () => {
    const notBefore = benchmark.weeks[3]?.startDate;
    if (!notBefore) throw new Error('expected a fourth week');
    const proposal = recalibrate(
      benchmark,
      { distanceM: 10000, timeS: 2910, date: notBefore },
      notBefore,
    );
    show(proposal);
    expect(screen.getByText('Weeks 5–9')).toBeTruthy();
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'Week 5',
      'Week 6',
    ]);
    fireEvent.click(screen.getByRole('button', { name: '3 more weeks changed' }));
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(5);
    expect(rows()).toHaveLength(proposal.diff.days.length);
    expect(screen.queryByRole('button', { name: /more weeks? changed/ })).toBeNull();
  });

  describe('totals', () => {
    // Monday's long run to the Sunday before
    const across = (plan = benchmark) => moveSession(plan, '2026-12-14-run-1', '2026-12-13');
    const totals = () => document.querySelector<HTMLElement>('.preview-totals');
    const lines = () =>
      within(totals() as HTMLElement)
        .getAllByRole('listitem')
        .map((li) => [
          li.querySelector('[aria-hidden]')?.textContent,
          li.querySelector('.visually-hidden')?.textContent,
        ]);

    it('shows both weeks’ totals for a move across weeks', () => {
      show(across());
      expect(lines()).toEqual([
        ['Week 336.9 → 44.4\u00a0km', 'Week 3: from 36.9 to 44.4\u00a0km'],
        ['Week 426.6 → 19.1\u00a0km', 'Week 4: from 26.6 to 19.1\u00a0km'],
      ]);
    });

    it('stand between the days and the warnings', () => {
      const { warnings: hardDays } = moveSession(benchmark, '2026-12-30-strength-1', '2026-12-31');
      show({ ...across(), warnings: hardDays });
      const after = (a: Element, b: Element) =>
        (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
      const days = screen.getByRole('list', { name: 'Week 4 changes' });
      expect(after(days, totals() as HTMLElement)).toBe(true);
      const warnings = screen.getByRole('group', { name: 'Warnings' });
      expect(after(totals() as HTMLElement, warnings)).toBe(true);
    });

    it('are in time for a plan by time', () => {
      const run = runWalkFirstTimer.weeks[1]?.sessions.find((s) => s.kind === 'run');
      const day = run && moveDays(runWalkFirstTimer, run.id)[0];
      if (!run || day === undefined) throw new Error('expected a run that can move back');
      show(moveSession(runWalkFirstTimer, run.id, day));
      expect(lines()[0]?.[1]).toMatch(
        /^Week 1: from 1\u00a0h 46\u00a0min to \d\u00a0h \d\d\u00a0min$/,
      );
    });

    it('do not show for a move within a week', () => {
      show(swap());
      expect(totals()).toBeNull();
    });

    it('do not show when only strength moves, as no total changes', () => {
      const strength = benchmark.weeks[3]?.sessions.find((s) => s.kind === 'strength');
      if (!strength) throw new Error('expected strength in week 4');
      show(moveSession(benchmark, strength.id, '2026-12-13'));
      expect(screen.getByText('Weeks 3–4')).toBeTruthy();
      expect(totals()).toBeNull();
    });
  });

  it('warnings show as sentences in a block of their own', () => {
    const proposal = moveSession(benchmark, '2026-12-30-strength-1', '2026-12-31');
    const [warning] = proposal.warnings;
    if (!warning) throw new Error('expected a warning');
    show(proposal);
    const warnings = screen.getByRole('group', { name: 'Warnings' });
    expect(within(warnings).getByText(explain(warning, 'km'))).toBeTruthy();
  });

  it('has no block for warnings when there are none', () => {
    show({ ...swap(), warnings: [] });
    expect(screen.queryByRole('group', { name: 'Warnings' })).toBeNull();
  });

  describe('after easing back in late', () => {
    const late = (goal: boolean): Reason => ({
      code: 'REALIGN_LATE',
      params: { daysOff: 20, goal },
    });
    const withWarning = (goal: boolean) => ({ ...swap(), warnings: [late(goal)] });
    const change = { name: 'Change goal time' };
    const showLate = (goal: boolean, onChangeGoalTime = vi.fn()) =>
      render(
        <ChangePreview
          proposal={withWarning(goal)}
          label="Ease back in"
          onApply={vi.fn()}
          onCancel={vi.fn()}
          onChangeGoalTime={onChangeGoalTime}
        />,
      );

    it('links the warning to Change goal time when the plan has a goal', () => {
      const onChangeGoalTime = vi.fn();
      showLate(true, onChangeGoalTime);
      expect(screen.getByText(explain(late(true), 'km'))).toBeTruthy();
      fireEvent.click(screen.getByRole('button', change));
      expect(onChangeGoalTime).toHaveBeenCalledOnce();
    });

    it('offers no link when the plan has no goal', () => {
      showLate(false);
      expect(screen.getByText(explain(late(false), 'km'))).toBeTruthy();
      expect(screen.queryByRole('button', change)).toBeNull();
    });

    it('offers no link without a handler', () => {
      show(withWarning(true));
      expect(screen.getByText(explain(late(true), 'km'))).toBeTruthy();
      expect(screen.queryByRole('button', change)).toBeNull();
    });

    it('offers no link for other warnings', () => {
      render(
        <ChangePreview
          proposal={moveSession(benchmark, '2026-12-30-strength-1', '2026-12-31')}
          label="Move leg day"
          onApply={vi.fn()}
          onCancel={vi.fn()}
          onChangeGoalTime={vi.fn()}
        />,
      );
      expect(screen.queryByRole('button', change)).toBeNull();
    });
  });

  it('an empty change offers only Cancel', () => {
    show({ proposed: benchmark, diff: { days: [] }, warnings: [] });
    expect(screen.queryByText(/^Weeks? \d/)).toBeNull();
    expect(screen.getByText('Nothing changes.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(screen.queryByText(/dropping it loses nothing/)).toBeNull();
  });

  it('a re-checked change that no longer changes anything says dropping it loses nothing', () => {
    render(
      <ChangePreview
        proposal={{ proposed: benchmark, diff: { days: [] }, warnings: [] }}
        label="Move leg day"
        onApply={vi.fn()}
        onCancel={vi.fn()}
        recheck={{ behind: 0, busy: false, onDrop: vi.fn() }}
      />,
    );
    expect(
      screen.getByText('It no longer changes anything, so dropping it loses nothing.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Drop it' })).toBeTruthy();
  });

  it('Apply and Cancel call their handlers', () => {
    const onApply = vi.fn();
    const onCancel = vi.fn();
    show(swap(), onApply, onCancel);
    expect(
      screen.getByText('Applied changes go to Plan › History, where you can undo them.'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(onApply).toHaveBeenCalledOnce();
    expect(tapHaptic).toHaveBeenCalledOnce();
    expect(onCancel).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('opens as a dialog that Escape cancels', () => {
    const onCancel = vi.fn();
    show(swap(), vi.fn(), onCancel);
    expect(screen.getByRole('dialog', { name: 'Proposed change' })).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledOnce();
  });
});

describe('ChangePreview in miles', () => {
  it('shows sizes and warnings in miles', () => {
    const proposal: Proposal = {
      ...swap(),
      warnings: [
        { code: 'START_VOLUME_RAISED', params: { fromKm: 16.09344, toKm: 32.18688, stated: true } },
      ],
    };
    renderInMiles(
      <ChangePreview proposal={proposal} label="Move" onApply={vi.fn()} onCancel={vi.fn()} />,
    );
    expect(screen.getAllByText(/\d mi\b/).length).toBeGreaterThan(1);
    expect(
      screen.getByText(/starts at about 20 mi a week instead of the 10 mi you gave/),
    ).toBeTruthy();
    expectNoKm();
  });

  it('names an unnamed race of another length on both sides', () => {
    const plan = customRacePlan();
    const race = raceSession(plan);
    if (!race) throw new Error('expected a race');
    const proposal: Proposal = {
      ...swap(),
      proposed: plan,
      diff: { ...swap().diff, days: [{ date: race.date, before: [race], after: [race] }] },
    };
    renderInMiles(
      <ChangePreview proposal={proposal} label="Move" onApply={vi.fn()} onCancel={vi.fn()} />,
    );
    expect(screen.getAllByText('9.3 mi race')).toHaveLength(2);
    expectNoKm();
  });
});
