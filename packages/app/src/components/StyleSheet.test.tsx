import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Plan, Proposal } from '@plansays/engine';
import { InvalidRequestError, PlanInvariantError, changeStyle } from '@plansays/engine';
import { vi } from 'vitest';
import { proposing } from '../test/propose';
import { fixturePlans, withRunLoggedFrom } from '../test/plans';
import { StyleSheet } from './StyleSheet';

// A repeated week and an engine bug cannot be reached from the form, so the operation is made to
// throw them
vi.mock('@plansays/engine', async (importOriginal) => {
  const engine = await importOriginal<typeof import('@plansays/engine')>();
  return { ...engine, changeStyle: vi.fn(engine.changeStyle) };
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
    <StyleSheet
      plan={plan}
      today={today}
      pendingIds={pendingIds}
      propose={propose}
      onClose={onClose}
    />,
  );
  return { propose: proposed, onClose };
};

const group = (name: string) => within(screen.getByRole('group', { name }));
const row = (name: string, label: string) =>
  group(name).getByRole('button', { name: new RegExp(`^${label}`) });
const selected = (name: string) =>
  group(name)
    .getAllByRole('button')
    .filter((b) => b.getAttribute('aria-pressed') === 'true')
    .map((b) => b.querySelector('.choice-label')?.textContent);
const submit = () => screen.getByRole('button', { name: 'Preview change' }) as HTMLButtonElement;
const options = () =>
  within(screen.getByLabelText('Starting'))
    .getAllByRole('option')
    .map((o) => o.textContent);

describe('StyleSheet', () => {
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
    const { rerender } = render(<StyleSheet plan={fixturePlans.benchmark} {...props} />);
    fireEvent.click(row('Weekly distance', 'Steady'));
    rerender(<StyleSheet plan={logged} {...props} />);
    fireEvent.click(submit());
    expect(changeStyle).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ from: '2026-12-21' }),
      '2026-12-14',
      [],
    );
    expect(proposed).toHaveBeenCalledOnce();
  });

  it('selects the style in effect for the first Monday, with no recommendation tag', () => {
    show();
    expect(screen.getByRole('heading', { name: 'Volume and difficulty' })).toBeTruthy();
    expect(selected('Weekly distance')).toEqual(['Progressive']);
    expect(selected('Difficulty')).toEqual(['Challenging']);
    expect(screen.queryByText('Recommended')).toBeNull();
  });

  it('keeps Preview change disabled until the style differs from the one in effect', () => {
    const later = changeStyle(
      fixturePlans.benchmark,
      { from: '2026-12-21', style: { volume: 'steady', difficulty: 'comfortable' } },
      TODAY,
    ).proposed;
    show(later);
    expect(submit().disabled).toBe(true);
    fireEvent.click(row('Weekly distance', 'Steady'));
    fireEvent.click(row('Difficulty', 'Comfortable'));
    expect(submit().disabled).toBe(false);
    fireEvent.change(screen.getByLabelText('Starting'), { target: { value: '2026-12-21' } });
    expect(selected('Weekly distance')).toEqual(['Steady']);
    expect(submit().disabled).toBe(true);
    fireEvent.click(row('Weekly distance', 'Progressive'));
    expect(submit().disabled).toBe(false);
    fireEvent.click(row('Weekly distance', 'Steady'));
    expect(submit().disabled).toBe(true);
  });

  it('proposes the change with the label "Volume and difficulty: from 14 Dec"', () => {
    const { propose, onClose } = show();
    fireEvent.click(row('Weekly distance', 'Steady'));
    fireEvent.click(submit());
    expect(changeStyle).toHaveBeenLastCalledWith(
      fixturePlans.benchmark,
      { from: '2026-12-14', style: { volume: 'steady', difficulty: 'challenging' } },
      TODAY,
      [],
    );
    const [proposal, label] = propose.mock.calls[0] as [Proposal, string];
    expect(label).toBe('Volume and difficulty: from 14 Dec');
    expect(proposal.proposed.weeks.length).toBe(fixturePlans.benchmark.weeks.length);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('shows plain copy when the change leaves the remaining weeks as they are', () => {
    // Run/walk weeks neither grow nor carry quality
    const walk = fixturePlans.runWalkFirstTimer;
    const { propose, onClose } = show(walk, walk.weeks[0]?.startDate);
    expect(selected('Weekly distance')).toEqual(['Steady']);
    fireEvent.click(row('Weekly distance', 'Progressive'));
    fireEvent.click(submit());
    expect(vi.mocked(changeStyle).mock.results.at(-1)).toMatchObject({
      type: 'throw',
      value: { field: 'change', message: 'changes nothing to the plan' },
    });
    expect(screen.getByRole('alert').textContent).toBe(
      "This change doesn't affect the weeks left in your plan.",
    );
    expect(propose).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(row('Weekly distance', 'Steady'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('explains a plan with a repeated week in plain words', () => {
    show();
    vi.mocked(changeStyle).mockImplementationOnce(() => {
      throw new InvalidRequestError('plan.weeks', 'a plan with a repeated week cannot change', {
        code: 'repeated-week',
        params: { what: 'style' },
      });
    });
    fireEvent.click(row('Difficulty', 'Balanced'));
    fireEvent.click(submit());
    expect(screen.getByRole('alert').textContent).toBe(
      "Your plan has a repeated week, so its style can't be changed.",
    );
  });

  it('shows an engine bug as an alert and keeps the sheet open', () => {
    const { propose, onClose } = show();
    vi.mocked(changeStyle).mockImplementationOnce(() => {
      throw new PlanInvariantError('growth', 5, 'too steep');
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    fireEvent.click(row('Difficulty', 'Balanced'));
    fireEvent.click(submit());
    expect(screen.getByRole('alert').textContent).toBe(
      "This change can't be applied. Your plan is unchanged.",
    );
    expect(propose).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('says when no full week is left', () => {
    const { onClose } = show(fixturePlans.benchmark, '2027-01-19');
    expect(screen.getByText('Your plan has no full week left to change.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Preview change' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
