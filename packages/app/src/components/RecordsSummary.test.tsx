import { render, screen, within } from '@testing-library/react';
import { RECORD_DISTANCES_M, summarize } from '@plansays/engine';
import type { PersonalRecords, RunRecord, RunSummary } from '@plansays/engine';
import runFixture from '../test/fixtures/run.json';
import { expectNoKm, renderInMiles } from '../test/miles';
import { RecordsSummary } from './RecordsSummary';

const base = summarize(runFixture as RunRecord);
const run = (id: string, date: RunSummary['date'], distanceM: number): RunSummary => ({
  ...structuredClone(base),
  id,
  date,
  distanceM,
});

const trial = run('trial', '2026-11-14', 10000);
const long = run('long', '2026-11-29', 16000);

const records = (best: Partial<Record<number, { timeS: number; run: RunSummary }>>) =>
  ({
    distances: RECORD_DISTANCES_M.map((distanceM) => {
      const b = best[distanceM];
      return b ? { distanceM, best: b } : { distanceM };
    }),
    longest: long,
  }) satisfies PersonalRecords<RunSummary>;

const row = (name: string) => {
  const r = screen.getByRole('rowheader', { name }).closest('tr');
  if (!r) throw new Error(`No row ${name}`);
  return within(r);
};

describe('RecordsSummary', () => {
  it('shows 5K, 10K and the longest run', () => {
    render(
      <RecordsSummary
        records={records({
          5000: { timeS: 1571, run: trial },
          10000: { timeS: 3171, run: trial },
        })}
        pending={false}
        date="2026-12-15"
        today="2026-12-15"
      />,
    );
    expect(screen.getByRole('region', { name: 'Records' })).toBeTruthy();
    expect(screen.getAllByRole('row').map((r) => r.textContent)).toEqual([
      '5K26:1114 Nov',
      '10K52:5114 Nov',
      'Longest run16.0\u00a0km29 Nov',
    ]);
    expect(screen.getByRole('link', { name: 'Records' }).getAttribute('href')).toBe(
      '#/records?date=2026-12-15',
    );
    expect(screen.queryByRole('link', { name: 'All records' })).toBeNull();
  });

  it('shows a dash for a distance not run yet', () => {
    render(
      <RecordsSummary
        records={records({ 5000: { timeS: 1571, run: trial } })}
        pending={false}
        date="2026-12-15"
        today="2026-12-15"
      />,
    );
    expect(
      row('10K')
        .getAllByRole('cell')
        .map((c) => c.textContent),
    ).toEqual(['–', '']);
  });

  it('shows a dash when there is no longest run', () => {
    render(
      <RecordsSummary
        records={{ distances: records({}).distances }}
        pending={false}
        date="2026-12-15"
        today="2026-12-15"
      />,
    );
    expect(
      row('Longest run')
        .getAllByRole('cell')
        .map((c) => c.textContent),
    ).toEqual(['–', '']);
  });

  it('waits while runs are read', () => {
    render(<RecordsSummary records={records({})} pending date="2026-12-15" today="2026-12-15" />);
    expect(screen.getByText('Records show once every run has been read.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByRole('link', { name: 'Records' })).toBeTruthy();
  });

  it('shows the year of a run from an earlier year', () => {
    const old = { ...trial, date: '2024-11-14' } as const;
    render(
      <RecordsSummary
        records={records({ 5000: { timeS: 1571, run: old } })}
        pending={false}
        date="2026-12-15"
        today="2026-12-15"
      />,
    );
    expect(row('5K').getAllByRole('cell')[1]?.textContent).toBe('14 Nov 2024');
  });

  it('shows the longest run in miles', () => {
    renderInMiles(
      <RecordsSummary records={records({})} pending={false} date="2026-12-15" today="2026-12-15" />,
    );
    expect(row('Longest run').getByText('9.9 mi')).toBeTruthy();
    expectNoKm();
  });
});
