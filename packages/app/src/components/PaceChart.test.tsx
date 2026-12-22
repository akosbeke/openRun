import { act, render, screen } from '@testing-library/react';
import { expectNoKm, renderInMiles } from '../test/miles';
import { afterEach, vi } from 'vitest';
import { PaceChart } from './PaceChart';
import type { Paced } from './PaceChart';

const session: Paced = {
  sessionId: '2026-12-10-run-1',
  date: '2026-12-10',
  nameId: 'tempo-continuous',
  kind: 'speed',
  effort: 6,
  reps: { fastestKph: 12, slowestKph: 11.6, bands: [{ minKph: 11.4, maxKph: 12.1 }] },
};

const bar = () => {
  const rect = screen.getByTestId('pace-bar');
  return [rect.getAttribute('y'), rect.getAttribute('height')];
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('PaceChart', () => {
  it('is a stop for the keyboard only while it scrolls sideways', () => {
    let resize = () => {};
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resize = callback;
        }
        observe = vi.fn();
        disconnect = vi.fn();
      },
    );
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(500);
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(343);
    render(<PaceChart sessions={[session]} />);
    act(() => resize());
    // One name, for the part that takes the focus
    const chart = screen.getByRole('group', { name: 'Rep speeds against the target band' });
    expect(chart.tabIndex).toBe(0);
    expect(chart.className).toBe('pace-chart');
    expect(screen.getAllByRole('group')).toHaveLength(1);
    width.mockReturnValue(500);
    act(() => resize());
    expect(chart.hasAttribute('tabindex')).toBe(false);
  });

  it('reads speeds in mph for miles, with the marks in the same place', () => {
    const { unmount } = render(<PaceChart sessions={[session]} />);
    expect(screen.getByTestId('pace-column').getAttribute('aria-label')).toBe(
      '10 Dec, effort 6: 11.6–12.0 km/h against 11.4–12.1 km/h',
    );
    const inKm = bar();
    unmount();
    renderInMiles(<PaceChart sessions={[session]} />);
    expect(screen.getByTestId('pace-column').getAttribute('aria-label')).toBe(
      '10 Dec, effort 6: 7.2–7.5 mph against 7.1–7.5 mph',
    );
    expect(bar()).toEqual(inKm);
    expectNoKm();
  });
});
