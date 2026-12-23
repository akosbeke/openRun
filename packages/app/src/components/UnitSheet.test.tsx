import { fireEvent, render, screen } from '@testing-library/react';
import type { DistanceUnit, IsoDate, Plan, Proposal } from '@plansays/engine';
import { InvalidRequestError, changeUnit, logSession } from '@plansays/engine';
import { vi } from 'vitest';
import { proposing } from '../test/propose';
import { fixturePlans, milesPlan } from '../test/plans';
import { UnitSheet } from './UnitSheet';

vi.mock('@plansays/engine', async (importOriginal) => {
  const engine = await importOriginal<typeof import('@plansays/engine')>();
  return { ...engine, changeUnit: vi.fn(engine.changeUnit) };
});

const TODAY = '2026-12-11';

const show = (
  plan: Plan = fixturePlans.benchmark,
  unit: DistanceUnit = 'mi',
  today: IsoDate = TODAY,
) => {
  let newest = plan;
  const { propose, proposed } = proposing(() => newest, today);
  const onClose = vi.fn();
  const sheet = (shown: Plan) => (
    <UnitSheet
      plan={shown}
      unit={unit}
      today={today}
      pendingIds={[]}
      propose={propose}
      onClose={onClose}
    />
  );
  const { rerender, container } = render(sheet(plan));
  return {
    propose: proposed,
    onClose,
    container,
    setPlan: (next: Plan) => {
      newest = next;
      rerender(sheet(next));
    },
  };
};

// The benchmark with the run planned on that day logged
const withRunLogged = (date: IsoDate): Plan => {
  const plan = fixturePlans.benchmark;
  const run = plan.weeks
    .flatMap((w) => w.sessions)
    .find((s) => s.kind === 'run' && s.date === date);
  if (run === undefined) throw new Error(`no run on ${date}`);
  return logSession(plan, { sessionId: run.id, date, status: 'done', effort: 3 }, date);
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
      [],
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
    show(withRunLogged('2026-12-14'), 'mi', '2026-12-14');
    const options = screen.getAllByRole('option').map((o) => (o as HTMLOptionElement).value);
    expect(options[0]).toBe('2026-12-21');
  });

  it('falls back to the first Monday left when a run logged meanwhile takes the picked one', () => {
    const { setPlan } = show();
    const starting = () => screen.getByLabelText('Starting') as HTMLSelectElement;
    fireEvent.change(starting(), { target: { value: '2026-12-21' } });
    const logged = withRunLogged('2026-12-21');
    setPlan(logged);
    expect(starting().value).toBe('2026-12-28');
    press('Preview change');
    expect(changeUnit).toHaveBeenLastCalledWith(
      logged,
      { from: '2026-12-28', unit: 'mi' },
      TODAY,
      [],
    );
  });

  it('shows nothing once a run logged meanwhile leaves no Monday', () => {
    const { setPlan, container } = show();
    setPlan(withRunLogged('2027-01-18'));
    expect(container.innerHTML).toBe('');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('says in plain words when the picked weeks have nothing to change', () => {
    const { propose, onClose } = show();
    vi.mocked(changeUnit).mockImplementationOnce(() => {
      throw new InvalidRequestError('change', 'changes nothing to the plan', { code: 'no-effect' });
    });
    press('Preview change');
    expect(screen.getByRole('alert').textContent).toBe(
      "This change doesn't affect the weeks left in your plan.",
    );
    expect(propose).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Starting'), { target: { value: '2026-12-21' } });
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
