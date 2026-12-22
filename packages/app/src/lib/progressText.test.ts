import { textFor } from '@openrun/text';
import { RECORD_DISTANCES_M, periodVolume } from '@openrun/engine';
import type { VolumePeriod, VolumeRun } from '@openrun/engine';
import {
  bucketLabel,
  formatHours,
  formatVolume,
  longestText,
  monthLine,
  periodTitle,
  recordDate,
  recordName,
  runName,
  volumeLabel,
} from './progressText';

const text = textFor('en');

const run = (date: VolumeRun['date'], km: number): VolumeRun => ({
  date,
  distanceM: km * 1000,
  movingS: 3000,
});

const volume = (runs: VolumeRun[], period: VolumePeriod, anchor: VolumeRun['date']) =>
  periodVolume(runs, period, anchor, '2026-12-15');

describe('formatVolume', () => {
  it('shows one decimal under 100 km and whole grouped numbers from 100 km', () => {
    expect(formatVolume(34340, 'km')).toBe('34.3');
    expect(formatVolume(99949, 'km')).toBe('99.9');
    expect(formatVolume(1418200, 'km')).toBe('1,418');
  });
});

describe('formatVolume in miles', () => {
  it('shows one decimal under 100 miles and whole grouped numbers from 100 miles', () => {
    expect(formatVolume(34340, 'mi')).toBe('21.3');
    expect(formatVolume(160_900, 'mi')).toBe('100');
    expect(formatVolume(1_931_212.8, 'mi')).toBe('1,200');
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
      volume([], period, anchor).buckets.map((b) => bucketLabel(period, b, 7));
    expect(label('week', '2026-12-10')[0]).toBe('Mon');
    expect(label('month', '2026-12-10')[1]).toBe('7 Dec');
    expect(label('year', '2026-12-10').at(-1)).toBe('D');
    expect(label('all', '2026-12-10')).toEqual(['2026']);
  });
});

describe('bucketLabel with many years', () => {
  const [first] = volume([run('2016-03-01', 5)], 'all', '2026-12-10').buckets;
  it('keeps the year up to seven bars and shortens it from eight', () => {
    if (first === undefined) throw new Error('No bucket');
    expect(bucketLabel('all', first, 7)).toBe('2016');
    expect(bucketLabel('all', first, 8)).toBe('16');
  });
});

describe('monthLine', () => {
  const runs = [run('2026-12-02', 10), run('2026-12-04', 42.5), run('2026-11-30', 7)];
  it('adds up the month of today', () => {
    expect(monthLine(runs, '2026-12-15', 'km')).toBe('52.5 km in December');
  });
  it('is in miles for miles', () => {
    expect(monthLine(runs, '2026-12-15', 'mi')).toBe('32.6 mi in December');
  });
  it('is undefined without a run this month', () => {
    expect(monthLine(runs, '2027-01-02', 'km')).toBeUndefined();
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
    expect(volumeLabel('week', volume(runs, 'week', '2026-12-10'), 'km')).toBe(
      'Kilometres per day, 7–13 Dec: Monday 13, Wednesday 8, Thursday 8.3, Sunday 5',
    );
  });

  it('lists each week in a month and leaves out future weeks', () => {
    const runs = [run('2026-12-02', 18.2), run('2026-12-08', 34.3)];
    expect(volumeLabel('month', volume(runs, 'month', '2026-12-10'), 'km')).toBe(
      'Kilometres per week, December 2026: week of 1 Dec 18.2, week of 7 Dec 34.3',
    );
  });

  it('lists each month in a year', () => {
    const runs = [run('2026-01-10', 62), run('2026-02-10', 70)];
    expect(volumeLabel('year', volume(runs, 'year', '2026-12-10'), 'km')).toBe(
      'Kilometres per month, 2026: January 62, February 70',
    );
  });

  it('lists each year in all time', () => {
    const runs = [run('2024-05-01', 40), run('2026-05-01', 1190)];
    expect(volumeLabel('all', volume(runs, 'all', '2026-12-10'), 'km')).toBe(
      'Kilometres per year, all time: 2024 40, 2026 1190',
    );
  });

  it('counts in miles', () => {
    const runs = [run('2026-12-07', 16.09344), run('2026-12-09', 8)];
    expect(volumeLabel('week', volume(runs, 'week', '2026-12-10'), 'mi')).toBe(
      'Miles per day, 7–13 Dec: Monday 10, Wednesday 5',
    );
  });

  it('says no runs when nothing was run', () => {
    expect(volumeLabel('week', volume([], 'week', '2026-12-15'), 'km')).toBe(
      'Kilometres per day, 14–20 Dec: no runs',
    );
  });
});

describe('runName', () => {
  const apple = { bundleId: 'com.apple.health.X', app: 'Workout' };
  const runna = { bundleId: 'com.runna.app', app: 'Runna' };
  const planned = { nameId: 'tempo-split' as const, where: 'outdoors' as const, reps: [] };

  it('uses the session name of a planned run', () => {
    expect(runName({ source: runna, planned }, text)).toBe('Split tempo');
  });

  it('calls an unplanned Apple run Run', () => {
    expect(runName({ source: apple }, text)).toBe('Run');
  });

  it('names the app of an unplanned run from another app', () => {
    expect(runName({ source: runna }, text)).toBe('Run · Runna');
  });
});

describe('recordName', () => {
  it('names each record distance', () => {
    expect(RECORD_DISTANCES_M.map(recordName)).toEqual([
      '1K',
      '1 mile',
      '5K',
      '10K',
      'Half marathon',
      'Marathon',
    ]);
  });

  it('rejects a distance that is not a record distance', () => {
    expect(() => recordName(3000)).toThrow();
  });
});

describe('longestText', () => {
  it('shows the longest run in kilometres', () => {
    expect(longestText(16043, 'km')).toBe('16.0 km');
    expect(longestText(141800, 'km')).toBe('142 km');
  });

  it('shows the longest run in miles', () => {
    expect(longestText(16093.44, 'mi')).toBe('10.0 mi');
  });
});

describe('recordDate', () => {
  it('leaves the year off in the current year', () => {
    expect(recordDate('2026-11-14', '2026-12-15')).toBe('14 Nov');
  });

  it('adds the year for an earlier year', () => {
    expect(recordDate('2024-11-14', '2026-12-15')).toBe('14 Nov 2024');
  });
});
