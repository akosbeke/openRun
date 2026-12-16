import { render, screen } from '@testing-library/react';
import { RECORD_DISTANCES_M, summarize } from '@openrun/engine';
import type { PersonalRecords, RunRecord, RunSummary } from '@openrun/engine';
import runFixture from '../test/fixtures/run.json';
import { expectNoKm, renderInMiles } from '../test/miles';
import { Records } from './Records';

const base = summarize(runFixture as RunRecord);
const run = (id: string, date: RunSummary['date'], distanceM: number): RunSummary => ({
  ...structuredClone(base),
  id,
  date,
  distanceM,
});

const trial = run('trial', '2026-11-14', 10000);
const other = {
  ...run('a/b', '2026-11-29', 16000),
  source: { bundleId: 'com.runna.app', app: 'Runna' },
};
delete (other as { planned?: unknown }).planned;

const records: PersonalRecords<RunSummary> = {
  distances: RECORD_DISTANCES_M.map((distanceM) =>
    distanceM <= 10000 ? { distanceM, best: { timeS: 1571, run: trial } } : { distanceM },
  ),
  longest: other,
};

const show = (r: PersonalRecords<RunSummary> = records, pending = false) =>
  render(<Records records={r} pending={pending} date="2026-12-15" today="2026-12-15" />);

describe('Records', () => {
  it('lists every distance with its run', () => {
    show();
    expect(screen.getByRole('link', { name: 'Activity' }).getAttribute('href')).toBe(
      '#/activity?date=2026-12-15',
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Records' })).toBeTruthy();
    expect(
      screen.getByText(
        'Your fastest time over each distance, found inside any outdoor run, from openRun or another app.',
      ),
    ).toBeTruthy();
    expect(screen.getAllByRole('columnheader').map((c) => c.textContent)).toEqual([
      'Distance',
      'Time',
      'Run',
    ]);
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows.map((r) => r.textContent)).toEqual([
      '1K26:11Tempo 2-1-114 Nov',
      '1 mile26:11Tempo 2-1-114 Nov',
      '5K26:11Tempo 2-1-114 Nov',
      '10K26:11Tempo 2-1-114 Nov',
      'Half marathon–No run this long yet',
      'Marathon–No run this long yet',
      'Longest run16.0 kmRun · Runna29 Nov',
    ]);
    expect(
      screen.getAllByRole('link', { name: 'Tempo 2-1-1 14 Nov' })[0]?.getAttribute('href'),
    ).toBe('#/run/trial?date=2026-12-15');
    expect(screen.getByRole('link', { name: 'Run · Runna 29 Nov' }).getAttribute('href')).toBe(
      '#/run/a%2Fb?date=2026-12-15',
    );
    expect(
      screen.getByText("Treadmill runs don't count: their distance comes from your wrist."),
    ).toBeTruthy();
  });

  it('shows the longest run as a distance', () => {
    show();
    expect(screen.getByText('16.0 km')).toBeTruthy();
  });

  it('says there are no runs when there is no longest run', () => {
    show({ distances: records.distances });
    const row = screen.getByRole('rowheader', { name: 'Longest run' }).closest('tr');
    expect(row?.textContent).toBe('Longest run–No runs yet');
  });

  it('waits while runs are read', () => {
    show(records, true);
    expect(screen.getByText('Records show once every run has been read.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('shows the year of a run from an earlier year', () => {
    const old = run('old', '2024-11-14', 10000);
    show({ distances: [{ distanceM: 10000, best: { timeS: 1571, run: old } }], longest: old });
    expect(screen.getAllByText('14 Nov 2024')).toHaveLength(2);
  });

  it('shows the longest run in miles and keeps the record names', () => {
    renderInMiles(
      <Records records={records} pending={false} date="2026-12-15" today="2026-12-15" />,
    );
    expect(screen.getByText('9.9 mi')).toBeTruthy();
    expect(screen.getByRole('rowheader', { name: '10K' })).toBeTruthy();
    expectNoKm();
  });
});
