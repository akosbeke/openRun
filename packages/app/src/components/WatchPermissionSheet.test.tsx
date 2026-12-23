import { fireEvent, render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import { WatchPermissionSheet } from './WatchPermissionSheet';

describe('WatchPermissionSheet', () => {
  it('asks for workouts and run read-back in one sheet', () => {
    const onContinue = vi.fn();
    const onNotNow = vi.fn();
    render(
      <WatchPermissionSheet watchDenied={false} onContinue={onContinue} onNotNow={onNotNow} />,
    );
    expect(screen.getByRole('heading', { name: 'Runs on your Apple Watch' })).toBeTruthy();
    expect(
      screen.getByText(
        'Plan Says Run puts your next week of runs on your Apple Watch, with pace alerts on reps, and reads back the runs you finish to log them.',
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(onContinue).toHaveBeenCalledOnce();
    expect(onNotNow).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(onNotNow).toHaveBeenCalledOnce();
  });

  it('promises no runs on a watch that refused them', () => {
    render(<WatchPermissionSheet watchDenied onContinue={vi.fn()} onNotNow={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Runs on your Apple Watch' })).toBeTruthy();
    expect(
      screen.getByText('Plan Says Run reads back the runs you finish to log them in your plan.'),
    ).toBeTruthy();
    expect(
      screen.getByText(
        'Workouts on your Watch stay off. Allow them in the Watch app: Apps › Workout › Connected Apps.',
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/puts your next week of runs/)).toBeNull();
  });

  it('asks only for finished runs without a watch', () => {
    render(
      <WatchPermissionSheet watchDenied={false} noWatch onContinue={vi.fn()} onNotNow={vi.fn()} />,
    );
    expect(screen.getByRole('heading', { name: 'Your finished runs' })).toBeTruthy();
    expect(
      screen.getByText(
        'Plan Says Run reads the runs you finish from Apple Health, whichever app saved them there. You can then link each one to your plan.',
      ),
    ).toBeTruthy();
    expect(document.body.textContent).not.toContain('Watch');
  });

  it('declines when dismissed with Escape', () => {
    const onNotNow = vi.fn();
    render(<WatchPermissionSheet watchDenied={false} onContinue={vi.fn()} onNotNow={onNotNow} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onNotNow).toHaveBeenCalledOnce();
  });
});
