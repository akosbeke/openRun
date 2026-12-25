import { fireEvent, render, screen, within } from '@testing-library/react';
import { PlanInvariantError, generatePlan, logSession, moveSession } from '@plansays/engine';
import type { IsoDate, Plan, Proposal, RunSession } from '@plansays/engine';
import { vi } from 'vitest';
import { proposing } from '../test/propose';
import { findSession } from '../lib/dates';
import { expectNoKm, renderInMiles } from '../test/miles';
import { customRacePlan, fixturePlans, withTuneUp } from '../test/plans';
import { MoveSheet, moveDays } from './MoveSheet';

// An engine bug cannot be reached with a valid plan, so the operation is made to throw one
vi.mock('@plansays/engine', async (importOriginal) => {
  const engine = await importOriginal<typeof import('@plansays/engine')>();
  return { ...engine, moveSession: vi.fn(engine.moveSession) };
});

const { benchmark } = fixturePlans;
const TODAY = '2026-12-11';

const show = (
  id: string,
  plan: Plan = benchmark,
  today: IsoDate = TODAY,
  until?: IsoDate,
  pendingIds: readonly string[] = [],
) => {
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
      pendingIds={pendingIds}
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
const day = (name: string) =>
  screen.getByRole<HTMLButtonElement>('button', { name: new RegExp(`^${name} `) });
const headings = () => screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);

describe('MoveSheet', () => {
  it('lists the days of three weeks under their week titles', () => {
    show('2026-12-19-run-1');
    expect(headings()).toEqual(['Week 3', 'Week 4', 'Week 5']);
    const listed = ['Week 3', 'Week 4', 'Week 5'].map((week) =>
      dates(within(screen.getByRole('list', { name: `${week} days` })).getAllByRole('button')),
    );
    // From today on
    expect(listed[0]).toEqual(['Friday 11 Dec', 'Saturday 12 Dec', 'Sunday 13 Dec']);
    expect(listed[1]).toEqual([
      'Monday 14 Dec',
      'Tuesday 15 Dec',
      'Wednesday 16 Dec',
      'Thursday 17 Dec',
      'Friday 18 Dec',
      'Saturday 19 Dec',
      'Sunday 20 Dec',
    ]);
    expect(listed[2]?.[0]).toBe('Monday 21 Dec');
    expect(listed[2]?.at(-1)).toBe('Sunday 27 Dec');
    // Its own day is off
    expect(dates(days().filter((b) => b.disabled))).toEqual(['Saturday 19 Dec']);
  });

  it('leaves out a week that is over', () => {
    show('2026-12-12-run-1');
    expect(headings()).toEqual(['Week 3', 'Week 4']);
  });

  it('counts the weeks from the day a moved session was planned on', () => {
    const { proposed } = moveSession(benchmark, '2026-12-14-run-1', '2026-12-13');
    show('2026-12-13-run-1', proposed);
    expect(headings()).toEqual(['Week 3', 'Week 4', 'Week 5']);
  });

  it('leaves out the days after the plan’s last day, where its follower takes over', () => {
    show('2026-12-12-run-1', benchmark, TODAY, '2026-12-12');
    expect(dates(days())).toEqual(['Friday 11 Dec', 'Saturday 12 Dec']);
    expect(enabled()).toEqual(['Friday 11 Dec']);
  });

  it('offers no day once the day of the session is over', () => {
    const session = findSession(benchmark, '2026-12-10-run-1') as RunSession;
    expect(moveDays(benchmark, session, TODAY, [])).toEqual([]);
    expect(moveDays(benchmark, session, '2026-12-10', [])[0]).toBe('2026-12-11');
  });

  it('turns off the day of a treadmill run waiting for its speeds', () => {
    show('2026-12-15-run-1', benchmark, TODAY, undefined, ['2026-12-12-run-1']);
    expect(day('Saturday 12 Dec').disabled).toBe(true);
    expect(day('Sunday 13 Dec').disabled).toBe(false);
  });

  it('shows what is on each day, or rest', () => {
    show('2026-12-12-run-1', benchmark, '2026-12-09');
    within(day('Wednesday 9 Dec')).getByText('Strength');
    within(day('Thursday 10 Dec')).getByText('Continuous tempo, Strength');
    within(day('Friday 11 Dec')).getByText('Rest');
  });

  it('disables the race day and the days after it in race week', () => {
    const request = benchmark.request;
    if (request.kind !== 'race') throw new Error('benchmark is a race');
    const plan = generatePlan({ ...request, race: { ...request.race, date: '2027-01-22' } });
    const week = plan.weeks.at(-1);
    const first = week?.sessions.find((s) => s.kind === 'run');
    if (!week || !first) throw new Error('expected a run in race week');
    show(first.id, plan);
    for (const name of ['Friday 22 Jan', 'Saturday 23 Jan', 'Sunday 24 Jan']) {
      expect(day(name).disabled).toBe(true);
    }
    expect(enabled()).toContain('Thursday 21 Jan');
  });

  it('disables the tune-up day', () => {
    const plan = withTuneUp(benchmark, { date: '2026-12-19', distanceM: 5000, name: 'Parkrun' });
    show('2026-12-15-run-1', plan);
    expect(day('Saturday 19 Dec').disabled).toBe(true);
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
    expect(day('Thursday 10 Dec').disabled).toBe(true);
    expect(enabled().slice(0, 2)).toEqual(['Friday 11 Dec', 'Sunday 13 Dec']);
  });

  it('proposes moving a run with a readable label and closes', () => {
    const { propose, onClose } = show('2026-12-26-run-1');
    fireEvent.click(day('Friday 25 Dec'));
    expect(propose).toHaveBeenCalledOnce();
    const [proposal, label] = propose.mock.calls[0] as [Proposal, string];
    expect(label).toBe('Move Split tempo to Friday');
    expect(proposal.diff.days.map((d) => d.date)).toContain('2026-12-25');
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('proposes moving strength alone with a readable label', () => {
    const { propose } = show('2026-12-16-strength-1');
    fireEvent.click(day('Friday 18 Dec'));
    expect(propose.mock.calls[0]?.[1]).toBe('Move strength to Friday');
  });

  it('moves by keyboard to a day of the week before', () => {
    const { propose, onMoved } = show('2026-12-14-run-1');
    const sunday = day('Sunday 13 Dec');
    sunday.focus();
    expect(document.activeElement).toBe(sunday);
    // Enter on a button clicks it
    fireEvent.click(sunday, { detail: 0 });
    const [proposal, label, afterApply] = propose.mock.calls[0] as [
      Proposal,
      string,
      (plan: Plan) => void,
    ];
    expect(label).toBe('Move Long run to Sun 13 Dec');
    expect(proposal.weekChanges?.map((w) => w.index)).toEqual([3, 4]);
    // The page follows it
    afterApply(proposal.proposed);
    expect(onMoved).toHaveBeenCalledExactlyOnceWith('2026-12-13-run-1');
  });

  it.each([
    ['run', '2026-12-26-run-1', 'Friday 25 Dec'],
    ['strength', '2026-12-16-strength-1', 'Friday 18 Dec'],
  ] as const)('after Apply names the moved %s session’s new id', (kind, id, friday) => {
    const { propose, onMoved } = show(id);
    fireEvent.click(day(friday));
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
    fireEvent.click(day('Sunday 13 Dec'));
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
    fireEvent.click(day('Sunday 13 Dec'));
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
        pendingIds={[]}
        propose={vi.fn()}
        onMoved={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(days().at(-1)?.textContent).toContain('9.3\u00a0mi race');
    expectNoKm();
  });
});
