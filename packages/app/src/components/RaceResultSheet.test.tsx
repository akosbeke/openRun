import { render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import { expectNoKm, renderInMiles } from '../test/miles';
import { RaceResultSheet } from './RaceResultSheet';

const sheet = (
  <RaceResultSheet distanceM={10000} date="2026-12-06" onSave={vi.fn()} onClose={vi.fn()} />
);

describe('RaceResultSheet', () => {
  it('names the race by its distance in km', () => {
    render(sheet);
    expect(screen.getByRole('button', { name: '10\u00a0km' })).toBeTruthy();
  });

  it('names a standard race by name in miles', () => {
    renderInMiles(sheet);
    expect(screen.getByRole('button', { name: '10K' })).toBeTruthy();
    expectNoKm();
  });
});
