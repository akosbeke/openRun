import { fireEvent, render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import { WatchPermissionSheet } from './WatchPermissionSheet';

describe('WatchPermissionSheet', () => {
  it('asks for workouts and run read-back in one sheet', () => {
    const onContinue = vi.fn();
    const onNotNow = vi.fn();
    render(<WatchPermissionSheet onContinue={onContinue} onNotNow={onNotNow} />);
    expect(screen.getByRole('heading', { name: 'Runs on your Apple Watch' })).toBeTruthy();
    expect(
      screen.getByText(
        'openRun puts your next week of runs on your Apple Watch, with pace alerts on reps, and reads back the runs you finish to log them.',
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(onContinue).toHaveBeenCalledOnce();
    expect(onNotNow).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(onNotNow).toHaveBeenCalledOnce();
  });

  it('declines when dismissed with Escape', () => {
    const onNotNow = vi.fn();
    render(<WatchPermissionSheet onContinue={vi.fn()} onNotNow={onNotNow} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onNotNow).toHaveBeenCalledOnce();
  });
});
