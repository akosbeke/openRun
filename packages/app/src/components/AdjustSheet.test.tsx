import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { vi } from 'vitest';
import { fixturePlans } from '../test/plans';
import { AdjustSheet } from './AdjustSheet';

const LIFE = [
  'Not feeling 100% Easier sessions for 3–14 days',
  'Going away Rest or easy runs, then a gentle return',
  'At altitude Eases the paces up high',
];
const ACTIVITY = 'Activity A hike, a ride, a ski day';
const DAYS = 'Running days Days, long run, runs per week';
const STYLE = 'Volume and difficulty Steady to challenging';
const RACE_TIME = 'Race time Your paces follow';

const callbacks = () =>
  ({
    onClose: vi.fn(),
    onRaceTime: vi.fn(),
    onAway: vi.fn(),
    onAltitude: vi.fn(),
    onEase: vi.fn(),
    onTuneUp: vi.fn(),
    onActivity: vi.fn(),
    onDays: vi.fn(),
    onStyle: vi.fn(),
    onGoal: vi.fn(),
  }) satisfies Omit<ComponentProps<typeof AdjustSheet>, 'plan'>;

const sheet = (plan = fixturePlans.benchmark) => {
  const on = callbacks();
  render(<AdjustSheet plan={plan} {...on} />);
  return on;
};

// Each group's heading with the rows of its list
const groups = () =>
  screen.getAllByRole('heading', { level: 3 }).map(({ textContent }) => [
    textContent,
    within(screen.getByRole('list', { name: textContent ?? '' }))
      .getAllByRole('button')
      .map((b) => b.textContent?.trim()),
  ]);

const option = (title: string) =>
  screen.getByRole<HTMLButtonElement>('button', { name: new RegExp(`^${title} `) });

describe('AdjustSheet', () => {
  it('says under its title that every change is shown first', () => {
    sheet();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Adjust your plan' }).nextElementSibling
        ?.textContent,
    ).toBe('You see every change before it happens.');
  });

  it('lists the options of a race plan in three groups', () => {
    sheet();
    expect(groups()).toEqual([
      ['Life gets in the way', LIFE],
      ['Add something', ['Tune-up race Taper and recover around it', ACTIVITY]],
      ['Change the plan', [DAYS, STYLE, RACE_TIME, "Goal time For race day. Paces don't change"]],
    ]);
  });

  it('has no Goal time without a race, and its tune-up race is off', () => {
    const { onTuneUp } = sheet(fixturePlans.baseOpenEnded);
    expect(groups()).toEqual([
      ['Life gets in the way', LIFE],
      ['Add something', ['Tune-up race Only for plans with a goal race.', ACTIVITY]],
      ['Change the plan', [DAYS, STYLE, RACE_TIME]],
    ]);
    expect(option('Tune-up race').disabled).toBe(true);
    fireEvent.click(option('Tune-up race'));
    expect(onTuneUp).not.toHaveBeenCalled();
  });

  it('has no Race time for a run/walk plan', () => {
    sheet(fixturePlans.runWalkFirstTimer);
    expect(groups().at(-1)).toEqual(['Change the plan', [DAYS, STYLE]]);
  });

  it.each([
    ['Not feeling 100%', 'onEase'],
    ['Going away', 'onAway'],
    ['At altitude', 'onAltitude'],
    ['Tune-up race', 'onTuneUp'],
    ['Activity', 'onActivity'],
    ['Running days', 'onDays'],
    ['Volume and difficulty', 'onStyle'],
    ['Race time', 'onRaceTime'],
    ['Goal time', 'onGoal'],
  ] as const)('%s opens its own sheet', (title, name) => {
    const on = sheet();
    fireEvent.click(option(title));
    for (const [other, open] of Object.entries(on))
      expect(open).toHaveBeenCalledTimes(other === name ? 1 : 0);
  });

  it.each(['baseOpenEnded', 'runWalkFirstTimer', 'recoveryAfterMarathon'] as const)(
    'can change the days and add an activity for the %s plan',
    (id) => {
      const on = sheet(fixturePlans[id]);
      fireEvent.click(option('Running days'));
      expect(on.onDays).toHaveBeenCalledOnce();
      fireEvent.click(option('Activity'));
      expect(on.onActivity).toHaveBeenCalledOnce();
    },
  );
});
