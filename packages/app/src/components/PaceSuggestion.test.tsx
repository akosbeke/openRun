import { fireEvent, render, screen } from '@testing-library/react';
import { dismissPaceSuggestion, paceCheck, recalibrate } from '@plansays/engine';
import type { Plan } from '@plansays/engine';
import { vi } from 'vitest';
import { proposing } from '../test/propose';
import { toHash } from '../lib/route';
import { fixturePlans, withTreadmillLogs } from '../test/plans';
import { PaceSuggestion } from './PaceSuggestion';

const benchmark = fixturePlans.benchmark;

const show = (plan: Plan, today: string) => {
  const { propose, proposed } = proposing(plan, today);
  const onDismiss = vi.fn();
  const view = render(
    <PaceSuggestion
      plan={plan}
      today={today}
      pendingIds={[]}
      date={today}
      propose={propose}
      onDismiss={onDismiss}
    />,
  );
  return { propose: proposed, onDismiss, ...view };
};

const suggestionOf = (plan: Plan, today: string) => {
  const s = paceCheck(plan, today)?.suggestion;
  if (!s) throw new Error('expected a suggestion');
  return s;
};

describe('PaceSuggestion', () => {
  it('shows the suggestion with its VDOT', () => {
    const { plan, today } = withTreadmillLogs(benchmark, [4, 4, 6]);
    const s = suggestionOf(plan, today);
    show(plan, today);
    expect(
      screen.getByText(
        `Your last sessions look easier than planned. Update paces to VDOT ${s.toVdot.toFixed(1)}?`,
      ),
    ).toBeTruthy();
  });

  it('says harder than planned when the suggestion is down', () => {
    const { plan, today } = withTreadmillLogs(benchmark, [10, 6, 10]);
    const s = suggestionOf(plan, today);
    expect(s.direction).toBe('down');
    show(plan, today);
    expect(
      screen.getByText(
        `Your last sessions look harder than planned. Update paces to VDOT ${s.toVdot.toFixed(1)}?`,
      ),
    ).toBeTruthy();
  });

  it('Review opens the change preview of the recalibration', () => {
    const { plan, today } = withTreadmillLogs(benchmark, [4, 4, 6]);
    const { propose } = show(plan, today);
    fireEvent.click(screen.getByRole('button', { name: 'Review' }));
    expect(propose).toHaveBeenCalledWith(
      recalibrate(plan, suggestionOf(plan, today).result, today),
      'Update paces from training',
    );
  });

  it('Not now hides the card and saves the dismissal', () => {
    const { plan, today } = withTreadmillLogs(benchmark, [4, 4, 6]);
    const { onDismiss, rerender } = show(plan, today);
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledWith({ kind: 'pace' });
    const saved = dismissPaceSuggestion(plan, today);
    expect(saved.paceDismissed).toBeDefined();
    rerender(
      <PaceSuggestion
        plan={saved}
        today={today}
        pendingIds={[]}
        date={today}
        propose={vi.fn()}
        onDismiss={onDismiss}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Not now' })).toBeNull();
  });

  it('Why links to the insights page', () => {
    const { plan, today } = withTreadmillLogs(benchmark, [4, 4, 6]);
    show(plan, today);
    expect(screen.getByRole('link', { name: 'Why' }).getAttribute('href')).toBe(
      toHash({ name: 'insights' }, today),
    );
  });

  it('no card without a suggestion', () => {
    const { plan, today } = withTreadmillLogs(benchmark, [6, 6, 6]);
    const { container } = show(plan, today);
    expect(container.textContent).toBe('');
  });

  it('no card when no plan week is left to recalibrate', () => {
    const { plan } = withTreadmillLogs(benchmark, [4, 4, 6]);
    const last = plan.weeks.at(-1)?.sessions.at(-1)?.date;
    if (!last) throw new Error('expected a last session');
    expect(paceCheck(plan, last)?.suggestion).toBeDefined();
    const { container } = show(plan, last);
    expect(container.textContent).toBe('');
  });
});
