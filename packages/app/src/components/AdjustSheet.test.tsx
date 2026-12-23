import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { vi } from 'vitest';
import { fixturePlans } from '../test/plans';
import { AdjustSheet } from './AdjustSheet';

const OPTIONS = [
  ['Going away', 'Rest or easy runs, then a gentle return'],
  ['At altitude', 'Eases the paces up high'],
  ['Not feeling 100%', 'Easier sessions for 3–14 days'],
  ['Add a tune-up race', 'Taper and recover around it'],
  ['Add an activity', 'A hike, a ride, a ski day'],
  ['Update race time', 'Your paces follow'],
  ['Goal time', "For race day. Paces don't change"],
  ['Change running days', 'Days, long run, runs per week'],
  ['Volume and difficulty', 'Steady to challenging'],
  ['Strength setup', 'Coming later'],
] as const;

const options = () =>
  within(screen.getByRole('list')).getAllByRole('button') as HTMLButtonElement[];
const option = (title: string) =>
  within(screen.getByRole('list')).getByRole('button', { name: new RegExp(`^${title}`) });

const sheet = (
  plan = fixturePlans.benchmark,
  onRaceTime = vi.fn(),
  onDays = vi.fn(),
  onStyle = vi.fn(),
  onGoal = vi.fn(),
  onAltitude = vi.fn(),
  onActivity = vi.fn(),
) =>
  render(
    <AdjustSheet
      plan={plan}
      onClose={vi.fn()}
      onRaceTime={onRaceTime}
      onAway={vi.fn()}
      onAltitude={onAltitude}
      onEase={vi.fn()}
      onTuneUp={vi.fn()}
      onActivity={onActivity}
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
    expect(screen.getByText('You see every change before it happens.')).toBeTruthy();
    expect(options().map((b) => b.textContent)).toEqual(
      OPTIONS.map(([title, sub]) => `${title} ${sub} `),
    );
    expect(options().map((b) => b.disabled)).toEqual(
      OPTIONS.map(([title]) => title === 'Strength setup'),
    );
    fireEvent.click(option('Update race time'));
    expect(onRaceTime).toHaveBeenCalledOnce();
  });

  it('opens At altitude from its row', () => {
    const onAltitude = vi.fn();
    sheet(fixturePlans.benchmark, vi.fn(), vi.fn(), vi.fn(), vi.fn(), onAltitude);
    fireEvent.click(option('At altitude'));
    expect(onAltitude).toHaveBeenCalledOnce();
  });

  it('leaves out Update race time for a run/walk plan', () => {
    sheet(fixturePlans.runWalkFirstTimer);
    expect(screen.queryByRole('button', { name: /^Update race time/ })).toBeNull();
    expect(options()).toHaveLength(8);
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
        onAltitude={vi.fn()}
        onEase={onEase}
        onTuneUp={onTuneUp}
        onActivity={vi.fn()}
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

  it.each(['benchmark', 'baseOpenEnded', 'runWalkFirstTimer', 'recoveryAfterMarathon'] as const)(
    'opens Add an activity for the %s plan',
    (id) => {
      const onActivity = vi.fn();
      sheet(fixturePlans[id], vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn(), onActivity);
      fireEvent.click(option('Add an activity'));
      expect(onActivity).toHaveBeenCalledOnce();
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
    expect(button.textContent).not.toContain('Taper and recover');
  });

  it('offers Goal time for race plans only', () => {
    const onGoal = vi.fn();
    sheet(fixturePlans.benchmark, vi.fn(), vi.fn(), vi.fn(), onGoal);
    fireEvent.click(option('Goal time'));
    expect(onGoal).toHaveBeenCalledOnce();
    cleanup();
    sheet(fixturePlans.baseOpenEnded);
    expect(screen.queryByRole('button', { name: /^Goal time/ })).toBeNull();
  });
});
