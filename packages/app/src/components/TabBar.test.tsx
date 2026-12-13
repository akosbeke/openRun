import { render, screen } from '@testing-library/react';
import { TabBar } from './TabBar';

describe('TabBar', () => {
  it('shows Today, Plan and Activity', () => {
    render(<TabBar active="activity" date="2026-12-13" />);
    const links = screen.getAllByRole('link');
    expect(links.map((a) => a.textContent)).toEqual(['Today', 'Plan', 'Activity']);
    const activity = screen.getByRole('link', { name: 'Activity' });
    expect(activity.getAttribute('href')).toBe('#/activity?date=2026-12-13');
    expect(activity.getAttribute('aria-current')).toBe('page');
  });
});
