import { fireEvent, render, screen } from '@testing-library/react';
import type { Plan, Proposal, Trip } from '@plansays/engine';
import { PlanInvariantError, goAway } from '@plansays/engine';
import { vi } from 'vitest';
import { proposing } from '../test/propose';
import { fixturePlans } from '../test/plans';
import { AwaySheet } from './AwaySheet';

// An engine bug cannot be reached with a valid plan, so the operation is made to throw one
vi.mock('@plansays/engine', async (importOriginal) => {
  const engine = await importOriginal<typeof import('@plansays/engine')>();
  return { ...engine, goAway: vi.fn(engine.goAway) };
});

const TODAY = '2026-12-11';

const show = (plan: Plan = fixturePlans.benchmark, initial?: Trip) => {
  const { propose, proposed } = proposing(plan, TODAY);
  const onClose = vi.fn();
  render(
    <AwaySheet
      plan={plan}
      today={TODAY}
      {...(initial && { initial })}
      propose={propose}
      onClose={onClose}
    />,
  );
  return { propose: proposed, onClose };
};

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const submit = () => screen.getByRole('button', { name: 'Preview change' }) as HTMLButtonElement;

describe('AwaySheet', () => {
  it('starts from the given trip and proposes exactly that trip', () => {
    const trip: Trip = { start: '2026-12-23', end: '2026-12-29', running: 'easy' };
    const { propose } = show(fixturePlans.benchmark, trip);
    expect((screen.getByLabelText('From') as HTMLInputElement).value).toBe('2026-12-23');
    expect((screen.getByLabelText('To') as HTMLInputElement).value).toBe('2026-12-29');
    expect(
      (screen.getByRole('radio', { name: 'Yes, easy runs only' }) as HTMLInputElement).checked,
    ).toBe(true);
    fireEvent.click(submit());
    expect(goAway).toHaveBeenLastCalledWith(fixturePlans.benchmark, trip, TODAY, []);
    expect(propose).toHaveBeenCalledOnce();
  });

  it('Preview change stays disabled until From and To are valid and From is not after To', () => {
    show();
    expect(screen.getByRole('heading', { name: 'Going away' })).toBeTruthy();
    expect(submit().disabled).toBe(true);
    type('From', '2026-12-23');
    expect(submit().disabled).toBe(true);
    type('To', '2026-12-20');
    expect(submit().disabled).toBe(true);
    type('To', '2026-12-29');
    expect(submit().disabled).toBe(false);
    type('From', '');
    expect(submit().disabled).toBe(true);
  });

  it('a break proposes goAway with running none and the trip dates as label', () => {
    const { propose, onClose } = show();
    expect(
      (screen.getByRole('radio', { name: "No, it's a break" }) as HTMLInputElement).checked,
    ).toBe(true);
    type('From', '2026-12-23');
    type('To', '2026-12-29');
    fireEvent.click(submit());
    expect(goAway).toHaveBeenLastCalledWith(
      fixturePlans.benchmark,
      { start: '2026-12-23', end: '2026-12-29', running: 'none' },
      TODAY,
      [],
    );
    const [proposal, label] = propose.mock.calls[0] as [Proposal, string];
    expect(label).toBe('Going away 23–29 Dec');
    expect(proposal.diff.days.length).toBeGreaterThan(0);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('easy runs label the trip with the running choice', () => {
    const { propose } = show();
    fireEvent.click(screen.getByRole('radio', { name: 'Yes, easy runs only' }));
    type('From', '2026-12-23');
    type('To', '2026-12-29');
    fireEvent.click(submit());
    expect(goAway).toHaveBeenLastCalledWith(
      fixturePlans.benchmark,
      { start: '2026-12-23', end: '2026-12-29', running: 'easy' },
      TODAY,
      [],
    );
    expect(propose.mock.calls[0]?.[1]).toBe('Going away 23–29 Dec · easy runs');
  });

  it('an engine error shows one line', () => {
    const { propose, onClose } = show();
    type('From', '2026-12-11');
    type('To', '2027-02-01');
    fireEvent.click(submit());
    expect(screen.getByRole('alert').textContent).toBe(
      'A trip can be up to 28 days. For longer, start a new plan.',
    );
    expect(propose).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('says a trip starting after the plan ends plainly', () => {
    show();
    type('From', '2027-03-01');
    type('To', '2027-03-05');
    fireEvent.click(submit());
    expect(screen.getByRole('alert').textContent).toBe('Your plan ends before that date.');
  });

  it('says a trip starting before today plainly', () => {
    show();
    type('From', '2026-12-10');
    type('To', '2026-12-12');
    fireEvent.click(submit());
    expect(screen.getByRole('alert').textContent).toBe('Pick a start date from today on.');
  });

  it('says a trip starting before the plan when the plan starts', () => {
    // The marathon plan starts on Monday 14 Dec
    show(fixturePlans.marathon315);
    type('From', '2026-12-12');
    type('To', '2026-12-16');
    fireEvent.click(submit());
    expect(screen.getByRole('alert').textContent).toBe('Your plan starts on 14 Dec.');
  });

  it('clears an error when the running choice changes', () => {
    show();
    type('From', '2027-03-01');
    type('To', '2027-03-05');
    fireEvent.click(submit());
    fireEvent.click(screen.getByRole('radio', { name: 'Yes, easy runs only' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('does not allow To before From', () => {
    show();
    expect((screen.getByLabelText('To') as HTMLInputElement).min).toBe(TODAY);
    type('From', '2026-12-23');
    expect((screen.getByLabelText('To') as HTMLInputElement).min).toBe('2026-12-23');
  });

  it('says a trip over race day plainly', () => {
    show();
    type('From', '2027-01-20');
    type('To', '2027-01-30');
    fireEvent.click(submit());
    expect(screen.getByRole('alert').textContent).toBe("Your trip can't include race day.");
  });

  it('says an engine bug plainly and logs it', () => {
    const error = new PlanInvariantError('growth', 5, 'too steep');
    vi.mocked(goAway).mockImplementationOnce(() => {
      throw error;
    });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { propose, onClose } = show();
    type('From', '2026-12-23');
    type('To', '2026-12-29');
    fireEvent.click(submit());
    expect(screen.getByRole('alert').textContent).toBe(
      "This change can't be applied. Your plan is unchanged.",
    );
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      'An engine error without a problem: rule growth broken in week 5 (goAway)',
    );
    expect(propose).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    logged.mockRestore();
  });
});
