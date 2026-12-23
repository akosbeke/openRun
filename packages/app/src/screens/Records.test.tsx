import { render, screen, within } from '@testing-library/react';
import { RECORD_DISTANCES_M, summarize } from '@plansays/engine';
import type { PersonalRecords, RunRecord, RunSummary } from '@plansays/engine';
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
    expect(screen.getByRole('link', { name: 'Back to Activity' }).getAttribute('href')).toBe(
      '#/activity?date=2026-12-15',
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Records' })).toBeTruthy();
    expect(
      screen.getByText(
        'Your fastest time over each distance, found inside any outdoor run, from Plan Says Run or another app.',
      ),
    ).toBeTruthy();
    const rows = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(rows.map((r) => r.textContent)).toEqual([
      '1K Split tempo · 14 Nov 26:11',
      '1\u00a0mile Split tempo · 14 Nov 26:11',
      '5K Split tempo · 14 Nov 26:11',
      '10K Split tempo · 14 Nov 26:11',
      'Half marathon No run this long yet. –',
      'Marathon No run this long yet. –',
      'Longest run Run · Runna · 29 Nov 16.0\u00a0km',
    ]);
    expect(
      screen
        .getAllByRole('link', { name: '10K Split tempo · 14 Nov 26:11' })[0]
        ?.getAttribute('href'),
    ).toBe('#/run/trial?date=2026-12-15');
    expect(
      screen
        .getByRole('link', { name: 'Longest run Run · Runna · 29 Nov 16.0\u00a0km' })
        .getAttribute('href'),
    ).toBe('#/run/a%2Fb?date=2026-12-15');
    expect(screen.queryAllByRole('link', { name: /^(Half marathon|Marathon)/ })).toHaveLength(0);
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
    const row = screen.getByText('Longest run').closest('li');
    expect(row?.textContent).toBe('Longest run No runs yet. –');
    expect(within(row as HTMLElement).queryByRole('link')).toBeNull();
  });

  it('waits while runs are read', () => {
    show(records, true);
    expect(screen.getByText('Records show once every run has been read.')).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Records' })).toBeTruthy();
  });

  it('shows the year of a run from an earlier year', () => {
    const old = run('old', '2024-11-14', 10000);
    show({ distances: [{ distanceM: 10000, best: { timeS: 1571, run: old } }], longest: old });
    expect(screen.getAllByText('Split tempo · 14 Nov 2024')).toHaveLength(2);
  });

  it('shows the longest run in miles and keeps the record names', () => {
    renderInMiles(
      <Records records={records} pending={false} date="2026-12-15" today="2026-12-15" />,
    );
    expect(screen.getByText('9.9 mi')).toBeTruthy();
    expect(screen.getByText('10K')).toBeTruthy();
    expectNoKm();
  });
});
