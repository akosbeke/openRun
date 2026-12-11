import { fireEvent, render, screen } from '@testing-library/react';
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

describe('AdjustSheet', () => {
  it('lists the seven options, with only Update race time active', () => {
    const onRaceTime = vi.fn();
    render(<AdjustSheet plan={fixturePlans.benchmark} onClose={vi.fn()} onRaceTime={onRaceTime} />);
    expect(screen.getByRole('heading', { name: 'Adjust your plan' })).toBeTruthy();
    expect(screen.getByText('Every change shows a preview before anything moves.')).toBeTruthy();
    for (const [title, desc] of OPTIONS) {
      const button = option(title) as HTMLButtonElement;
      expect(button.textContent).toContain(desc);
      if (title === 'Update race time') {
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
    render(
      <AdjustSheet plan={fixturePlans.runWalkFirstTimer} onClose={vi.fn()} onRaceTime={vi.fn()} />,
    );
    expect(screen.queryByRole('button', { name: /^Update race time/ })).toBeNull();
    expect(screen.getAllByRole('button')).toHaveLength(6);
  });
});
