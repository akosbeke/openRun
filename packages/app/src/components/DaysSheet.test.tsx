import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Plan, Proposal } from '@plansays/engine';
import { InvalidRequestError, PlanInvariantError, changeDays } from '@plansays/engine';
import { vi } from 'vitest';
import { proposing } from '../test/propose';
import { fixturePlans, withRunLoggedFrom } from '../test/plans';
import { DaysSheet } from './DaysSheet';

// An engine refusal cannot be reached from the form, so the operation is made to throw one
vi.mock('@plansays/engine', async (importOriginal) => {
  const engine = await importOriginal<typeof import('@plansays/engine')>();
  return { ...engine, changeDays: vi.fn(engine.changeDays) };
});

const TODAY = '2026-12-11';

const show = (
  plan: Plan = fixturePlans.benchmark,
  today = TODAY,
  pendingIds: readonly string[] = [],
) => {
  const { propose, proposed } = proposing(plan, today, pendingIds);
  const onClose = vi.fn();
  render(
    <DaysSheet
      plan={plan}
      today={today}
      pendingIds={pendingIds}
      propose={propose}
      onClose={onClose}
    />,
  );
  return { propose: proposed, onClose };
};

const picker = (name: string) => within(screen.getByRole('group', { name }));
const day = (group: string, name: string) => picker(group).getByRole('button', { name });
const pressed = (group: string) =>
  picker(group)
    .getAllByRole('button')
    .filter((b) => b.getAttribute('aria-pressed') === 'true')
    .map((b) => b.getAttribute('aria-label'));
const submit = () => screen.getByRole('button', { name: 'Preview change' }) as HTMLButtonElement;
const fewer = () => screen.getByRole('button', { name: 'Fewer runs' }) as HTMLButtonElement;
const runs = () => screen.getByLabelText('Runs per week').textContent;
const options = () =>
  within(screen.getByLabelText('Starting'))
    .getAllByRole('option')
    .map((o) => o.textContent);

describe('DaysSheet', () => {
  it('starts after the week of a logged run and of a run waiting for its speeds', () => {
    show(withRunLoggedFrom(fixturePlans.benchmark, '2026-12-14'), '2026-12-14');
    expect(options()[0]).toBe('Mon 21 Dec (next week)');
    cleanup();
    show(fixturePlans.benchmark, '2026-12-14', ['2026-12-15-run-1']);
    expect(options()[0]).toBe('Mon 21 Dec (next week)');
  });

  it('moves to the next Monday when a run logged meanwhile takes the picked one', () => {
    // Proposed as the app does, on the newest plan
    const logged = withRunLoggedFrom(fixturePlans.benchmark, '2026-12-14');
    const { propose, proposed } = proposing(logged, '2026-12-14');
    const props = { today: '2026-12-14', pendingIds: [], propose, onClose: vi.fn() };
    const { rerender } = render(<DaysSheet plan={fixturePlans.benchmark} {...props} />);
    fireEvent.click(fewer());
    rerender(<DaysSheet plan={logged} {...props} />);
    fireEvent.click(submit());
    expect(changeDays).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ from: '2026-12-21' }),
      '2026-12-14',
      [],
    );
    expect(proposed).toHaveBeenCalledOnce();
  });

  it('starts from next Monday and lists the later Mondays of the plan', () => {
    show();
    expect(screen.getByRole('heading', { name: 'Change running days' })).toBeTruthy();
    const list = options();
    expect(list.slice(0, 3)).toEqual(['Mon 14 Dec (next week)', 'Mon 21 Dec', 'Mon 28 Dec']);
    expect(list.at(-1)).toBe('Mon 18 Jan');
  });

  it('adds no suffix when the first Monday is later than next week', () => {
    show(fixturePlans.benchmark, '2026-11-10');
    expect(options()[0]).toBe('Mon 23 Nov');
  });

  it('starts today when today is a Monday', () => {
    show(fixturePlans.benchmark, '2026-12-14');
    expect(options()[0]).toBe('Mon 14 Dec (today)');
  });

  it('is prefilled from the days in effect and keeps Preview change off until they differ', () => {
    show();
    expect(runs()).toBe('4');
    expect(pressed('Days you can run')).toEqual(['Monday', 'Tuesday', 'Thursday', 'Saturday']);
    expect(pressed('Long run day')).toEqual(['Monday']);
    expect(submit().disabled).toBe(true);
    fireEvent.click(day('Days you can run', 'Wednesday'));
    expect(submit().disabled).toBe(false);
    fireEvent.click(day('Days you can run', 'Wednesday'));
    expect(submit().disabled).toBe(true);
  });

  it('blocks Preview change while the long run day is unpicked', () => {
    show();
    fireEvent.click(day('Days you can run', 'Monday'));
    expect(pressed('Long run day')).toEqual([]);
    fireEvent.click(day('Days you can run', 'Wednesday'));
    expect(submit().disabled).toBe(true);
    fireEvent.click(day('Long run day', 'Wednesday'));
    expect(submit().disabled).toBe(false);
  });

  it('clears the long run day when its weekday is switched off and leaves it unset when switched back on', () => {
    show();
    fireEvent.click(day('Days you can run', 'Wednesday'));
    expect(submit().disabled).toBe(false);
    fireEvent.click(day('Days you can run', 'Monday'));
    expect(pressed('Long run day')).toEqual([]);
    expect(submit().disabled).toBe(true);
    fireEvent.click(day('Days you can run', 'Monday'));
    expect(pressed('Long run day')).toEqual([]);
    expect(submit().disabled).toBe(true);
  });

  it('refills the days from the plan when the start changes', () => {
    const changed = changeDays(
      fixturePlans.benchmark,
      {
        from: '2026-12-21',
        days: { availableDays: ['tue', 'wed', 'sat', 'sun'], longRunDay: 'sun', runsPerWeek: 3 },
      },
      TODAY,
    ).proposed;
    vi.mocked(changeDays).mockClear();
    show(changed);
    expect(pressed('Days you can run')).toEqual(['Monday', 'Tuesday', 'Thursday', 'Saturday']);
    fireEvent.change(screen.getByLabelText('Starting'), { target: { value: '2026-12-21' } });
    expect(runs()).toBe('3');
    expect(pressed('Days you can run')).toEqual(['Tuesday', 'Wednesday', 'Saturday', 'Sunday']);
    expect(pressed('Long run day')).toEqual(['Sunday']);
  });

  it('says so when runs exceed the days picked', () => {
    show();
    // After the stepper's own output
    const hint = screen.getAllByRole('status').at(-1);
    expect(hint?.textContent).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'More runs' }));
    fireEvent.click(day('Days you can run', 'Tuesday'));
    expect(hint?.textContent).toBe(
      '5 runs need 5 days, and you picked 3. Add a day or run less often.',
    );
    expect(submit().disabled).toBe(true);
    fireEvent.click(fewer());
    fireEvent.click(fewer());
    expect(hint?.textContent).toBe('');
    expect(screen.getAllByRole('status').at(-1)).toBe(hint);
  });

  it('allows 1 run a week for a base plan', () => {
    show(fixturePlans.baseOpenEnded);
    for (let i = 0; i < 8; i++) fireEvent.click(fewer());
    expect(runs()).toBe('1');
  });

  it('stops a race plan at 2 runs a week', () => {
    show();
    for (let i = 0; i < 8; i++) fireEvent.click(fewer());
    expect(runs()).toBe('2');
  });

  it('proposes changeDays with the new days and the label "Change running days: from 14 Dec"', () => {
    const { propose, onClose } = show();
    fireEvent.click(day('Days you can run', 'Tuesday'));
    fireEvent.click(day('Days you can run', 'Wednesday'));
    fireEvent.click(submit());
    expect(changeDays).toHaveBeenLastCalledWith(
      fixturePlans.benchmark,
      {
        from: '2026-12-14',
        days: { availableDays: ['mon', 'wed', 'thu', 'sat'], longRunDay: 'mon', runsPerWeek: 4 },
      },
      TODAY,
      [],
    );
    const [proposal, label] = propose.mock.calls[0] as [Proposal, string];
    expect(label).toBe('Change running days: from 14 Dec');
    const weekdays = new Set(
      proposal.proposed.weeks
        .filter((w) => w.startDate >= '2026-12-14')
        .flatMap((w) => w.sessions)
        .filter((s) => s.kind === 'run')
        .map((s) => new Date(`${s.date}T00:00:00Z`).getUTCDay()),
    );
    expect([...weekdays].sort()).toEqual([1, 3, 4, 6]);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('shows an engine bug as an alert, keeps the sheet open and clears it on the next edit', () => {
    const { propose, onClose } = show();
    vi.mocked(changeDays).mockImplementationOnce(() => {
      throw new PlanInvariantError('growth', 5, 'too steep');
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    fireEvent.click(day('Days you can run', 'Wednesday'));
    fireEvent.click(submit());
    expect(screen.getByRole('alert').textContent).toBe(
      "This change can't be applied. Your plan is unchanged.",
    );
    expect(propose).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(day('Days you can run', 'Wednesday'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('explains a plan with a repeated week in plain words', () => {
    const { propose } = show();
    vi.mocked(changeDays).mockImplementationOnce(() => {
      throw new InvalidRequestError(
        'plan.weeks',
        'a plan with a repeated week cannot change its days',
        { code: 'repeated-week', params: { what: 'days' } },
      );
    });
    fireEvent.click(day('Days you can run', 'Wednesday'));
    fireEvent.click(submit());
    expect(screen.getByRole('alert').textContent).toBe(
      "Your plan has a repeated week, so its days can't be changed.",
    );
    expect(propose).not.toHaveBeenCalled();
  });

  it('does not explain a plan error that is not a repeated week as one', () => {
    show();
    vi.mocked(changeDays).mockImplementationOnce(() => {
      throw new InvalidRequestError('plan', 'its weeks do not match the regenerated plan');
    });
    fireEvent.click(day('Days you can run', 'Wednesday'));
    fireEvent.click(submit());
    expect(screen.getByRole('alert').textContent).not.toContain('repeated week');
  });

  it('shows only a message and Cancel when no Monday is left', () => {
    const { onClose } = show(fixturePlans.benchmark, '2027-01-19');
    expect(screen.getByText('Your plan has no full week left to change.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Preview change' })).toBeNull();
    expect(screen.queryByLabelText('Starting')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
