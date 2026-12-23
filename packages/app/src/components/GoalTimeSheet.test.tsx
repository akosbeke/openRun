import { fireEvent, render, screen } from '@testing-library/react';
import { generatePlan } from '@plansays/engine';
import type { Plan } from '@plansays/engine';
import { vi } from 'vitest';
import { expectNoKm, renderInMiles } from '../test/miles';
import { proposing } from '../test/propose';
import { fixturePlans } from '../test/plans';
import { GoalTimeSheet } from './GoalTimeSheet';

const withGoal = (): Plan => {
  const { request } = fixturePlans.benchmark;
  if (request.kind !== 'race') throw new Error('The benchmark is a race plan');
  return generatePlan({ ...request, race: { ...request.race, goalTimeS: 3000 } });
};

const TODAY = '2026-12-11';

const show = (plan: Plan = fixturePlans.benchmark) => {
  const { propose, proposed } = proposing(plan, TODAY);
  const onClose = vi.fn();
  render(<GoalTimeSheet plan={plan} propose={propose} onClose={onClose} />);
  return { propose: proposed, onClose };
};

const type = (value: string) =>
  fireEvent.change(screen.getByLabelText('Time'), { target: { value } });
const submit = () => screen.getByRole('button', { name: 'Preview change' }) as HTMLButtonElement;

describe('GoalTimeSheet', () => {
  it('sets a goal through preview', () => {
    const { propose, onClose } = show();
    expect(submit().disabled).toBe(true);
    type('50:00');
    fireEvent.click(submit());
    expect(propose).toHaveBeenCalledOnce();
    expect(propose.mock.calls[0]?.[1]).toBe('Goal time: 50:00');
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('shows Clear only when a goal is set', () => {
    show();
    expect(screen.queryByRole('button', { name: 'Clear goal' })).toBeNull();
  });

  it('clears the goal', () => {
    const { propose, onClose } = show(withGoal());
    expect((screen.getByLabelText('Time') as HTMLInputElement).value).toBe('50:00');
    fireEvent.click(screen.getByRole('button', { name: 'Clear goal' }));
    expect(propose.mock.calls[0]?.[1]).toBe('Goal time cleared');
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('shows the message and proposes nothing for a pace outside the range', () => {
    const { propose, onClose } = show();
    type('10:00');
    fireEvent.click(submit());
    expect(screen.getByRole('alert').textContent).toBe(
      'Enter a goal time that gives a pace from 2:30 to 15:00 per km.',
    );
    expect(propose).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('keeps Preview change disabled for text that is not a time', () => {
    show();
    const hint = screen.getByRole('status');
    expect(hint.textContent).toBe('');
    type('fast');
    expect(submit().disabled).toBe(true);
    expect(hint.textContent).toBe('Write the time as 22:30 or 1:05:00.');
    type('50:00');
    expect(hint.textContent).toBe('');
    expect(screen.getByRole('status')).toBe(hint);
  });

  it('gives the pace range per mile in miles', () => {
    const { propose } = proposing(fixturePlans.benchmark, TODAY);
    renderInMiles(
      <GoalTimeSheet plan={fixturePlans.benchmark} propose={propose} onClose={vi.fn()} />,
    );
    type('10:00');
    fireEvent.click(submit());
    expect(screen.getByRole('alert').textContent).toBe(
      'Enter a goal time that gives a pace from 4:02 to 24:08 per mile.',
    );
    expectNoKm();
  });

  it('accepts the fastest mile pace it names and refuses one second a mile faster', () => {
    const { propose, proposed } = proposing(fixturePlans.benchmark, TODAY);
    renderInMiles(
      <GoalTimeSheet plan={fixturePlans.benchmark} propose={propose} onClose={vi.fn()} />,
    );
    // 10K at 4:01 per mile
    type('24:58');
    fireEvent.click(submit());
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(proposed).not.toHaveBeenCalled();
    // 10K at 4:02 per mile
    type('25:04');
    fireEvent.click(submit());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(proposed).toHaveBeenCalledOnce();
  });
});
