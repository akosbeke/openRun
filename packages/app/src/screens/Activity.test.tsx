import { render, screen, within } from '@testing-library/react';
import type { RunRecord } from '@openrun/engine';
import runFixture from '../test/fixtures/run.json';
import { Activity } from './Activity';

const tempo = runFixture as RunRecord;
const easy: RunRecord = {
  ...structuredClone(tempo),
  id: 'run-2026-12-09',
  date: '2026-12-09',
  start: '2026-12-09T07:00:00.000Z',
  end: '2026-12-09T07:40:00.000Z',
  distanceM: 8000,
  movingS: 2400,
};
delete (easy as { planned?: unknown }).planned;

describe('Activity', () => {
  it('lists runs newest first with name, distance, time and pace', () => {
    render(<Activity runs={[tempo, easy]} date="2026-12-13" indexReadable />);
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
    render(<Activity runs={[easy]} date="2026-12-13" indexReadable />);
    expect(screen.getByText('Run')).toBeTruthy();
    expect(screen.getByText('5:00 /km')).toBeTruthy();
  });

  it('shows a dash instead of a pace for a run without distance', () => {
    render(<Activity runs={[{ ...easy, distanceM: 0 }]} date="2026-12-13" indexReadable />);
    expect(screen.getByText('–')).toBeTruthy();
    expect(screen.queryByText(/NaN|Infinity/)).toBeNull();
  });

  it('links each row to its run screen', () => {
    render(<Activity runs={[tempo]} date="2026-12-13" indexReadable />);
    expect(screen.getByRole('link').getAttribute('href')).toBe(
      '#/run/run-2026-12-10-tempo?date=2026-12-13',
    );
  });

  it('shows the empty state without runs', () => {
    render(<Activity runs={[]} date="2026-12-13" indexReadable />);
    expect(screen.getByText('No runs yet.')).toBeTruthy();
  });

  it('says saved runs could not be read instead of the empty state', () => {
    render(<Activity runs={[]} date="2026-12-13" indexReadable={false} />);
    expect(
      screen.getByText("Your saved runs couldn't be read, so new runs aren't being saved."),
    ).toBeTruthy();
    expect(screen.queryByText('No runs yet.')).toBeNull();
  });
});
