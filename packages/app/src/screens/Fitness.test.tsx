import { render, screen, within } from '@testing-library/react';
import { vdotFromResult } from '@openrun/engine';
import type { FitnessEntry } from '@openrun/engine';
import { expectNoKm, renderInMiles } from '../test/miles';
import { Fitness } from './Fitness';

const entry = (
  date: FitnessEntry['date'],
  timeS: number,
  rest: Partial<FitnessEntry> = {},
): FitnessEntry => ({
  date,
  vdot: vdotFromResult(10000, timeS),
  cause: { kind: 'plan', planKind: 'race' },
  ...rest,
});

const log: FitnessEntry[] = [
  entry('2026-09-22', 3300, { basis: { date: '2026-09-22', distanceM: 10000, timeS: 3300 } }),
  entry('2026-11-14', 3171, {
    cause: { kind: 'change', label: 'Time trial', changeId: 'c1' },
    basis: { date: '2026-11-14', distanceM: 10000, timeS: 3171, source: 'timeTrial' },
  }),
  entry('2026-12-01', 3121, { cause: { kind: 'change', label: 'Pace raised', changeId: 'c2' } }),
];

const show = (l: readonly FitnessEntry[]) =>
  render(<Fitness log={l} date="2026-12-15" today="2026-12-15" />);

describe('Fitness', () => {
  it('says when the history was rebuilt, above the list', () => {
    const text =
      "Your earlier fitness history couldn't be read, so it was rebuilt from your plans.";
    const { rerender } = show(log);
    expect(screen.queryByText(text)).toBeNull();
    rerender(<Fitness log={log} date="2026-12-15" today="2026-12-15" rebuilt />);
    const note = screen.getByText(text);
    expect(note.compareDocumentPosition(screen.getByRole('table'))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it('links back to Activity and is titled Fitness', () => {
    show(log);
    expect(screen.getByRole('link', { name: 'Activity' }).getAttribute('href')).toBe(
      '#/activity?date=2026-12-15',
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Fitness' })).toBeTruthy();
  });

  it('shows the four race estimates', () => {
    show([entry('2026-12-01', 3121, { vdot: 38.2 })]);
    for (const [label, time] of [
      ['5K', '25:04'],
      ['10K', '52:01'],
      ['Half', '1:55:20'],
      ['Marathon', '3:58:29'],
    ] as const) {
      expect(screen.getByText(label).parentElement?.textContent).toContain(time);
    }
  });

  it('draws the estimated 10K with its steps as the accessible name', () => {
    show(log);
    expect(screen.getByRole('heading', { name: 'Estimated 10K' })).toBeTruthy();
    expect(
      screen.getByRole('img', {
        name: 'Estimated 10K: 55:00 on 22 Sep, 52:51 on 14 Nov, 52:01 on 1 Dec',
      }),
    ).toBeTruthy();
  });

  it('lists what changed it, newest first, with the 10K estimate at each entry', () => {
    show(log);
    const rows = within(screen.getByRole('table')).getAllByRole('row');
    expect(rows.map((r) => r.textContent)).toEqual([
      '1 DecPace raisedEstimated from your level52:01',
      '14 NovTime trialTime trial: 10K in 52:5152:51',
      '22 SepPlan started10K in 55:00, entered by you55:00',
    ]);
  });

  it('lists two entries of the same day both, latest first', () => {
    show([
      entry('2026-12-01', 3300),
      entry('2026-12-01', 3200, {
        cause: { kind: 'change', label: 'Review Focus 3', changeId: 'c' },
      }),
    ]);
    const rows = within(screen.getByRole('table')).getAllByRole('row');
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining('Review Focus 3'),
      expect.stringContaining('Plan started'),
    ]);
  });

  it('labels the chart at round times', () => {
    const { container } = show([entry('2026-09-22', 3300), entry('2026-12-01', 3121)]);
    const chart = container.querySelector('.fitness-chart');
    expect(chart?.textContent).toContain('53:00');
    expect(chart?.textContent).not.toContain('52:01');
  });

  it('draws a one-entry log with round-minute lines', () => {
    const { container } = show([entry('2026-12-01', 3300)]);
    expect(screen.getByRole('img', { name: 'Estimated 10K: 55:00 on 1 Dec' })).toBeTruthy();
    expect(container.querySelector('.fitness-chart')?.textContent).toContain('55:00');
  });

  it('explains an empty log', () => {
    show([]);
    expect(
      screen.getByText('Your fitness shows here once you have a plan with paces.'),
    ).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('names an unusual race distance in miles', () => {
    const basis = { date: '2026-12-01', distanceM: 8046.72, timeS: 2500 };
    renderInMiles(
      <Fitness log={[entry('2026-12-01', 3200, { basis })]} date="2026-12-15" today="2026-12-15" />,
    );
    expect(screen.getByText('5 mi in 41:40, entered by you')).toBeTruthy();
    expectNoKm();
  });
});
