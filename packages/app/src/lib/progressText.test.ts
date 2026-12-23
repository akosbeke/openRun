import { textFor } from '@plansays/text';
import type { VolumeRun } from '@plansays/engine';
import { monthLine, runName } from './progressText';

const text = textFor('en');

const run = (date: VolumeRun['date'], km: number): VolumeRun => ({
  date,
  distanceM: km * 1000,
  movingS: 3000,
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
