import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { TabBar } from './TabBar';

const tapHaptic = vi.hoisted(() => vi.fn());
vi.mock('../lib/haptics', () => ({ tapHaptic }));
afterEach(() => tapHaptic.mockReset());

describe('TabBar', () => {
  it('shows Today, Plan and Activity', () => {
    render(<TabBar active="activity" date="2026-12-13" />);
    const links = screen.getAllByRole('link');
    expect(links.map((a) => a.textContent)).toEqual(['Today', 'Plan', 'Activity']);
    const activity = screen.getByRole('link', { name: 'Activity' });
    expect(activity.getAttribute('href')).toBe('#/activity?date=2026-12-13');
    expect(activity.getAttribute('aria-current')).toBe('page');
  });

  it('gives a light tap on a tab change only', () => {
    render(<TabBar active="activity" date="2026-12-13" />);
    fireEvent.click(screen.getByRole('link', { name: 'Activity' }));
    expect(tapHaptic).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('link', { name: 'Plan' }));
    expect(tapHaptic).toHaveBeenCalledTimes(1);
  });
});
