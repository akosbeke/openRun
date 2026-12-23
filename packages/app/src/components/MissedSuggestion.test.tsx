import { fireEvent, render, screen } from '@testing-library/react';
import {
  dismissMissedSuggestion,
  easeBackIn,
  generatePlan,
  logSession,
  missedSuggestion,
} from '@plansays/engine';
import type { IsoDate, Plan } from '@plansays/engine';
import { vi } from 'vitest';
import { proposing } from '../test/propose';
import { FIXTURES } from '../lib/planSource';
import { fixturePlans } from '../test/plans';
import { MissedSuggestion } from './MissedSuggestion';

const benchmark = fixturePlans.benchmark;
const MON = '2026-12-14';

const doneUntil = (plan: Plan, last: IsoDate): Plan =>
  plan.weeks
    .flatMap((w) => w.sessions)
    .filter((s) => s.kind === 'run' && s.date <= last)
    .reduce(
      (p, s) =>
        logSession(
          p,
          { sessionId: s.id, date: s.date, status: 'done', where: 'outdoors', effort: 5 },
          s.date,
        ),
      plan,
    );

// Ran Mon 7 Dec, then missed Tue 8, Thu 10 and Sat 12 December
const missedThree = doneUntil(benchmark, '2026-12-07');

const show = (plan: Plan, today: IsoDate = MON, pendingIds: readonly string[] = []) => {
  const { propose, proposed } = proposing(plan, today, pendingIds);
  const onDismiss = vi.fn();
  const goTo = vi.fn();
  const view = render(
    <MissedSuggestion
      plan={plan}
      today={today}
      pendingIds={pendingIds}
      propose={propose}
      onDismiss={onDismiss}
      goTo={goTo}
    />,
  );
  return { propose: proposed, onDismiss, goTo, ...view };
};

describe('MissedSuggestion', () => {
  it('renders nothing without missed runs', () => {
    const { container } = show(doneUntil(benchmark, '2026-12-12'));
    expect(container.textContent).toBe('');
  });

  it('counts the missed runs since the first one', () => {
    show(missedThree);
    expect(screen.getByText("You've missed 3 runs since Tue 8 Dec.")).toBeTruthy();
    expect(screen.getByText('Ease back in?')).toBeTruthy();
  });

  it('names a missed full week', () => {
    const request = FIXTURES.find((f) => f.id === 'benchmark')?.request;
    if (!request) throw new Error('no benchmark fixture');
    const twice = generatePlan({
      ...request,
      runner: {
        ...request.runner,
        runsPerWeek: 2,
        availableDays: ['tue', 'sat'],
        longRunDay: 'sat',
      },
    });
    const plan = doneUntil(twice, '2026-12-05');
    expect(missedSuggestion(plan, MON)?.fullWeek).toBe(true);
    show(plan);
    expect(screen.getByText("You've missed a week of runs.")).toBeTruthy();
    expect(screen.getByText('Ease back in?')).toBeTruthy();
  });

  it('Ease back in previews the change', () => {
    const { propose } = show(missedThree);
    fireEvent.click(screen.getByRole('button', { name: 'Ease back in' }));
    expect(propose).toHaveBeenCalledWith(easeBackIn(missedThree, MON), 'Ease back in');
  });

  it('renders nothing when the last run still waits for its speeds', () => {
    const { container } = show(missedThree, MON, ['2026-12-12-run-1']);
    expect(container.textContent).toBe('');
  });

  it('I ran them opens the day of the first missed run', () => {
    const { goTo } = show(missedThree);
    fireEvent.click(screen.getByRole('button', { name: 'I ran them' }));
    expect(goTo).toHaveBeenCalledWith('2026-12-08');
  });

  it('Not now saves the dismissal', () => {
    const { onDismiss } = show(missedThree);
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(onDismiss).toHaveBeenCalledWith({ kind: 'missed' });
    expect(missedSuggestion(dismissMissedSuggestion(missedThree, MON), MON)).toBeUndefined();
  });
});
