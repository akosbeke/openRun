import { fireEvent, render, screen } from '@testing-library/react';
import { PlanInvariantError, recalibrate } from '@plansays/engine';
import type { Proposal } from '@plansays/engine';
import { afterEach, beforeEach, vi } from 'vitest';
import { proposing } from '../test/propose';
import { expectNoKm, renderInMiles } from '../test/miles';
import { fixturePlans } from '../test/plans';
import { RaceTimeSheet } from './RaceTimeSheet';

// An engine bug cannot be reached with a valid plan, so the operation is made to throw one
vi.mock('@plansays/engine', async (importOriginal) => {
  const engine = await importOriginal<typeof import('@plansays/engine')>();
  return { ...engine, recalibrate: vi.fn(engine.recalibrate) };
});

const TODAY = '2026-12-11';

const show = (
  today = TODAY,
  initial?: { distanceM: number; date: string; timeS?: number },
  source?: 'timeTrial' | 'tuneUp',
) => {
  const { propose, proposed } = proposing(fixturePlans.benchmark, today);
  const onClose = vi.fn();
  render(
    <RaceTimeSheet
      today={today}
      propose={propose}
      onClose={onClose}
      {...(initial && { initial })}
      {...(source && { source })}
    />,
  );
  return { propose: proposed, onClose };
};

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const submit = () => screen.getByRole('button', { name: 'Preview change' }) as HTMLButtonElement;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T12:00:00`));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('RaceTimeSheet', () => {
  it('starts with the date set to today', () => {
    show();
    expect(screen.getByRole('heading', { name: 'Update race time' })).toBeTruthy();
    expect((screen.getByLabelText('Date') as HTMLInputElement).value).toBe(TODAY);
  });

  it('starts with the distance and date of an initial result, leaving only the time to type', () => {
    const { propose } = show(TODAY, { distanceM: 5000, date: '2026-12-06' });
    expect(screen.getByRole('button', { name: '5K' }).getAttribute('aria-pressed')).toBe('true');
    expect((screen.getByLabelText('Date') as HTMLInputElement).value).toBe('2026-12-06');
    expect(submit().disabled).toBe(true);
    type('Time', '23:40');
    expect(submit().disabled).toBe(false);
    press('Preview change');
    expect((propose.mock.calls[0] as [unknown, string])[1]).toBe('Update race time: 5 km in 23:40');
  });

  it('a time-trial result is recorded as one', () => {
    const { propose } = show(TODAY, { distanceM: 5000, date: '2026-12-06' }, 'timeTrial');
    type('Time', '23:40');
    press('Preview change');
    const [proposal] = propose.mock.calls[0] as [Proposal, string];
    expect(
      proposal.proposed.request.kind === 'race' &&
        proposal.proposed.request.fitness.results[0]?.source,
    ).toBe('timeTrial');
  });

  it('starts ready to preview with a time, which can still be changed', () => {
    const { propose } = show(
      TODAY,
      { distanceM: 5000, date: '2026-12-06', timeS: 1420 },
      'timeTrial',
    );
    expect((screen.getByLabelText('Time') as HTMLInputElement).value).toBe('23:40');
    expect(submit().disabled).toBe(false);
    type('Time', '');
    expect(submit().disabled).toBe(true);
    type('Time', '23:30');
    press('Preview change');
    const [proposal, label] = propose.mock.calls[0] as [Proposal, string];
    expect(label).toBe('Update race time: 5 km in 23:30');
    expect(
      proposal.proposed.request.kind === 'race' &&
        proposal.proposed.request.fitness.results[0]?.source,
    ).toBe('timeTrial');
  });

  it.each([
    ['distance', () => press('10K')],
    ['date', () => type('Date', '2026-12-05')],
  ])('a changed %s no longer counts as a time trial', (_, change) => {
    const { propose } = show(TODAY, { distanceM: 5000, date: '2026-12-06' }, 'timeTrial');
    change();
    type('Time', '48:30');
    press('Preview change');
    const [proposal] = propose.mock.calls[0] as [Proposal, string];
    expect(
      proposal.proposed.request.kind === 'race' &&
        proposal.proposed.request.fitness.results[0]?.source,
    ).toBeUndefined();
  });

  it('keeps Preview change disabled until distance, time and date are valid', () => {
    show();
    expect(submit().disabled).toBe(true);
    press('10K');
    expect(submit().disabled).toBe(true);
    type('Time', '48');
    expect(submit().disabled).toBe(true);
    type('Time', '48:30');
    expect(submit().disabled).toBe(false);
    type('Date', '2026-12-12');
    expect(submit().disabled).toBe(true);
    type('Date', '2026-12-06');
    expect(submit().disabled).toBe(false);
  });

  it('opens the preview with the recalibrated plan for a valid result', () => {
    const { propose, onClose } = show();
    press('10K');
    type('Time', '48:30');
    type('Date', '2026-12-06');
    press('Preview change');
    expect(propose).toHaveBeenCalledOnce();
    const [proposal, label] = propose.mock.calls[0] as [Proposal, string];
    expect(label).toBe('Update race time: 10 km in 48:30');
    expect(proposal.diff.days.length).toBeGreaterThan(0);
    expect(proposal.diff.days.every((d) => d.date >= '2026-12-14')).toBe(true);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('shows an engine error as one line in the sheet', () => {
    const { propose, onClose } = show();
    press('5K');
    type('Time', '10:00');
    press('Preview change');
    expect(screen.getByRole('alert').textContent).toBe(
      "Plan Says Run can't work out paces from this distance and time. Check them both.",
    );
    expect(propose).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('says plainly when today is in the last week of the plan', () => {
    vi.setSystemTime(new Date('2027-01-20T12:00:00'));
    const { propose } = show('2027-01-20');
    press('10K');
    type('Time', '48:30');
    type('Date', '2027-01-10');
    press('Preview change');
    expect(screen.getByRole('alert').textContent).toBe(
      'Your plan has no full week left to change.',
    );
    expect(propose).not.toHaveBeenCalled();
  });

  it('says an engine bug plainly and logs it', () => {
    const error = new PlanInvariantError('growth', 5, 'too steep');
    vi.mocked(recalibrate).mockImplementationOnce(() => {
      throw error;
    });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { propose, onClose } = show();
    press('10K');
    type('Time', '48:30');
    type('Date', '2026-12-06');
    press('Preview change');
    expect(screen.getByRole('alert').textContent).toBe(
      "This change can't be applied. Your plan is unchanged.",
    );
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      'An engine error without a problem: rule growth broken in week 5 (recalibrate)',
    );
    expect(propose).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    logged.mockRestore();
  });

  it('names the race in miles', () => {
    const { propose, proposed } = proposing(fixturePlans.benchmark, TODAY, [], 'mi');
    renderInMiles(
      <RaceTimeSheet
        today={TODAY}
        propose={propose}
        onClose={vi.fn()}
        initial={{ distanceM: 5000, date: '2026-12-06' }}
      />,
    );
    type('Time', '23:40');
    press('Preview change');
    expect((proposed.mock.calls[0] as [unknown, string])[1]).toBe('Update race time: 5K in 23:40');
    expectNoKm();
  });
});
