import { render, screen, within } from '@testing-library/react';
import { summarize } from '@openrun/engine';
import type { RunRecord, RunSummary } from '@openrun/engine';
import runFixture from '../test/fixtures/run.json';
import { expectNoKm, renderInMiles } from '../test/miles';
import { RunRow } from './RunRow';

const fixture = summarize(runFixture as RunRecord);
if (!fixture.planned) throw new Error('The run fixture has no planned snapshot');
const planned: RunSummary = {
  ...fixture,
  planned: {
    ...fixture.planned,
    shape: [
      { weight: 600, effort: 2, rest: false },
      { weight: 480, effort: 4, rest: false },
      { weight: 600, effort: 2, rest: false },
    ],
  },
};
const unplanned: RunSummary = { ...structuredClone(planned) };
delete (unplanned as { planned?: unknown }).planned;

const show = (run: RunSummary) =>
  render(
    <ul>
      <RunRow run={run} date="2026-12-13" />
    </ul>,
  );

describe('RunRow', () => {
  it('is one link to the run with shape, name, date, distance, time and pace', () => {
    show(planned);
    const link = screen.getByRole('link');
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(link.getAttribute('href')).toBe('#/run/run-2026-12-10-tempo?date=2026-12-13');
    expect(within(link).getByRole('img', { name: 'Effort shape: easy, threshold' })).toBeTruthy();
    expect(screen.getByText(planned.planned?.sessionName ?? '')).toBeTruthy();
    expect(screen.getByText('Thu 10 Dec')).toBeTruthy();
    expect(screen.getByText('5.00 km')).toBeTruthy();
    expect(screen.getByText('27:30 · 5:30 /km')).toBeTruthy();
  });

  it('names a run without a session "Run" and draws a neutral shape', () => {
    show(unplanned);
    expect(screen.getByText('Run')).toBeTruthy();
    expect(document.querySelector('.block-shape')).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('draws a neutral shape for a planned run whose shape is missing', () => {
    const noShape: RunSummary = structuredClone(planned);
    delete (noShape.planned as { shape?: unknown }).shape;
    show(noShape);
    expect(document.querySelector('.block-shape')).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText('Tempo 2-1-1')).toBeTruthy();
  });

  it('names the app of a run from another app', () => {
    show({ ...unplanned, source: { bundleId: 'com.runna.app', app: 'Runna' } });
    expect(screen.getByText('Thu 10 Dec · Runna')).toBeTruthy();
  });

  it('adds the climb after the date', () => {
    const { unmount } = show({ ...unplanned, ascentM: 120 });
    expect(screen.getByText('Thu 10 Dec · 120 m climb')).toBeTruthy();
    unmount();
    show({
      ...unplanned,
      ascentM: 120,
      source: { bundleId: 'com.strava.app', app: 'Strava' },
    });
    expect(screen.getByText('Thu 10 Dec · Strava · 120 m climb')).toBeTruthy();
  });

  it('shows the climb in feet in miles', () => {
    renderInMiles(
      <ul>
        <RunRow run={{ ...unplanned, ascentM: 120 }} date="2026-12-13" />
      </ul>,
    );
    expect(screen.getByText('Thu 10 Dec · 394 ft climb')).toBeTruthy();
    expectNoKm();
  });

  it.each([
    ['a flat run', { ascentM: 0.4 }],
    ['a run without climb', {}],
    ['a run with no climb', { ascentM: 0 }],
    ['a run with only descent', { descentM: 40 }],
  ])('shows no climb for %s', (_name, climbing) => {
    show({ ...unplanned, ...climbing });
    expect(screen.getByText('Thu 10 Dec')).toBeTruthy();
    expect(screen.queryByText(/climb/)).toBeNull();
  });

  it('shows a dash for the pace of a run without distance', () => {
    show({ ...unplanned, distanceM: 0 });
    expect(screen.getByText('27:30 · –')).toBeTruthy();
    expect(screen.queryByText(/NaN|Infinity/)).toBeNull();
  });

  it('shows distance and pace in miles', () => {
    renderInMiles(
      <ul>
        <RunRow run={planned} date="2026-12-13" />
      </ul>,
    );
    expect(screen.getByText('3.11 mi')).toBeTruthy();
    expect(screen.getByText('27:30 · 8:51 /mi')).toBeTruthy();
    expectNoKm();
  });
});
