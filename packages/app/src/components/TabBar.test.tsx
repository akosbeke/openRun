import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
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

  it('marks no tab as open on another page', () => {
    render(<TabBar active={undefined} date="2026-12-13" />);
    for (const link of screen.getAllByRole('link'))
      expect(link.getAttribute('aria-current')).toBeNull();
  });

  it('gives a light tap on every tab', () => {
    render(<TabBar active="activity" date="2026-12-13" />);
    fireEvent.click(screen.getByRole('link', { name: 'Activity' }));
    fireEvent.click(screen.getByRole('link', { name: 'Plan' }));
    expect(tapHaptic).toHaveBeenCalledTimes(2);
  });

  describe('scroll', () => {
    const scrollTo = vi.fn();
    const reduced = (matches: boolean) =>
      vi.spyOn(window, 'matchMedia').mockReturnValue({ matches } as MediaQueryList);
    beforeEach(() => vi.spyOn(window, 'scrollTo').mockImplementation(scrollTo));
    afterEach(() => {
      vi.restoreAllMocks();
      scrollTo.mockReset();
    });

    it('scrolls the page smoothly to the top on a tap of the current tab', () => {
      reduced(false);
      render(<TabBar active="plan" date="2026-12-13" />);
      fireEvent.click(screen.getByRole('link', { name: 'Plan' }));
      expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
    });

    it('jumps to the top with reduced motion', () => {
      reduced(true);
      render(<TabBar active="plan" date="2026-12-13" />);
      fireEvent.click(screen.getByRole('link', { name: 'Plan' }));
      expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'instant' });
    });

    it('leaves the scroll alone on a tap of another tab', () => {
      reduced(false);
      render(<TabBar active="plan" date="2026-12-13" />);
      fireEvent.click(screen.getByRole('link', { name: 'Today' }));
      expect(scrollTo).not.toHaveBeenCalled();
    });
  });
});
