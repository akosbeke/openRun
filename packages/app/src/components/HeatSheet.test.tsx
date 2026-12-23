import { fireEvent, render, screen } from '@testing-library/react';
import { PlanInvariantError, hotDay } from '@plansays/engine';
import type { Plan } from '@plansays/engine';
import type { ReactElement } from 'react';
import { vi } from 'vitest';
import { proposing } from '../test/propose';
import { findSession } from '../lib/dates';
import { expectNoKm, renderInMiles } from '../test/miles';
import { fixturePlans } from '../test/plans';
import { HeatSheet } from './HeatSheet';

vi.mock('@plansays/engine', async (importOriginal) => {
  const engine = await importOriginal<typeof import('@plansays/engine')>();
  return { ...engine, hotDay: vi.fn(engine.hotDay) };
});

const TODAY = '2026-12-11';
const RUN = '2026-12-15-run-1';
const { benchmark } = fixturePlans;

const show = (
  plan: Plan = benchmark,
  today = TODAY,
  render_: (ui: ReactElement) => unknown = render,
) => {
  const session = findSession(plan, RUN);
  if (session?.kind !== 'run') throw new Error(`expected a run ${RUN}`);
  const { propose, proposed } = proposing(plan, today, [], render_ === renderInMiles ? 'mi' : 'km');
  const onClose = vi.fn();
  render_(
    <HeatSheet plan={plan} session={session} today={today} propose={propose} onClose={onClose} />,
  );
  return { propose: proposed, onClose };
};

const input = () => screen.getByLabelText(/^Temperature in /) as HTMLInputElement;
const type = (value: string) => fireEvent.change(input(), { target: { value } });
const preview = () => screen.getByRole('button', { name: 'Preview' }) as HTMLButtonElement;

const hotRun = (propose: ReturnType<typeof show>['propose']) => {
  const proposal = propose.mock.calls[0]?.[0];
  const run = proposal && findSession(proposal.proposed, RUN);
  if (run?.kind !== 'run') throw new Error('expected the run in the proposal');
  return run;
};

describe('HeatSheet', () => {
  it('eases the run for the temperature typed and says so in the preview title', () => {
    const { propose, onClose } = show(benchmark, '2026-12-15');
    expect(screen.getByRole('heading', { name: 'Hot today' })).toBeTruthy();
    expect(
      screen.getByText('Paces ease from 16 °C. From 32 °C the run goes by effort and heart rate.'),
    ).toBeTruthy();
    type('27');
    fireEvent.click(preview());
    expect(propose).toHaveBeenCalledOnce();
    expect(propose.mock.calls[0]?.[1]).toBe('Hot today: 27 °C');
    expect(hotRun(propose).why).toContainEqual(
      expect.objectContaining({
        code: 'HOT_DAY',
        params: expect.objectContaining({ celsius: 27 }),
      }),
    );
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('names the day when it is not today', () => {
    const { propose } = show();
    expect(screen.getByRole('heading', { name: 'Hot on 15 Dec' })).toBeTruthy();
    type('27');
    fireEvent.click(preview());
    expect(propose.mock.calls[0]?.[1]).toBe('Hot on 15 Dec: 27 °C');
  });

  it('takes °F from a miles runner and records whole °C', () => {
    const { propose } = show(benchmark, TODAY, renderInMiles);
    expect(input().labels?.[0]?.textContent).toBe('Temperature in °F');
    expect(
      screen.getByText('Paces ease from 60 °F. From 89 °F the run goes by effort and heart rate.'),
    ).toBeTruthy();
    expectNoKm();
    type('86');
    fireEvent.click(preview());
    expect(hotRun(propose).why).toContainEqual(
      expect.objectContaining({
        code: 'HOT_DAY',
        params: expect.objectContaining({ celsius: 30 }),
      }),
    );
    expect(propose.mock.calls[0]?.[1]).toBe('Hot on 15 Dec: 86 °F');
  });

  it('shows the range and proposes nothing', () => {
    const { propose, onClose } = show();
    type('12');
    fireEvent.click(preview());
    expect(screen.getByRole('alert').textContent).toBe(
      'Enter a temperature from 16\u00a0°C to 50\u00a0°C.',
    );
    expect(propose).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('gives the range in °F for a miles runner', () => {
    show(benchmark, TODAY, renderInMiles);
    type('50');
    fireEvent.click(preview());
    expect(screen.getByRole('alert').textContent).toBe(
      'Enter a temperature from 60\u00a0°F to 122\u00a0°F.',
    );
  });

  it('offers no Preview until a whole number is typed', () => {
    show();
    type('');
    expect(preview().disabled).toBe(true);
    type('2.5');
    expect(preview().disabled).toBe(true);
    type('abc');
    expect(preview().disabled).toBe(true);
  });

  it('prefills a recorded temperature and clears it with Not hot after all', () => {
    const hot = hotDay(benchmark, { date: '2026-12-15', celsius: 27 }, TODAY).proposed;
    const { propose } = show(hot);
    expect(input().value).toBe('27');
    fireEvent.click(screen.getByRole('button', { name: 'Not hot after all' }));
    expect(propose.mock.calls[0]?.[1]).toBe('Not hot on 15 Dec');
    const cleared = propose.mock.calls[0]?.[0].proposed as Plan;
    expect(cleared.adjustments?.some((r) => r.kind === 'heat')).toBeFalsy();
  });

  it('has no Not hot after all when the day is not hot', () => {
    show();
    expect(screen.queryByRole('button', { name: 'Not hot after all' })).toBeNull();
  });

  it('shows a plain message for an engine bug and keeps the plan', () => {
    vi.mocked(hotDay).mockImplementationOnce(() => {
      throw new PlanInvariantError('dates', 3, 'out of order');
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { propose } = show();
    type('27');
    fireEvent.click(preview());
    expect(screen.getByRole('alert').textContent).toBe(
      "This change can't be applied. Your plan is unchanged.",
    );
    expect(propose).not.toHaveBeenCalled();
  });
});
