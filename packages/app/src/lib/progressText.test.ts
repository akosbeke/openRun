import { textFor } from '@openrun/text';
import { RECORD_DISTANCES_M, periodVolume } from '@openrun/engine';
import type { VolumePeriod, VolumeRun } from '@openrun/engine';
import { monthLine, runName } from './progressText';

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
