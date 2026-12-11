import { render } from '@testing-library/react';
import { vi } from 'vitest';
import { fixturePlans } from '../test/plans';
import { PlanTimeline } from './PlanTimeline';

const labels = (plan: (typeof fixturePlans)['benchmark']) => {
  const { container } = render(<PlanTimeline plan={plan} current={undefined} onWeek={vi.fn()} />);
  return [...container.querySelectorAll('.timeline-phase')].map((t) => ({
    text: t.firstChild?.textContent,
    title: t.querySelector('title')?.textContent,
  }));
};

describe('PlanTimeline', () => {
  it('names every phase of the benchmark in full', () => {
    expect(labels(fixturePlans.benchmark).map((l) => l.text)).toEqual(['BUILD', 'PEAK', 'TAPER']);
  });

  it('shortens a phase name that does not fit to its initial, with the full name as a title', () => {
    const taper = labels(fixturePlans.beginner5k).at(-1);
    expect(taper).toEqual({ text: 'T', title: 'Taper' });
  });
});
