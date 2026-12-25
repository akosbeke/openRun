import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { logSession } from '@plansays/engine';
import type { IsoDate, Plan } from '@plansays/engine';
import type { StartTime } from '@plansays/training';
import { vi } from 'vitest';
import { findSession } from '../lib/dates';
import { fixturePlans, withActivity, withTuneUp } from '../test/plans';
import { SessionSheet } from './SessionSheet';

const { benchmark } = fixturePlans;
const TODAY = '2026-12-11';

const show = (
  id: string,
  today: IsoDate = TODAY,
  until?: IsoDate,
  plan: Plan = benchmark,
  time?: StartTime,
  pendingIds: readonly string[] = [],
) => {
  const session = findSession(plan, id);
  if (!session) throw new Error(`expected a session ${id}`);
  const onMove = vi.fn();
  const onShorten = vi.fn();
  const onHeat = vi.fn();
  const onStartTime = vi.fn();
  render(
    <SessionSheet
      plan={plan}
      session={session}
      today={today}
      pendingIds={pendingIds}
      {...(until !== undefined && { until })}
      onMove={onMove}
      onShorten={onShorten}
      onHeat={onHeat}
      {...(time !== undefined && { time })}
      onStartTime={onStartTime}
      onClose={vi.fn()}
    />,
  );
  return { onMove, onShorten, onHeat, onStartTime };
};

const options = () =>
  within(screen.getByRole('dialog', { name: 'Change this session' })).getAllByRole('button', {
    name: /^(?!Dismiss)/,
  }) as HTMLButtonElement[];
const rows = () => options().map((b) => [b.textContent, b.disabled]);

describe('SessionSheet', () => {
  it('offers Move and Shorten for an easy run', () => {
    const { onMove, onShorten } = show('2026-12-15-run-1');
    expect(screen.getByRole('heading', { name: 'Change this session' })).toBeTruthy();
    expect(rows()).toEqual([
      ['Move to another day Up to a week earlier or later ', false],
      ['Shorten Same session, less time ', false],
      ['Hot day Eases the paces for the heat ', false],
      ['Start time Not set ', false],
    ]);
    const [move, shorten] = options();
    if (!move || !shorten) throw new Error('expected two rows');
    fireEvent.click(move);
    expect(onMove).toHaveBeenCalledOnce();
    fireEvent.click(shorten);
    expect(onShorten).toHaveBeenCalledOnce();
  });

  it('says a time trial cannot be shortened', () => {
    show('2026-12-17-run-1');
    expect(rows()).toEqual([
      ['Move to another day Up to a week earlier or later ', false],
      ["Shorten A time trial can't be shortened ", true],
      ['Hot day Eases the paces for the heat ', false],
      ['Start time Not set ', false],
    ]);
  });

  it('says a run/walk at one repeat is as short as it goes', () => {
    show('2026-12-22-run-1', TODAY, undefined, fixturePlans.beginner5k);
    expect(rows()).toContainEqual(['Shorten Already as short as it goes ', true]);
  });

  it('offers no Shorten for strength', () => {
    show('2026-12-16-strength-1');
    expect(rows()).toEqual([
      ['Move to another day Up to a week earlier or later ', false],
      ['Start time Not set ', false],
    ]);
  });

  it('offers Hot day for an upcoming run and not for strength', () => {
    const { onHeat } = show('2026-12-15-run-1');
    expect(rows()).toContainEqual(['Hot day Eases the paces for the heat ', false]);
    fireEvent.click(options()[2] as HTMLButtonElement);
    expect(onHeat).toHaveBeenCalledOnce();
    cleanup();
    show('2026-12-16-strength-1');
    expect(screen.queryByRole('button', { name: /^Hot day/ })).toBeNull();
  });

  it('turns Hot day off for a logged run and for a run in the past', () => {
    const run = '2026-12-15-run-1';
    const logged = logSession(
      benchmark,
      { sessionId: run, date: '2026-12-15', status: 'done' },
      '2026-12-15',
    );
    show(run, '2026-12-15', undefined, logged);
    expect(rows()).toContainEqual(['Hot day Already logged ', true]);
    cleanup();
    show(run, '2026-12-16');
    expect(rows()).toContainEqual(['Hot day In the past ', true]);
  });

  it('only lets a start time be set for a treadmill run waiting for its speeds', () => {
    const run = '2026-12-15-run-1';
    show(run, '2026-12-15', undefined, benchmark, undefined, [run]);
    expect(rows()).toEqual([
      ['Move to another day Already recorded ', true],
      ['Shorten Already recorded ', true],
      ['Hot day Already recorded ', true],
      ['Start time Not set ', false],
    ]);
  });

  it('turns Hot day off for a run without pace targets, unless the day is already hot', () => {
    const run = '2026-12-22-run-1';
    const plan = fixturePlans.beginner5k;
    show(run, TODAY, undefined, plan);
    expect(rows()).toContainEqual(['Hot day No pace targets to ease ', true]);
    cleanup();
    const hot = {
      ...plan,
      adjustments: [{ kind: 'heat' as const, date: '2026-12-22', celsius: 27 }],
    };
    show(run, TODAY, undefined, hot);
    expect(rows()).toContainEqual(['Hot day Eases the paces for the heat ', false]);
  });

  it('says when the week has no free day to move to', () => {
    show('2026-12-12-run-1', '2026-12-12', '2026-12-12');
    expect(rows()).toEqual([
      ['Move to another day No free day to move to ', true],
      ['Shorten Same session, less time ', false],
      ['Hot day Eases the paces for the heat ', false],
      ['Start time Not set ', false],
    ]);
  });

  it('shows the start time that is set and opens it', () => {
    const { onStartTime } = show('2026-12-15-run-1', TODAY, undefined, benchmark, '18:00');
    expect(rows()).toContainEqual(['Start time 18:00 ', false]);
    fireEvent.click(screen.getByRole('button', { name: /^Start time/ }));
    expect(onStartTime).toHaveBeenCalledOnce();
  });

  it('offers only a start time for a race, a tune-up and an activity', () => {
    const hiked = withActivity(benchmark, { date: '2026-12-18', type: 'hike', minutes: 90 }, TODAY);
    const raced = withTuneUp(benchmark, { date: '2026-12-19', distanceM: 5000 });
    for (const [plan, kind] of [
      [benchmark, 'race'],
      [hiked, 'activity'],
      [raced, 'tuneUp'],
    ] as const) {
      const session = plan.weeks.flatMap((w) => w.sessions).find((x) => x.kind === kind);
      show(session?.id ?? '', TODAY, undefined, plan);
      expect(rows(), kind).toEqual([['Start time Not set ', false]]);
      cleanup();
    }
  });
});
