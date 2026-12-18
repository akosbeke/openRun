import { render, screen } from '@testing-library/react';
import { ACTIVITY_TYPES } from '@openrun/engine';
import type { ActivityRecord } from '@openrun/engine';
import { expectNoKm, renderInMiles } from '../test/miles';
import { ActivityRow } from './ActivityRow';

const hike: ActivityRecord = {
  id: 'hike-1',
  source: { bundleId: 'com.apple.health.test', app: 'Workout' },
  start: '2026-12-13T08:00:00.000Z',
  end: '2026-12-13T11:02:00.000Z',
  date: '2026-12-13',
  type: 'hike',
  durationS: 10920,
  distanceM: 12000,
  avgHr: 118.4,
  maxHr: 151,
  ascentM: 640.2,
};
const yoga: ActivityRecord = {
  id: 'yoga-1',
  source: { bundleId: 'com.apple.health.test', app: 'Workout' },
  start: '2026-12-16T18:00:00.000Z',
  end: '2026-12-16T18:30:00.000Z',
  date: '2026-12-16',
  type: 'yoga',
  durationS: 1800,
};

const show = (activity: ActivityRecord, dated?: boolean) =>
  render(
    <ul>
      <ActivityRow activity={activity} {...(dated !== undefined && { dated })} />
    </ul>,
  );
const row = () => screen.getByRole('listitem');

describe('ActivityRow', () => {
  it('shows name, date, distance, duration, climb and average heart rate', () => {
    show(hike);
    expect(screen.getByText('Hike')).toBeTruthy();
    expect(screen.getByText('Sun 13 Dec')).toBeTruthy();
    expect(screen.getByText('12.00 km')).toBeTruthy();
    expect(screen.getByText('3 h 02')).toBeTruthy();
    expect(screen.getByText('640 m climb · 118 bpm')).toBeTruthy();
  });

  it('shows the distance in the runner’s unit', () => {
    renderInMiles(
      <ul>
        <ActivityRow activity={hike} />
      </ul>,
    );
    expect(screen.getByText('7.46 mi')).toBeTruthy();
    expect(screen.getByText('2100 ft climb · 118 bpm')).toBeTruthy();
    expectNoKm();
  });

  it('shows no distance, heart rate or climb a yoga session doesn’t have', () => {
    show(yoga);
    expect(row().textContent).toBe('YogaWed 16 Dec30 min');
    expect(row().textContent).not.toMatch(/km|bpm|climb|–/);
  });

  it('shows the duration once when there is no distance', () => {
    show({ ...yoga, avgHr: 92 });
    expect(screen.getAllByText('30 min')).toHaveLength(1);
    expect(screen.getByText('92 bpm')).toBeTruthy();
  });

  it('leaves out a distance or climb that rounds to nothing', () => {
    show({ ...yoga, distanceM: 2, ascentM: 0.2 });
    expect(row().textContent).toBe('YogaWed 16 Dec30 min');
  });

  it('leaves the date out on its own day', () => {
    show(hike, false);
    expect(screen.queryByText('Sun 13 Dec')).toBeNull();
    expect(screen.getByText('640 m climb · 118 bpm')).toBeTruthy();
  });

  it('is not a link', () => {
    show(hike);
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it.each(ACTIVITY_TYPES)('draws a glyph for %s', (type) => {
    const { container } = show({ ...yoga, type });
    expect(container.querySelector('.activity-glyph svg')?.innerHTML).not.toBe('');
  });
});
