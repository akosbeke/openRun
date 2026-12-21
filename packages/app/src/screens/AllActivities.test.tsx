import { render, screen, within } from '@testing-library/react';
import { summarize } from '@openrun/engine';
import type { ActivityRecord, IsoDate, RunRecord, RunSummary } from '@openrun/engine';
import runFixture from '../test/fixtures/run.json';
import { AllActivities } from './AllActivities';

const base = summarize(runFixture as RunRecord);
const runOn = (date: IsoDate): RunSummary => ({
  ...base,
  id: `run-${date}`,
  date,
  start: `${date}T07:00:00.000Z`,
  end: `${date}T07:40:00.000Z`,
});

const walk: ActivityRecord = {
  id: 'walk-1',
  source: { bundleId: 'com.apple.health.test', app: 'Workout' },
  start: '2026-11-20T10:00:00.000Z',
  end: '2026-11-20T11:00:00.000Z',
  date: '2026-11-20',
  type: 'walk',
  durationS: 3600,
};

const show = (counted: readonly RunSummary[], activities: readonly ActivityRecord[] = []) =>
  render(<AllActivities counted={counted} activities={activities} date="2026-12-13" />);

const months = () =>
  screen.getAllByRole('region').map((region) => ({
    month: region.getAttribute('aria-label'),
    dates: within(region)
      .getAllByRole('listitem')
      .map((r) => r.querySelector('.past-run-date')?.textContent),
  }));

describe('All activities', () => {
  it('has a title and a way back to Activity', () => {
    show([runOn('2026-12-01')]);
    screen.getByRole('heading', { level: 1, name: 'All activities' });
    expect(screen.getByRole('link', { name: 'Back to Activity' }).getAttribute('href')).toBe(
      '#/activity?date=2026-12-13',
    );
  });

  it('groups runs and activities by month, newest first', () => {
    show(
      [runOn('2026-11-03'), runOn('2026-12-09'), runOn('2025-12-24'), runOn('2026-12-01')],
      [walk],
    );
    expect(months()).toEqual([
      { month: 'December 2026', dates: ['Wed 9 Dec', 'Tue 1 Dec'] },
      { month: 'November 2026', dates: ['Fri 20 Nov', 'Tue 3 Nov'] },
      { month: 'December 2025', dates: ['Wed 24 Dec'] },
    ]);
    screen.getByRole('heading', { level: 2, name: 'November 2026' });
  });

  it('lists every one of 3,000 runs', () => {
    const start = Date.parse('2018-01-01T00:00:00Z');
    const runs = Array.from({ length: 3000 }, (_, i) =>
      runOn(new Date(start + i * 86_400_000).toISOString().slice(0, 10) as IsoDate),
    );
    show(runs);
    expect(screen.getAllByRole('listitem')).toHaveLength(3000);
    expect(screen.getAllByRole('region')).toHaveLength(99);
  });

  it('says so when there is nothing yet', () => {
    show([]);
    screen.getByText('No runs yet.');
  });
});
