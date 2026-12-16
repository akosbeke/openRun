import { render, screen } from '@testing-library/react';
import { expectNoKm, renderInMiles } from '../test/miles';
import { PaceChart } from './PaceChart';
import type { Paced } from './PaceChart';

const session: Paced = {
  sessionId: '2026-12-10-run-1',
  date: '2026-12-10',
  name: 'Tempo',
  kind: 'speed',
  effort: 6,
  reps: { fastestKph: 12, slowestKph: 11.6, bands: [{ minKph: 11.4, maxKph: 12.1 }] },
};

const bar = () => {
  const rect = screen.getByTestId('pace-bar');
  return [rect.getAttribute('y'), rect.getAttribute('height')];
};

describe('PaceChart', () => {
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
