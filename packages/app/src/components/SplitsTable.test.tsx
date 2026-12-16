import { render, screen } from '@testing-library/react';
import { MILE_M, unitSplits } from '@openrun/engine';
import type { TrackPoint } from '@openrun/engine';
import { expectNoKm, renderInMiles } from '../test/miles';
import { SplitsTable } from './SplitsTable';

// Two miles, the second 48 s faster, and a bit
const track: TrackPoint[] = [
  { t: 0, d: 0 },
  { t: 528, d: MILE_M },
  { t: 1008, d: 2 * MILE_M },
  { t: 1056, d: 2.1 * MILE_M },
];

const rows = () => screen.getAllByRole('row').map((r) => r.textContent);

describe('SplitsTable', () => {
  it('numbers full miles and shows their pace and change per mile', () => {
    renderInMiles(<SplitsTable splits={unitSplits(track, 'mi')} />);
    expect(rows()).toEqual(['MilePace±HR', '18:48–', '28:00−0:48–', '0.108:00±0:00–']);
    expectNoKm();
  });

  it('numbers full km and shows their pace per km', () => {
    render(<SplitsTable splits={unitSplits(track, 'km').slice(0, 1)} />);
    expect(rows()).toEqual(['KmPace±HR', '15:28–']);
  });
});
