import { periodVolume } from '@openrun/engine';
import type { VolumePeriod, VolumeRun } from '@openrun/engine';
import { bucketLabel, formatHours, formatVolumeKm, periodTitle, volumeLabel } from './progressText';

const run = (date: VolumeRun['date'], km: number): VolumeRun => ({
  date,
  distanceM: km * 1000,
  movingS: 3000,
});

const volume = (runs: VolumeRun[], period: VolumePeriod, anchor: VolumeRun['date']) =>
  periodVolume(runs, period, anchor, '2026-12-15');

describe('formatVolumeKm', () => {
  it('shows one decimal under 100 km and whole grouped numbers from 100 km', () => {
    expect(formatVolumeKm(34340)).toBe('34.3');
    expect(formatVolumeKm(99949)).toBe('99.9');
    expect(formatVolumeKm(1418200)).toBe('1,418');
  });
});

describe('formatHours', () => {
  it('shows h:mm from rounded minutes', () => {
    expect(formatHours(19320)).toBe('5:22');
    expect(formatHours(526800)).toBe('146:20');
    expect(formatHours(29)).toBe('0:00');
  });
});

describe('periodTitle', () => {
  it('names the week, month, year and all time', () => {
    expect(periodTitle('week', volume([], 'week', '2026-12-10'))).toBe('7–13 Dec');
    expect(periodTitle('week', volume([], 'week', '2026-12-30'))).toBe('28 Dec–3 Jan');
    expect(periodTitle('month', volume([], 'month', '2026-12-10'))).toBe('December 2026');
    expect(periodTitle('year', volume([], 'year', '2026-12-10'))).toBe('2026');
    expect(periodTitle('all', volume([], 'all', '2026-12-10'))).toBe('All time');
  });
});

describe('bucketLabel', () => {
  it('labels days, weeks, months and years', () => {
    const label = (period: VolumePeriod, anchor: VolumeRun['date']) =>
      volume([], period, anchor).buckets.map((b) => bucketLabel(period, b));
    expect(label('week', '2026-12-10')[0]).toBe('Mon');
    expect(label('month', '2026-12-10')[1]).toBe('7 Dec');
    expect(label('year', '2026-12-10').at(-1)).toBe('D');
    expect(label('all', '2026-12-10')).toEqual(['2026']);
  });
});

describe('volumeLabel', () => {
  it('lists each day with distance in a week', () => {
    const runs = [
      run('2026-12-07', 13),
      run('2026-12-09', 8),
      run('2026-12-10', 8.3),
      run('2026-12-13', 5),
    ];
    expect(volumeLabel('week', volume(runs, 'week', '2026-12-10'))).toBe(
      'Kilometres per day, 7–13 Dec: Monday 13, Wednesday 8, Thursday 8.3, Sunday 5',
    );
  });

  it('lists each week in a month and leaves out future weeks', () => {
    const runs = [run('2026-12-02', 18.2), run('2026-12-08', 34.3)];
    expect(volumeLabel('month', volume(runs, 'month', '2026-12-10'))).toBe(
      'Kilometres per week, December 2026: week of 1 Dec 18.2, week of 7 Dec 34.3',
    );
  });

  it('lists each month in a year', () => {
    const runs = [run('2026-01-10', 62), run('2026-02-10', 70)];
    expect(volumeLabel('year', volume(runs, 'year', '2026-12-10'))).toBe(
      'Kilometres per month, 2026: January 62, February 70',
    );
  });

  it('lists each year in all time', () => {
    const runs = [run('2024-05-01', 40), run('2026-05-01', 1190)];
    expect(volumeLabel('all', volume(runs, 'all', '2026-12-10'))).toBe(
      'Kilometres per year, all time: 2024 40, 2026 1190',
    );
  });

  it('says no runs when nothing was run', () => {
    expect(volumeLabel('week', volume([], 'week', '2026-12-15'))).toBe(
      'Kilometres per day, 14–20 Dec: no runs',
    );
  });
});
