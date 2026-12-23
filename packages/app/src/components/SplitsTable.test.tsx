import { render, screen } from '@testing-library/react';
import { MILE_M, unitSplits } from '@plansays/engine';
import type { TrackPoint } from '@plansays/engine';
import { expectNoKm, renderInMiles } from '../test/miles';
import { renderInRegion } from '../test/region';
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

  it('shows a 7:30 mile as 7:30, and changes that add up with the paces', () => {
    const times = [450, 467, 441].reduce<number[]>((t, s) => [...t, (t.at(-1) ?? 0) + s], [0]);
    const uneven = times.map((t, i) => ({ t, d: i * MILE_M }));
    renderInMiles(<SplitsTable splits={unitSplits(uneven, 'mi')} />);
    expect(rows().slice(1)).toEqual(['17:30–', '27:47+0:17–', '37:21−0:26–']);
  });

  it('writes the length of the last bit as the region does', () => {
    renderInRegion('DE', <SplitsTable splits={unitSplits(track, 'km')} />);
    expect(rows().at(-1)).toMatch(/^0,38/);
  });

  it('numbers full km and shows their pace per km', () => {
    render(<SplitsTable splits={unitSplits(track, 'km').slice(0, 1)} />);
    expect(rows()).toEqual(['KmPace±HR', '15:28–']);
  });
});
