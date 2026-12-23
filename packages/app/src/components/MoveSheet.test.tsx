import { fireEvent, render, screen, within } from '@testing-library/react';
import { PlanInvariantError, generatePlan, logSession, moveSession } from '@plansays/engine';
import type { IsoDate, Plan, Proposal } from '@plansays/engine';
import { vi } from 'vitest';
import { proposing } from '../test/propose';
import { findSession } from '../lib/dates';
import { expectNoKm, renderInMiles } from '../test/miles';
import { customRacePlan, fixturePlans, withTuneUp } from '../test/plans';
import { MoveSheet } from './MoveSheet';

// An engine bug cannot be reached with a valid plan, so the operation is made to throw one
vi.mock('@plansays/engine', async (importOriginal) => {
  const engine = await importOriginal<typeof import('@plansays/engine')>();
  return { ...engine, moveSession: vi.fn(engine.moveSession) };
});

const { benchmark } = fixturePlans;
const TODAY = '2026-12-11';

const show = (id: string, plan: Plan = benchmark, today: IsoDate = TODAY, until?: IsoDate) => {
  const session = findSession(plan, id);
  if (session?.kind !== 'run' && session?.kind !== 'strength') {
    throw new Error(`expected a run or strength session ${id}`);
  }
  const { propose, proposed } = proposing(plan, today);
  const onMoved = vi.fn();
  const onClose = vi.fn();
  render(
    <MoveSheet
      plan={plan}
      session={session}
      today={today}
      {...(until !== undefined && { until })}
      propose={propose}
      onMoved={onMoved}
      onClose={onClose}
    />,
  );
  return { propose: proposed, onMoved, onClose };
};

const days = () =>
  within(screen.getByRole('dialog', { name: 'Move to another day' }))
    .getAllByRole('listitem')
    .map((day) => within(day).getByRole('button') as HTMLButtonElement);
// "Friday 11 Dec" of "Friday 11 Dec Rest"
const dates = (buttons: HTMLButtonElement[]) =>
  buttons.map((b) => b.textContent?.split(' ').slice(0, 3).join(' '));
const enabled = () => dates(days().filter((b) => !b.disabled));

describe('MoveSheet', () => {
  it('lists the seven days of the week and disables the session’s own day and past days', () => {
    show('2026-12-12-run-1');
    expect(dates(days())).toEqual([
      'Monday 7 Dec',
      'Tuesday 8 Dec',
      'Wednesday 9 Dec',
      'Thursday 10 Dec',
      'Friday 11 Dec',
      'Saturday 12 Dec',
      'Sunday 13 Dec',
    ]);
    expect(enabled()).toEqual(['Friday 11 Dec', 'Sunday 13 Dec']);
  });

  it('disables the days after the plan’s last day, where its follower takes over', () => {
    show('2026-12-12-run-1', benchmark, TODAY, '2026-12-12');
    expect(enabled()).toEqual(['Friday 11 Dec']);
  });

  it('shows what is on each day, or rest', () => {
    show('2026-12-12-run-1');
    const [, , wednesday, thursday, friday] = days();
    if (!wednesday || !thursday || !friday) throw new Error('expected seven days');
    within(wednesday).getByText('Strength');
    within(thursday).getByText('Continuous tempo, Strength');
    within(friday).getByText('Rest');
  });

  it('disables the race day and the days after it in race week', () => {
    const request = benchmark.request;
    if (request.kind !== 'race') throw new Error('benchmark is a race');
    const plan = generatePlan({ ...request, race: { ...request.race, date: '2027-01-22' } });
    const week = plan.weeks.at(-1);
    const first = week?.sessions.find((s) => s.kind === 'run');
    if (!week || !first) throw new Error('expected a run in race week');
    show(first.id, plan);
    const before = days().filter((b) => /^(Fri|Sat|Sun)/.test(b.textContent ?? ''));
    expect(before.every((b) => b.disabled)).toBe(true);
    expect(enabled().length).toBeGreaterThan(0);
  });

  it('disables the tune-up day', () => {
    const plan = withTuneUp(benchmark, { date: '2026-12-19', distanceM: 5000, name: 'Parkrun' });
    show('2026-12-15-run-1', plan);
    expect(days().find((b) => b.textContent?.startsWith('Saturday 19 Dec'))?.disabled).toBe(true);
  });

  it('disables a day whose run is logged when moving a run', () => {
    const logged = logSession(
      benchmark,
      {
        sessionId: '2026-12-10-run-1',
        date: '2026-12-10',
        status: 'done',
        where: 'outdoors',
        effort: 6,
      },
      '2026-12-10',
    );
    show('2026-12-12-run-1', logged, '2026-12-10');
    expect(enabled()).toEqual(['Friday 11 Dec', 'Sunday 13 Dec']);
  });

  it('proposes moving a run with a readable label and closes', () => {
    const { propose, onClose } = show('2026-12-26-run-1');
    fireEvent.click(screen.getByRole('button', { name: /^Friday/ }));
    expect(propose).toHaveBeenCalledOnce();
    const [proposal, label] = propose.mock.calls[0] as [Proposal, string];
    expect(label).toBe('Move Split tempo to Friday');
    expect(proposal.diff.days.map((d) => d.date)).toContain('2026-12-25');
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('proposes moving strength alone with a readable label', () => {
    const { propose } = show('2026-12-16-strength-1');
    fireEvent.click(screen.getByRole('button', { name: /^Friday/ }));
    expect(propose.mock.calls[0]?.[1]).toBe('Move strength to Friday');
  });

  it.each([
    ['run', '2026-12-26-run-1', 'run'],
    ['strength', '2026-12-16-strength-1', 'strength'],
  ] as const)('after Apply names the moved %s session’s new id', (_, id, kind) => {
    const { propose, onMoved } = show(id);
    fireEvent.click(screen.getByRole('button', { name: /^Friday/ }));
    const [proposal, , afterApply] = propose.mock.calls[0] as [
      Proposal,
      string,
      (plan: Plan) => void,
    ];
    afterApply(proposal.proposed);
    const [newId] = onMoved.mock.calls[0] as [string];
    const moved = findSession(proposal.proposed, newId);
    expect(moved?.kind).toBe(kind);
    expect(moved?.date).toBe(kind === 'run' ? '2026-12-25' : '2026-12-18');
  });

  it('shows an engine error as one line in the sheet', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const [first, ...rest] = benchmark.weeks;
    if (first === undefined) throw new Error('no weeks');
    const broken = { ...benchmark, weeks: [{ ...first, index: 99 }, ...rest] };
    const { propose, onClose } = show('2026-12-12-run-1', broken);
    fireEvent.click(screen.getByRole('button', { name: /^Sunday/ }));
    expect(screen.getByRole('alert').textContent).toBe(
      "This change can't be applied. Your plan is unchanged.",
    );
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
    expect(propose).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('says an engine bug plainly and logs it', () => {
    const error = new PlanInvariantError('dates', 3, 'out of order');
    vi.mocked(moveSession).mockImplementationOnce(() => {
      throw error;
    });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { propose, onClose } = show('2026-12-12-run-1');
    fireEvent.click(screen.getByRole('button', { name: /^Sunday/ }));
    expect(screen.getByRole('alert').textContent).toBe(
      "This change can't be applied. Your plan is unchanged.",
    );
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      'An engine error without a problem: rule dates broken in week 3 (moveSession)',
    );
    expect(propose).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    logged.mockRestore();
  });

  it('names an unnamed race of another length in miles', () => {
    const plan = customRacePlan();
    const run = plan.weeks.at(-1)?.sessions.find((s) => s.kind === 'run');
    if (run?.kind !== 'run') throw new Error('expected a run in race week');
    renderInMiles(
      <MoveSheet
        plan={plan}
        session={run}
        today={TODAY}
        propose={vi.fn()}
        onMoved={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(days().at(-1)?.textContent).toContain('9.3\u00a0mi race');
    expectNoKm();
  });
});
