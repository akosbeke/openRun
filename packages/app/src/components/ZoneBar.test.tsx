import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ZoneBar } from './ZoneBar';

const percents = () =>
  screen.getAllByText(/%$/).map((el) => Number(el.textContent?.replace('%', '')));

describe('ZoneBar', () => {
  it('shows percentages that add up to 100 when each would round up', () => {
    render(<ZoneBar seconds={[2, 2, 2, 1, 0]} />);
    expect(percents()).toEqual([29, 29, 28, 14, 0]);
  });

  it('shows percentages that add up to 100 when each would round down', () => {
    render(<ZoneBar seconds={[1, 1, 1, 0, 0]} />);
    expect(percents()).toEqual([34, 33, 33, 0, 0]);
  });
});
