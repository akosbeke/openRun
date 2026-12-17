import type { ComponentProps } from 'react';
import { render, screen, within } from '@testing-library/react';
import { countedRuns, personalRecords, summarize, vdotFromResult } from '@openrun/engine';
import type { FitnessEntry, IsoDate, RunRecord, RunSummary } from '@openrun/engine';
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
const heading = (name: string) => screen.queryByRole('heading', { name });
const section = (name: string) => {
  const found = screen.getByRole('heading', { name }).closest('section');
  if (found === null) throw new Error(`No section around the ${name} heading`);
  return found;
};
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

  it('lists runs newest first with name, distance, time and pace', () => {
    show({ runs: [tempo, easy] });
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    const first = within(rows[0] ?? document.body);
    expect(first.getByText('Tempo 2-1-1')).toBeTruthy();
    expect(first.getByText('Thu 10 Dec')).toBeTruthy();
    expect(first.getByText('5.00 km')).toBeTruthy();
    expect(first.getByText('27:30')).toBeTruthy();
    const pace = first.getByText('5:30 /km');
    expect(pace.className).toContain('activity-num');
  });

  it("draws each planned run's shape and a neutral bar for any other run", () => {
    const noShape: RunSummary = {
      ...tempo,
      id: 'run-old',
      planned: { ...(tempo.planned as NonNullable<RunSummary['planned']>) },
    };
    delete (noShape.planned as { shape?: unknown }).shape;
    show({ runs: [tempo, easy, noShape] });
    const [planned, other, old] = screen.getAllByRole('listitem');
    expect(
      within(planned ?? document.body).getByRole('img', { name: 'Effort shape: easy, threshold' }),
    ).toBeTruthy();
    expect(
      within(other ?? document.body).getByRole('img', { name: 'No effort shape' }),
    ).toBeTruthy();
    expect(within(old ?? document.body).getByRole('img', { name: 'No effort shape' })).toBeTruthy();
  });

  it('names a run without a snapshot "Run"', () => {
    show({ runs: [easy] });
    expect(screen.getByText('Run')).toBeTruthy();
    expect(screen.getByText('5:00 /km')).toBeTruthy();
  });

  it('shows a dash instead of a pace for a run without distance', () => {
    show({ runs: [{ ...easy, distanceM: 0 }] });
    expect(list().getByText('–')).toBeTruthy();
    expect(screen.queryByText(/NaN|Infinity/)).toBeNull();
  });

  it('links each row to its run screen', () => {
    show({ runs: [tempo] });
    expect(list().getByRole('link').getAttribute('href')).toBe(
      '#/run/run-2026-12-10-tempo?date=2026-12-13',
    );
  });

  it('shows the empty state without runs', () => {
    show({ runs: [] });
    expect(screen.getByText('No runs yet.')).toBeTruthy();
  });

  it('says saved runs could not be read instead of the empty state', () => {
    show({ runs: [], indexReadable: false });
    expect(
      screen.getByText("Your saved runs couldn't be read, so new runs aren't being saved."),
    ).toBeTruthy();
    expect(screen.queryByText('No runs yet.')).toBeNull();
  });

  it('counts saved runs that could not be read instead of the empty state', () => {
    show({ runs: [], dropped: 2 });
    expect(screen.getByText("2 saved runs couldn't be read.")).toBeTruthy();
    expect(screen.queryByText('No runs yet.')).toBeNull();
  });

  it('names one saved run that could not be read next to the readable runs', () => {
    show({ runs: [tempo], dropped: 1 });
    expect(screen.getByText("1 saved run couldn't be read.")).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });

  it('shows what the runner could race today above the runs', () => {
    show({ runs: [tempo], fitness });
    const summary = screen.getByRole('heading', { name: 'If you raced today' });
    const list = screen.getByRole('list');
    expect(summary.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      within(section('If you raced today')).getByText('10K').parentElement?.textContent,
    ).toContain('52:01');
  });

  it('shows no fitness section without a fitness log', () => {
    show({ runs: [] });
    expect(screen.queryByRole('heading', { name: 'If you raced today' })).toBeNull();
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
    [{ kind: 'noneFound' }, /No runs found in Apple Health/],
    [{ kind: 'failed' }, /Some past runs couldn't be read/],
  ] as const)('shows the %o card above the runs', (history, text) => {
    show({ runs: [tempo], fitness, history });
    const card = screen.getByText(text);
    const summary = screen.getByRole('heading', { name: 'If you raced today' });
    expect(card.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      card.compareDocumentPosition(screen.getByRole('list')) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('shows no Health card without one', () => {
    show({ runs: [] });
    expect(screen.queryByText(/Apple Health/)).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('orders the sections as the mockup', () => {
    show({ runs: [tempo], fitness });
    expect(screen.getAllByRole('heading').map((h) => h.textContent)).toEqual([
      'Activity',
      'Records',
      'If you raced today',
      'All time',
      'Runs',
    ]);
    const period = screen.getByRole('group', { name: 'Period' });
    expect(follows(period, screen.getByRole('heading', { name: 'Records' }))).toBe(true);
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
    const stats = within(allTime)
      .getAllByRole('term')
      .map((t) => [t.textContent, t.nextElementSibling?.textContent]);
    expect(stats).toEqual([
      ['Runs', '262'],
      ['Distance', '1,418 km'],
      ['Time', '146:20 h'],
    ]);
    expect(within(allTime).getByText('Since 3 Mar 2024, every run in Apple Health.')).toBeTruthy();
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
        copy('apple', { bundleId: 'com.apple.health.test', app: 'Workout' }, 10000, 3000),
      ],
    });
    expect(within(section('All time')).getByText('Runs').nextElementSibling?.textContent).toBe('1');
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    const month = screen.getByText('Distance', { selector: '.figure-label' });
    expect(month.nextElementSibling?.textContent).toBe('10.0 km');
    expect(screen.getByRole('row', { name: /^10K/ }).textContent).toContain('50:00');
  });

  it('hides volume, records and totals without runs', () => {
    show({ runs: [], fitness });
    expect(screen.queryByRole('group', { name: 'Period' })).toBeNull();
    expect(heading('Records')).toBeNull();
    expect(heading('All time')).toBeNull();
    expect(heading('Runs')).toBeNull();
    expect(screen.getByText('No runs yet.')).toBeTruthy();
    expect(heading('If you raced today')).toBeTruthy();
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
    expect(first.getByText('8:51 /mi')).toBeTruthy();
    expect(screen.getAllByText('8.1 mi').length).toBeGreaterThan(0);
    expectNoKm();
  });
});
