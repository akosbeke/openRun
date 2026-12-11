import { fireEvent, render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import { DayPicker, toggleDay } from './DayPicker';

describe('DayPicker', () => {
  it('shows seven days from Monday with the selected ones pressed', () => {
    render(<DayPicker label="Days you can run" selected={['tue', 'sun']} onToggle={vi.fn()} />);
    const days = screen.getAllByRole('button');
    expect(days.map((d) => d.getAttribute('aria-label'))).toEqual([
      'Monday',
      'Tuesday',
      'Wednesday',
      'Thursday',
      'Friday',
      'Saturday',
      'Sunday',
    ]);
    expect(days.map((d) => d.getAttribute('aria-pressed'))).toEqual([
      'false',
      'true',
      'false',
      'false',
      'false',
      'false',
      'true',
    ]);
    expect(screen.getByRole('group', { name: 'Days you can run' })).toBeTruthy();
  });

  it('reports the tapped day and blocks disabled days', () => {
    const onToggle = vi.fn();
    render(<DayPicker label="Long run day" selected={[]} disabled={['mon']} onToggle={onToggle} />);
    fireEvent.click(screen.getByRole('button', { name: 'Saturday' }));
    expect(onToggle).toHaveBeenCalledWith('sat');
    expect((screen.getByRole('button', { name: 'Monday' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });
});

describe('toggleDay', () => {
  it('adds a day in week order and removes a selected one', () => {
    expect(toggleDay(['sun', 'tue'], 'mon')).toEqual(['mon', 'tue', 'sun']);
    expect(toggleDay(['mon', 'tue'], 'mon')).toEqual(['tue']);
  });
});
