import { render, screen, within } from '@testing-library/react';
import { summarize, vdotFromResult } from '@openrun/engine';
import type { FitnessEntry, RunRecord, RunSummary } from '@openrun/engine';
import runFixture from '../test/fixtures/run.json';
import { Activity } from './Activity';

const tempo = summarize(runFixture as RunRecord);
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

describe('Activity', () => {
  it('lists runs newest first with name, distance, time and pace', () => {
    render(
      <Activity
        runs={[tempo, easy]}
        date="2026-12-13"
        today="2026-12-13"
        fitness={[]}
        indexReadable
        dropped={0}
        history={undefined}
      />,
    );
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

  it('names a run without a snapshot "Run"', () => {
    render(
      <Activity
        runs={[easy]}
        date="2026-12-13"
        today="2026-12-13"
        fitness={[]}
        indexReadable
        dropped={0}
        history={undefined}
      />,
    );
    expect(screen.getByText('Run')).toBeTruthy();
    expect(screen.getByText('5:00 /km')).toBeTruthy();
  });

  it('shows a dash instead of a pace for a run without distance', () => {
    render(
      <Activity
        runs={[{ ...easy, distanceM: 0 }]}
        date="2026-12-13"
        today="2026-12-13"
        fitness={[]}
        indexReadable
        dropped={0}
        history={undefined}
      />,
    );
    expect(screen.getByText('–')).toBeTruthy();
    expect(screen.queryByText(/NaN|Infinity/)).toBeNull();
  });

  it('links each row to its run screen', () => {
    render(
      <Activity
        runs={[tempo]}
        date="2026-12-13"
        today="2026-12-13"
        fitness={[]}
        indexReadable
        dropped={0}
        history={undefined}
      />,
    );
    expect(screen.getByRole('link').getAttribute('href')).toBe(
      '#/run/run-2026-12-10-tempo?date=2026-12-13',
    );
  });

  it('shows the empty state without runs', () => {
    render(
      <Activity
        runs={[]}
        date="2026-12-13"
        today="2026-12-13"
        fitness={[]}
        indexReadable
        dropped={0}
        history={undefined}
      />,
    );
    expect(screen.getByText('No runs yet.')).toBeTruthy();
  });

  it('says saved runs could not be read instead of the empty state', () => {
    render(
      <Activity
        runs={[]}
        date="2026-12-13"
        today="2026-12-13"
        fitness={[]}
        indexReadable={false}
        dropped={0}
        history={undefined}
      />,
    );
    expect(
      screen.getByText("Your saved runs couldn't be read, so new runs aren't being saved."),
    ).toBeTruthy();
    expect(screen.queryByText('No runs yet.')).toBeNull();
  });

  it('counts saved runs that could not be read instead of the empty state', () => {
    render(
      <Activity
        runs={[]}
        date="2026-12-13"
        today="2026-12-13"
        fitness={[]}
        indexReadable
        dropped={2}
        history={undefined}
      />,
    );
    expect(screen.getByText("2 saved runs couldn't be read.")).toBeTruthy();
    expect(screen.queryByText('No runs yet.')).toBeNull();
  });

  it('names one saved run that could not be read next to the readable runs', () => {
    render(
      <Activity
        runs={[tempo]}
        date="2026-12-13"
        today="2026-12-13"
        fitness={[]}
        indexReadable
        dropped={1}
        history={undefined}
      />,
    );
    expect(screen.getByText("1 saved run couldn't be read.")).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });

  it('shows what the runner could race today above the runs', () => {
    render(
      <Activity
        runs={[tempo]}
        date="2026-12-13"
        today="2026-12-13"
        fitness={fitness}
        indexReadable
        dropped={0}
        history={undefined}
      />,
    );
    const summary = screen.getByRole('heading', { name: 'If you raced today' });
    const list = screen.getByRole('list');
    expect(summary.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText('10K').parentElement?.textContent).toContain('52:01');
  });

  it('shows no fitness section without a fitness log', () => {
    render(
      <Activity
        runs={[]}
        date="2026-12-13"
        today="2026-12-13"
        fitness={[]}
        indexReadable
        dropped={0}
        history={undefined}
      />,
    );
    expect(screen.queryByRole('heading', { name: 'If you raced today' })).toBeNull();
  });

  it('lists one row for two overlapping copies', () => {
    const copy: RunSummary = {
      ...tempo,
      id: 'run-2026-12-10-copy',
      source: { bundleId: 'com.runna.app', app: 'Runna' },
    };
    render(
      <Activity
        runs={[tempo, copy]}
        date="2026-12-13"
        today="2026-12-13"
        fitness={[]}
        indexReadable
        dropped={0}
        history={undefined}
      />,
    );
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });
  it.each([
    [{ kind: 'ask', onAsk: () => undefined }, 'See your past runs'],
    [{ kind: 'reading', read: 1, total: 2 }, 'Reading your runs from Apple Health'],
    [{ kind: 'noneFound' }, /No runs found in Apple Health/],
    [{ kind: 'failed' }, /Some past runs couldn't be read/],
  ] as const)('shows the %o card above the runs', (history, text) => {
    render(
      <Activity
        runs={[tempo]}
        date="2026-12-13"
        today="2026-12-13"
        fitness={fitness}
        indexReadable
        dropped={0}
        history={history}
      />,
    );
    const card = screen.getByText(text);
    const summary = screen.getByRole('heading', { name: 'If you raced today' });
    expect(card.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      card.compareDocumentPosition(screen.getByRole('list')) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('shows no Health card without one', () => {
    render(
      <Activity
        runs={[]}
        date="2026-12-13"
        today="2026-12-13"
        fitness={[]}
        indexReadable
        dropped={0}
        history={undefined}
      />,
    );
    expect(screen.queryByText(/Apple Health/)).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
