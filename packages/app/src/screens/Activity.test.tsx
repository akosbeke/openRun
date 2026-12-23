import type { ComponentProps } from 'react';
import { Capacitor } from '@capacitor/core';
import { render, screen, within } from '@testing-library/react';
import { countedRuns, personalRecords, summarize, vdotFromResult } from '@plansays/engine';
import type {
  ActivityRecord,
  FitnessEntry,
  IsoDate,
  RunRecord,
  RunSummary,
} from '@plansays/engine';
import { vi } from 'vitest';
import runFixture from '../test/fixtures/run.json';
import { expectNoKm, renderInMiles } from '../test/miles';
import { Activity } from './Activity';

const tempo: RunSummary = (() => {
  const run = summarize(runFixture as RunRecord);
  if (!run.planned) throw new Error('The run fixture has no planned snapshot');
  return {
    ...run,
    planned: {
      ...run.planned,
      shape: [
        { weight: 600, effort: 2, rest: false },
        { weight: 480, effort: 4, rest: false },
        { weight: 600, effort: 2, rest: false },
      ],
    },
  };
})();
const easy: RunSummary = {
  ...structuredClone(tempo),
  id: 'run-2026-12-09',
  date: '2026-12-09',
  start: '2026-12-09T07:00:00.000Z',
  end: '2026-12-09T07:40:00.000Z',
  distanceM: 8000,
  movingS: 2400,
};
delete (easy as { planned?: unknown }).planned;
const runOn = (date: IsoDate): RunSummary => ({
  ...structuredClone(easy),
  id: `run-${date}`,
  date,
  start: `${date}T07:00:00.000Z`,
  end: `${date}T07:40:00.000Z`,
});
const fitness: FitnessEntry[] = [
  {
    date: '2026-12-01',
    vdot: vdotFromResult(10000, 3121),
    cause: { kind: 'plan', planKind: 'race' },
  },
];

const show = (
  props: Partial<ComponentProps<typeof Activity>> & { runs: readonly RunSummary[] },
) => {
  const counted = countedRuns(props.runs);
  return render(
    <Activity
      counted={counted}
      records={personalRecords(counted)}
      date="2026-12-13"
      today="2026-12-13"
      fitness={[]}
      activities={[]}
      indexReadable
      dropped={0}
      history={undefined}
      view={{ period: 'month', anchor: '2026-12-13' }}
      onView={() => undefined}
      recordsPending={false}
      {...props}
    />,
  );
};

const list = () => within(screen.getByRole('list'));
const region = (name: string) => screen.queryByRole('region', { name });
const section = (name: string) => screen.getByRole('region', { name });
const follows = (a: Node, b: Node) =>
  (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

describe('Activity', () => {
  it('has the title, the distance of the month and a link to Settings', () => {
    show({ runs: [tempo, easy] });
    expect(screen.getByRole('heading', { level: 1, name: 'Activity' })).toBeTruthy();
    expect(screen.getByText('13.0 km in December')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Settings' }).getAttribute('href')).toBe(
      '#/settings?date=2026-12-13',
    );
  });

  it('has no sub line without a run this month', () => {
    show({ runs: [] });
    expect(screen.queryByText(/ in December/)).toBeNull();
  });

  it('lists runs newest first as one link each', () => {
    show({ runs: [tempo, easy] });
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(within(rows[0] ?? document.body).getByText('Split tempo')).toBeTruthy();
    expect(within(rows[1] ?? document.body).getByText('Run')).toBeTruthy();
    expect(list().getAllByRole('link')).toHaveLength(2);
  });

  it('lists runs and activities together, newest first', () => {
    const hike: ActivityRecord = {
      id: 'hike-1',
      source: { bundleId: 'com.apple.health.test' },
      start: '2026-12-09T10:00:00.000Z',
      end: '2026-12-09T13:00:00.000Z',
      date: '2026-12-09',
      type: 'hike',
      durationS: 10800,
      distanceM: 12000,
    };
    const yoga: ActivityRecord = {
      ...hike,
      id: 'yoga-1',
      start: '2026-12-12T18:00:00.000Z',
      end: '2026-12-12T18:30:00.000Z',
      date: '2026-12-12',
      type: 'yoga',
      durationS: 1800,
    };
    delete (yoga as { distanceM?: number }).distanceM;
    show({ runs: [tempo, easy], activities: [yoga, hike] });
    expect(region('Runs')).toBeNull();
    const names = within(section('Recent'))
      .getAllByRole('listitem')
      .map((r) => r.querySelector('.past-run-name')?.textContent);
    expect(names).toEqual(['Yoga', 'Split tempo', 'Hike', 'Run']);
    expect(list().getAllByRole('link')).toHaveLength(2);
    expect(screen.getByText('13.0 km in December')).toBeTruthy();
  });

  it('shows the 5 newest of 6 and links to all activities', () => {
    const runs = Array.from({ length: 6 }, (_, i) => runOn(`2026-12-0${i + 1}`));
    show({ runs });
    const recent = within(section('Recent'));
    const dates = recent
      .getAllByRole('listitem')
      .map((r) => r.querySelector('.past-run-date')?.textContent);
    expect(dates).toEqual(['Sun 6 Dec', 'Sat 5 Dec', 'Fri 4 Dec', 'Thu 3 Dec', 'Wed 2 Dec']);
    expect(recent.getByRole('link', { name: 'See all activities' }).getAttribute('href')).toBe(
      '#/activities?date=2026-12-13',
    );
  });

  it('shows 5 without a link to all activities', () => {
    const runs = Array.from({ length: 5 }, (_, i) => runOn(`2026-12-0${i + 1}`));
    show({ runs });
    expect(within(section('Recent')).getAllByRole('listitem')).toHaveLength(5);
    expect(screen.queryByRole('link', { name: 'See all activities' })).toBeNull();
  });

  it('lists activities without runs', () => {
    show({
      runs: [],
      activities: [
        {
          id: 'walk-1',
          source: { bundleId: 'com.apple.health.test' },
          start: '2026-12-12T18:00:00.000Z',
          end: '2026-12-12T18:30:00.000Z',
          date: '2026-12-12',
          type: 'walk',
          durationS: 1800,
        },
      ],
    });
    expect(within(section('Recent')).getByText('Walk')).toBeTruthy();
  });

  it('shows the empty state without runs', () => {
    show({ runs: [] });
    expect(screen.getByText('No runs yet.').closest('.panel')).not.toBeNull();
  });

  it('says saved runs could not be read instead of the empty state', () => {
    show({ runs: [], indexReadable: false });
    const notice = screen.getByText(
      "Your saved runs couldn't be read, so new runs aren't being saved.",
    );
    expect(notice.closest('[role="status"]')).not.toBeNull();
    expect(screen.queryByText('No runs yet.')).toBeNull();
  });

  it('counts saved runs that could not be read instead of the empty state', () => {
    show({ runs: [], dropped: 2 });
    expect(
      screen.getByText("2 saved runs couldn't be read.").closest('[role="status"]'),
    ).not.toBeNull();
    expect(screen.queryByText('No runs yet.')).toBeNull();
  });

  it('names one saved run that could not be read next to the readable runs', () => {
    show({ runs: [tempo], dropped: 1 });
    expect(
      screen.getByText("1 saved run couldn't be read.").closest('[role="status"]'),
    ).not.toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });

  it('shows what the runner could race today above the runs', () => {
    show({ runs: [tempo], fitness });
    expect(follows(section('If you raced today'), screen.getByRole('list'))).toBe(true);
    expect(
      within(section('If you raced today')).getByText('10K').parentElement?.textContent,
    ).toContain('52:01');
  });

  it('shows no fitness section without a fitness log', () => {
    show({ runs: [] });
    expect(screen.queryByRole('region', { name: 'If you raced today' })).toBeNull();
  });

  it('lists one row for two overlapping copies', () => {
    const copy: RunSummary = {
      ...tempo,
      id: 'run-2026-12-10-copy',
      source: { bundleId: 'com.runna.app', app: 'Runna' },
    };
    show({ runs: [tempo, copy] });
    expect(list().getAllByRole('link')).toHaveLength(1);
  });

  it.each([
    [{ kind: 'ask', onAsk: () => undefined }, 'See your past runs'],
    [{ kind: 'reading', read: 1, total: 2 }, 'Reading your runs from Apple Health'],
    [{ kind: 'noneFound' }, /No runs were found in Apple Health/],
    [{ kind: 'failed' }, /Some past runs couldn't be read/],
  ] as const)('shows the %o card above the runs', (history, text) => {
    show({ runs: [tempo], fitness, history });
    const card = screen.getByText(text);
    expect(follows(card, section('If you raced today'))).toBe(true);
    expect(follows(card, screen.getByRole('list'))).toBe(true);
  });

  it('shows no Health card without one', () => {
    show({ runs: [] });
    expect(screen.queryByText(/Apple Health/)).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('orders notices, the Health card, the switch, volume, Records, fitness, totals and runs', () => {
    show({
      runs: [tempo],
      fitness,
      indexReadable: false,
      dropped: 1,
      history: { kind: 'ask', onAsk: () => undefined },
    });
    const order = [
      screen.getByText("Your saved runs couldn't be read, so new runs aren't being saved."),
      screen.getByText("1 saved run couldn't be read."),
      screen.getByRole('heading', { name: 'See your past runs' }),
      screen.getByRole('group', { name: 'Period' }),
      section('Volume'),
      section('Records'),
      section('If you raced today'),
      section('All time'),
      section('Recent'),
    ];
    order.slice(1).forEach((next, i) => {
      expect(follows(order[i] ?? document.body, next)).toBe(true);
    });
  });

  it('links Records and the fitness estimate to their pages', () => {
    show({ runs: [tempo], fitness });
    const records = within(section('Records')).getByRole('link', { name: 'Records' });
    expect(records.getAttribute('href')).toBe('#/records?date=2026-12-13');
    const fit = within(section('If you raced today')).getByRole('link', {
      name: 'If you raced today',
    });
    expect(fit.getAttribute('href')).toBe('#/fitness?date=2026-12-13');
    expect(screen.queryByRole('link', { name: 'All records' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Fitness' })).toBeNull();
  });

  it('shows all-time totals', () => {
    const day = (i: number): IsoDate =>
      new Date(Date.UTC(2024, 2, 3 + i)).toISOString().slice(0, 10) as IsoDate;
    const runs = Array.from({ length: 262 }, (_, i): RunSummary => {
      const date = day(i);
      return {
        ...easy,
        id: `run-${date}`,
        date,
        start: `${date}T07:00:00.000Z`,
        end: `${date}T08:30:00.000Z`,
        distanceM: i === 0 ? 8600 : 5400,
        movingS: i === 0 ? 4800 : 2000,
        elapsedS: i === 0 ? 4800 : 2000,
      };
    });
    show({ runs });
    const allTime = section('All time');
    const stats = [...allTime.querySelectorAll('.figure')].map((f) => [
      f.querySelector('.figure-label')?.textContent,
      f.querySelector('.figure-value')?.textContent,
    ]);
    expect(stats).toEqual([
      ['Runs', '262'],
      ['Distance', '1,418 km'],
      ['Time', '146:20 h'],
    ]);
    expect(allTime.querySelector('.figures-3')).not.toBeNull();
    expect(within(allTime).getByText('This counts every run since 3 Mar 2024.')).toBeTruthy();
  });

  it('says on an iPhone that the runs come from Apple Health', () => {
    vi.spyOn(Capacitor, 'getPlatform').mockReturnValue('ios');
    show({ runs: [runOn('2024-03-03')] });
    expect(
      screen.getByText('This counts every run in Apple Health since 3 Mar 2024.'),
    ).toBeTruthy();
  });

  it('counts two copies of one run once', () => {
    const copy = (id: string, source: RunSummary['source'], distanceM: number, tenK: number) => ({
      ...easy,
      id,
      source,
      start: '2026-12-09T07:00:00.000Z',
      end: '2026-12-09T07:50:00.000Z',
      distanceM,
      movingS: 3000,
      elapsedS: 3000,
      hasTrack: true,
      bests: [{ distanceM: 10000, timeS: tenK }],
    });
    show({
      runs: [
        copy('strava', { bundleId: 'com.strava.run', app: 'Strava' }, 10100, 2900),
        copy('apple', { bundleId: 'com.apple.health.test' }, 10000, 3000),
      ],
    });
    expect(within(section('All time')).getByText('Runs').nextElementSibling?.textContent).toBe('1');
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    const month = within(section('Volume')).getByText('Distance');
    expect(month.nextElementSibling?.textContent).toBe('10.0 km');
    expect(screen.getByRole('row', { name: /^10K/ }).textContent).toContain('50:00');
  });

  it('hides volume, records and totals without runs', () => {
    show({ runs: [], fitness });
    expect(screen.queryByRole('group', { name: 'Period' })).toBeNull();
    expect(region('Records')).toBeNull();
    expect(region('All time')).toBeNull();
    expect(region('Recent')).toBeNull();
    expect(screen.getByText('No runs yet.')).toBeTruthy();
    expect(section('If you raced today')).toBeTruthy();
  });

  it('names the app on other-app rows', () => {
    const runna: RunSummary = {
      ...easy,
      id: 'runna',
      start: '2026-12-09T09:00:00.000Z',
      end: '2026-12-09T09:40:00.000Z',
      source: { bundleId: 'com.runna.app', app: 'Runna' },
    };
    show({ runs: [runna, easy] });
    const rows = screen.getAllByRole('listitem').map((r) => within(r));
    expect(rows[0]?.getByText('Run')).toBeTruthy();
    expect(rows[0]?.getByText('Wed 9 Dec · Runna')).toBeTruthy();
    expect(rows[1]?.getByText('Run')).toBeTruthy();
    expect(rows[1]?.getByText('Wed 9 Dec')).toBeTruthy();
  });

  it('shows runs and totals in miles', () => {
    const counted = countedRuns([tempo, easy]);
    renderInMiles(
      <Activity
        runs={counted}
        counted={counted}
        records={personalRecords(counted)}
        date="2026-12-13"
        today="2026-12-13"
        fitness={fitness}
        activities={[]}
        indexReadable
        dropped={0}
        history={undefined}
        view={{ period: 'month', anchor: '2026-12-13' }}
        onView={() => undefined}
        recordsPending={false}
      />,
    );
    const first = within(screen.getAllByRole('listitem')[0] ?? document.body);
    expect(first.getByText('3.11 mi')).toBeTruthy();
    expect(first.getByText('27:30 · 8:51 /mi')).toBeTruthy();
    for (const name of ['Volume', 'All time']) {
      expect(within(section(name)).getByText('Distance').nextElementSibling?.textContent).toBe(
        '8.1 mi',
      );
    }
    expectNoKm();
  });
});
