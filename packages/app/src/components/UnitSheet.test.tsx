import { fireEvent, render, screen } from '@testing-library/react';
import type { DistanceUnit, IsoDate, Plan, Proposal } from '@openrun/engine';
import { InvalidRequestError, changeUnit, logSession } from '@openrun/engine';
import { vi } from 'vitest';
import { fixturePlans, milesPlan } from '../test/plans';
import { UnitSheet } from './UnitSheet';

vi.mock('@openrun/engine', async (importOriginal) => {
  const engine = await importOriginal<typeof import('@openrun/engine')>();
  return { ...engine, changeUnit: vi.fn(engine.changeUnit) };
});

const TODAY = '2026-12-11';

const show = (
  plan: Plan = fixturePlans.benchmark,
  unit: DistanceUnit = 'mi',
  today: IsoDate = TODAY,
) => {
  const propose = vi.fn();
  const onClose = vi.fn();
  render(<UnitSheet plan={plan} unit={unit} today={today} propose={propose} onClose={onClose} />);
  return { propose, onClose };
};

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('UnitSheet', () => {
  it('asks whether to plan in miles too and says what that does', () => {
    show();
    screen.getByRole('dialog', { name: 'Plan in miles too?' });
    screen.getByRole('heading', { name: 'Plan in miles too?' });
    screen.getByText('Runs are re-planned to round miles, so weekly distances shift a little.');
  });

  it('asks the same for kilometres', () => {
    const { propose } = show(milesPlan(), 'km');
    screen.getByRole('heading', { name: 'Plan in kilometres too?' });
    screen.getByText(
      'Runs are re-planned to round kilometres, so weekly distances shift a little.',
    );
    press('Preview change');
    expect((propose.mock.calls[0] as [Proposal, string])[1]).toBe(
      'Plan in kilometres: from 14 Dec',
    );
  });

  it('proposes the change from the picked Monday', () => {
    const { propose, onClose } = show();
    fireEvent.change(screen.getByLabelText('Starting'), { target: { value: '2026-12-21' } });
    press('Preview change');
    expect(changeUnit).toHaveBeenLastCalledWith(
      fixturePlans.benchmark,
      { from: '2026-12-21', unit: 'mi' },
      TODAY,
    );
    const [proposal, label] = propose.mock.calls[0] as [Proposal, string];
    expect(label).toBe('Plan in miles: from 21 Dec');
    expect(proposal.proposed.adjustments).toEqual([
      { kind: 'unit', from: '2026-12-21', unit: 'mi' },
    ]);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('Not now closes without a proposal', () => {
    const { propose, onClose } = show();
    press('Not now');
    expect(onClose).toHaveBeenCalledOnce();
    expect(propose).not.toHaveBeenCalled();
  });

  it('starts after a week that already holds a logged run', () => {
    const plan = fixturePlans.benchmark;
    const today = '2026-12-14';
    const run = plan.weeks
      .flatMap((w) => w.sessions)
      .find((s) => s.kind === 'run' && s.date === today);
    if (run === undefined) throw new Error('no run today');
    show(
      logSession(plan, { sessionId: run.id, date: today, status: 'done', effort: 3 }, today),
      'mi',
      today,
    );
    const options = screen.getAllByRole('option').map((o) => (o as HTMLOptionElement).value);
    expect(options[0]).toBe('2026-12-21');
  });

  it('says in plain words when the picked weeks have nothing to change', () => {
    const { propose, onClose } = show();
    vi.mocked(changeUnit).mockImplementationOnce(() => {
      throw new InvalidRequestError('change', 'changes nothing to the plan');
    });
    press('Preview change');
    expect(screen.getByRole('alert').textContent).toBe(
      'This change does not affect the weeks left in your plan.',
    );
    expect(propose).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Starting'), { target: { value: '2026-12-21' } });
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
