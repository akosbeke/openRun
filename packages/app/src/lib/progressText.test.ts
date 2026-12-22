import { textFor } from '@openrun/text';
import { RECORD_DISTANCES_M, periodVolume } from '@openrun/engine';
import type { VolumePeriod, VolumeRun } from '@openrun/engine';
import { bucketLabel, monthLine, runName, volumeLabel } from './progressText';

const text = textFor('en');

const run = (date: VolumeRun['date'], km: number): VolumeRun => ({
  date,
  distanceM: km * 1000,
  movingS: 3000,
});

const volume = (runs: VolumeRun[], period: VolumePeriod, anchor: VolumeRun['date']) =>
  periodVolume(runs, period, anchor, '2026-12-15');

describe('the title of a period', () => {
  it('names the week, month, year and all time', () => {
    expect(text.progress.volume.title('week', volume([], 'week', '2026-12-10'))).toBe('7–13 Dec');
    expect(text.progress.volume.title('week', volume([], 'week', '2026-12-30'))).toBe(
      '28 Dec–3 Jan',
    );
    expect(text.progress.volume.title('month', volume([], 'month', '2026-12-10'))).toBe(
      'December 2026',
    );
    expect(text.progress.volume.title('year', volume([], 'year', '2026-12-10'))).toBe('2026');
    expect(text.progress.volume.title('all', volume([], 'all', '2026-12-10'))).toBe('All time');
  });
});

describe('bucketLabel', () => {
  it('labels days, weeks, months and years', () => {
    const label = (period: VolumePeriod, anchor: VolumeRun['date']) =>
      volume([], period, anchor).buckets.map((b) => bucketLabel(period, b, 7, text));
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
    expect(bucketLabel('all', first, 7, text)).toBe('2016');
    expect(bucketLabel('all', first, 8, text)).toBe('16');
  });
});

describe('monthLine', () => {
  const runs = [run('2026-12-02', 10), run('2026-12-04', 42.5), run('2026-11-30', 7)];
  it('adds up the month of today', () => {
    expect(monthLine(runs, '2026-12-15', 'km', text)).toBe('52.5 km in December');
  });
  it('is in miles for miles', () => {
    expect(monthLine(runs, '2026-12-15', 'mi', text)).toBe('32.6 mi in December');
  });
  it('is undefined without a run this month', () => {
    expect(monthLine(runs, '2027-01-02', 'km', text)).toBeUndefined();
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
    expect(volumeLabel('week', volume(runs, 'week', '2026-12-10'), 'km', text)).toBe(
      'Kilometres per day, 7–13 Dec: Monday 13, Wednesday 8, Thursday 8.3, Sunday 5',
    );
  });

  it('lists each week in a month and leaves out future weeks', () => {
    const runs = [run('2026-12-02', 18.2), run('2026-12-08', 34.3)];
    expect(volumeLabel('month', volume(runs, 'month', '2026-12-10'), 'km', text)).toBe(
      'Kilometres per week, December 2026: week of 1 Dec 18.2, week of 7 Dec 34.3',
    );
  });

  it('lists each month in a year', () => {
    const runs = [run('2026-01-10', 62), run('2026-02-10', 70)];
    expect(volumeLabel('year', volume(runs, 'year', '2026-12-10'), 'km', text)).toBe(
      'Kilometres per month, 2026: January 62, February 70',
    );
  });

  it('lists each year in all time', () => {
    const runs = [run('2024-05-01', 40), run('2026-05-01', 1190)];
    expect(volumeLabel('all', volume(runs, 'all', '2026-12-10'), 'km', text)).toBe(
      'Kilometres per year, all time: 2024 40, 2026 1190',
    );
  });

  it('counts in miles', () => {
    const runs = [run('2026-12-07', 16.09344), run('2026-12-09', 8)];
    expect(volumeLabel('week', volume(runs, 'week', '2026-12-10'), 'mi', text)).toBe(
      'Miles per day, 7–13 Dec: Monday 10, Wednesday 5',
    );
  });

  it('says no runs when nothing was run', () => {
    expect(volumeLabel('week', volume([], 'week', '2026-12-15'), 'km', text)).toBe(
      'Kilometres per day, 14–20 Dec: no runs',
    );
  });
});

describe('runName', () => {
  const apple = { bundleId: 'com.apple.health.X' };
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

describe('the name of a record', () => {
  it('names each record distance', () => {
    expect(RECORD_DISTANCES_M.map((m) => text.progress.records.distance(m))).toEqual([
      '1K',
      '1 mile',
      '5K',
      '10K',
      'Half marathon',
      'Marathon',
    ]);
  });

  it('rejects a distance that is not a record distance', () => {
    expect(() => text.progress.records.distance(3000)).toThrow();
  });
});

describe('the date of a record', () => {
  it('leaves the year off in the current year', () => {
    expect(text.progress.records.date('2026-11-14', '2026-12-15')).toBe('14 Nov');
  });

  it('adds the year for an earlier year', () => {
    expect(text.progress.records.date('2024-11-14', '2026-12-15')).toBe('14 Nov 2024');
  });
});
