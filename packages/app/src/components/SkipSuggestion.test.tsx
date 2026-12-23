import { fireEvent, render, screen } from '@testing-library/react';
import {
  dismissSkipSuggestion,
  easeOff,
  goAway,
  logSession,
  skipSuggestion,
} from '@plansays/engine';
import type { IsoDate, Plan, SkipReason } from '@plansays/engine';
import { vi } from 'vitest';
import { proposing } from '../test/propose';
import { sessionsOn } from '../lib/dates';
import { fixturePlans } from '../test/plans';
import { SkipSuggestion } from './SkipSuggestion';

const benchmark = fixturePlans.benchmark;
// Week 3 runs: Mon 7, Tue 8, Thu 10, Sat 12 December
const THU = '2026-12-10';

const skipped = (reason: SkipReason, date: IsoDate = THU, today: IsoDate = THU): Plan => {
  const run = sessionsOn(benchmark, date).find((s) => s.kind === 'run');
  if (!run) throw new Error(`no run on ${date}`);
  return logSession(
    benchmark,
    { sessionId: run.id, date, status: 'skipped', skipReason: reason },
    today,
  );
};

const show = (plan: Plan, today: IsoDate = THU) => {
  const { propose, proposed } = proposing(plan, today);
  const onDismiss = vi.fn();
  const view = render(
    <SkipSuggestion plan={plan} today={today} propose={propose} onDismiss={onDismiss} />,
  );
  return { propose: proposed, onDismiss, ...view };
};

describe('SkipSuggestion', () => {
  it('renders nothing without a body-related skip', () => {
    const { container } = show(skipped('noTime'));
    expect(container.textContent).toBe('');
  });

  it('offers easing after a tired or sore skip and opens the sheet prefilled', () => {
    const plan = skipped('tiredOrSore');
    const { propose } = show(plan);
    expect(
      screen.getByText("You skipped today's continuous tempo because you were tired or sore."),
    ).toBeTruthy();
    expect(screen.getByText('Ease off for a few days?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ease off' }));
    expect(screen.getByRole('heading', { name: 'Not feeling 100%' })).toBeTruthy();
    expect((screen.getByLabelText('Starting') as HTMLInputElement).value).toBe('2026-12-11');
    expect(screen.getByRole('status').textContent).toBe('5');
    fireEvent.click(screen.getByRole('button', { name: 'Preview change' }));
    expect(propose).toHaveBeenCalledWith(
      easeOff(plan, { start: '2026-12-11', days: 5 }, THU),
      'Not feeling 100% · 5 days from 11 Dec',
    );
  });

  it('names the weekday of a skip before today', () => {
    show(skipped('tiredOrSore', '2026-12-08'));
    expect(
      screen.getByText(/^You skipped Tuesday's .* because you were tired or sore\.$/),
    ).toBeTruthy();
  });

  it('offers days off after an ill skip and opens Going away prefilled', () => {
    const plan = skipped('ill');
    const { propose } = show(plan);
    expect(screen.getByText('Take a few days off?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Take days off' }));
    expect(screen.getByRole('heading', { name: 'Going away' })).toBeTruthy();
    expect((screen.getByLabelText('From') as HTMLInputElement).value).toBe('2026-12-11');
    expect((screen.getByLabelText('To') as HTMLInputElement).value).toBe('2026-12-13');
    expect((screen.getByLabelText("No, it's a break") as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Preview change' }));
    expect(propose).toHaveBeenCalledWith(
      goAway(plan, { start: '2026-12-11', end: '2026-12-13', running: 'none' }, THU),
      'Going away 11–13 Dec',
    );
  });

  it('Not now saves the dismissal', () => {
    const plan = skipped('injured');
    const { onDismiss } = show(plan);
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(onDismiss).toHaveBeenCalledWith({ kind: 'skip' });
    expect(skipSuggestion(dismissSkipSuggestion(plan, THU), THU)).toBeUndefined();
  });
});
