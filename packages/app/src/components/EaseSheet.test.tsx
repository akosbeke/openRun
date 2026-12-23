import { fireEvent, render, screen } from '@testing-library/react';
import type { EaseWindow, Proposal } from '@plansays/engine';
import { PlanInvariantError, easeOff } from '@plansays/engine';
import { vi } from 'vitest';
import { proposing } from '../test/propose';
import { fixturePlans } from '../test/plans';
import { EaseSheet } from './EaseSheet';

vi.mock('@plansays/engine', async (importOriginal) => {
  const engine = await importOriginal<typeof import('@plansays/engine')>();
  return { ...engine, easeOff: vi.fn(engine.easeOff) };
});

const TODAY = '2026-12-11';

const show = (initial?: EaseWindow) => {
  const { propose, proposed } = proposing(fixturePlans.benchmark, TODAY);
  const onClose = vi.fn();
  render(
    <EaseSheet today={TODAY} {...(initial && { initial })} propose={propose} onClose={onClose} />,
  );
  return { propose: proposed, onClose };
};

const days = () => screen.getByRole('status').textContent;
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('EaseSheet', () => {
  it('starts from the given window and proposes exactly that window', () => {
    const ease: EaseWindow = { start: '2026-12-14', days: 7 };
    const { propose } = show(ease);
    expect((screen.getByLabelText('Starting') as HTMLInputElement).value).toBe('2026-12-14');
    expect(days()).toBe('7');
    press('Preview change');
    expect(easeOff).toHaveBeenLastCalledWith(fixturePlans.benchmark, ease, TODAY, []);
    expect(propose).toHaveBeenCalledOnce();
  });

  it('starts today with 5 days', () => {
    show();
    expect(screen.getByRole('heading', { name: 'Not feeling 100%' })).toBeTruthy();
    expect((screen.getByLabelText('Starting') as HTMLInputElement).value).toBe(TODAY);
    expect(days()).toBe('5');
  });

  it('the stepper stays within 3–14', () => {
    show();
    for (let i = 0; i < 5; i++) press('Fewer days');
    expect(days()).toBe('3');
    expect((screen.getByRole('button', { name: 'Fewer days' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    for (let i = 0; i < 15; i++) press('More days');
    expect(days()).toBe('14');
    expect((screen.getByRole('button', { name: 'More days' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('proposes easeOff with the start and days as label', () => {
    const { propose, onClose } = show();
    press('More days');
    press('Fewer days');
    press('Preview change');
    expect(easeOff).toHaveBeenLastCalledWith(
      fixturePlans.benchmark,
      { start: TODAY, days: 5 },
      TODAY,
      [],
    );
    const [proposal, label] = propose.mock.calls[0] as [Proposal, string];
    expect(label).toBe('Not feeling 100% · 5 days from 11 Dec');
    expect(proposal.diff.days.length).toBeGreaterThan(0);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('keeps Preview change disabled without a start date', () => {
    show();
    fireEvent.change(screen.getByLabelText('Starting'), { target: { value: '' } });
    expect(
      (screen.getByRole('button', { name: 'Preview change' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('points an ill runner to Going away', () => {
    show();
    expect(
      screen.getByText("If you're ill, take a full break instead: use Going away."),
    ).toBeTruthy();
  });

  it('says a start outside the plan plainly', () => {
    const { propose } = show();
    fireEvent.change(screen.getByLabelText('Starting'), { target: { value: '2027-03-01' } });
    press('Preview change');
    expect(screen.getByRole('alert').textContent).toBe(
      'The start date is outside your plan. Pick a date inside it.',
    );
    expect(propose).not.toHaveBeenCalled();
  });

  it('says an engine bug plainly and logs it', () => {
    const error = new PlanInvariantError('growth', 5, 'too steep');
    vi.mocked(easeOff).mockImplementationOnce(() => {
      throw error;
    });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { propose } = show();
    press('Preview change');
    expect(screen.getByRole('alert').textContent).toBe(
      "This change can't be applied. Your plan is unchanged.",
    );
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      'An engine error without a problem: rule growth broken in week 5 (easeOff)',
    );
    expect(propose).not.toHaveBeenCalled();
    logged.mockRestore();
  });
});
