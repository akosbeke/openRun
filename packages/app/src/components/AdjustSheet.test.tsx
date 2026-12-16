import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { vi } from 'vitest';
import { fixturePlans } from '../test/plans';
import { AdjustSheet } from './AdjustSheet';

const OPTIONS = [
  ['Going away', 'Holiday or travel. Eases the days around it.'],
  ['Not feeling 100%', 'Easier sessions and no pace targets for 3–14 days.'],
  ['Add a tune-up race', 'Taper and recover around a shorter race.'],
  ['Update race time', 'A new result or a better estimate. Paces follow.'],
  ['Change running days', 'Available days, long-run day, runs per week.'],
  ['Volume and difficulty', 'Steady or progressive, comfortable to challenging.'],
  ['Strength setup', 'Sessions per week, leg-day placement, openGym.'],
] as const;

const option = (title: string) =>
  screen.getByRole('button', { name: new RegExp(`^${title.replace(/[%]/g, '\\$&')}`) });

const ACTIVE = [
  'Going away',
  'Not feeling 100%',
  'Add a tune-up race',
  'Update race time',
  'Change running days',
  'Volume and difficulty',
];

const sheet = (
  plan = fixturePlans.benchmark,
  onRaceTime = vi.fn(),
  onDays = vi.fn(),
  onStyle = vi.fn(),
  onGoal = vi.fn(),
) =>
  render(
    <AdjustSheet
      plan={plan}
      onClose={vi.fn()}
      onRaceTime={onRaceTime}
      onAway={vi.fn()}
      onEase={vi.fn()}
      onTuneUp={vi.fn()}
      onDays={onDays}
      onStyle={onStyle}
      onGoal={onGoal}
    />,
  );

describe('AdjustSheet', () => {
  it('lists the options of a race plan, all active except Strength setup', () => {
    const onRaceTime = vi.fn();
    sheet(fixturePlans.benchmark, onRaceTime);
    expect(screen.getByRole('heading', { name: 'Adjust your plan' })).toBeTruthy();
    expect(screen.getByText('Every change shows a preview before anything moves.')).toBeTruthy();
    for (const [title, desc] of OPTIONS) {
      const button = option(title) as HTMLButtonElement;
      expect(button.textContent).toContain(desc);
      if (ACTIVE.includes(title)) {
        expect(button.disabled).toBe(false);
        expect(button.textContent).not.toContain('Coming later');
      } else {
        expect(button.disabled).toBe(true);
        expect(button.textContent).toContain('Coming later');
      }
    }
    fireEvent.click(option('Update race time'));
    expect(onRaceTime).toHaveBeenCalledOnce();
  });

  it('leaves out Update race time for a run/walk plan', () => {
    sheet(fixturePlans.runWalkFirstTimer);
    expect(screen.queryByRole('button', { name: /^Update race time/ })).toBeNull();
    expect(within(screen.getByRole('list')).getAllByRole('button')).toHaveLength(6);
  });

  it('opens the matching sheet for Going away, Not feeling 100% and Add a tune-up race', () => {
    const onAway = vi.fn();
    const onEase = vi.fn();
    const onTuneUp = vi.fn();
    render(
      <AdjustSheet
        plan={fixturePlans.benchmark}
        onClose={vi.fn()}
        onRaceTime={vi.fn()}
        onAway={onAway}
        onEase={onEase}
        onTuneUp={onTuneUp}
        onDays={vi.fn()}
        onStyle={vi.fn()}
        onGoal={vi.fn()}
      />,
    );
    fireEvent.click(option('Going away'));
    fireEvent.click(option('Not feeling 100%'));
    fireEvent.click(option('Add a tune-up race'));
    expect(onAway).toHaveBeenCalledOnce();
    expect(onEase).toHaveBeenCalledOnce();
    expect(onTuneUp).toHaveBeenCalledOnce();
  });

  it.each(['benchmark', 'baseOpenEnded', 'runWalkFirstTimer', 'recoveryAfterMarathon'] as const)(
    'opens Change running days for the %s plan',
    (id) => {
      const onDays = vi.fn();
      sheet(fixturePlans[id], vi.fn(), onDays);
      fireEvent.click(option('Change running days'));
      expect(onDays).toHaveBeenCalledOnce();
    },
  );

  it('opens Volume and difficulty', () => {
    const onStyle = vi.fn();
    sheet(fixturePlans.benchmark, vi.fn(), vi.fn(), onStyle);
    fireEvent.click(option('Volume and difficulty'));
    expect(onStyle).toHaveBeenCalledOnce();
  });

  it('disables Add a tune-up race for a plan without a goal race', () => {
    sheet(fixturePlans.runWalkFirstTimer);
    const button = option('Add a tune-up race') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.textContent).toContain('Only for plans with a goal race.');
    expect(button.textContent).not.toContain('Coming later');
  });

  it('offers Goal time for race plans only', () => {
    const onGoal = vi.fn();
    sheet(fixturePlans.benchmark, vi.fn(), vi.fn(), vi.fn(), onGoal);
    const button = option('Goal time') as HTMLButtonElement;
    expect(button.textContent).toContain("Set or clear a goal for race day. Paces don't change.");
    fireEvent.click(button);
    expect(onGoal).toHaveBeenCalledOnce();
    cleanup();
    sheet(fixturePlans.baseOpenEnded);
    expect(screen.queryByRole('button', { name: /^Goal time/ })).toBeNull();
  });
});
