import { render, screen } from '@testing-library/react';
import { WorkoutShape } from './WorkoutShape';
import type { ShapeBar } from '@openrun/engine';

const bars: ShapeBar[] = [
  { weight: 600, effort: 2, rest: false },
  { weight: 240, effort: 5, rest: false },
  { weight: 120, effort: 1, rest: true },
  { weight: 240, effort: 5, rest: false },
  { weight: 600, effort: 2, rest: false },
];

describe('WorkoutShape', () => {
  it('draws one bar per step with widths filling the whole shape', () => {
    const { container } = render(<WorkoutShape bars={bars} size="hero" />);
    const rects = [...container.querySelectorAll('rect')];
    expect(rects).toHaveLength(bars.length);
    const total = rects.reduce((sum, r) => sum + Number(r.getAttribute('width')), 0);
    const svgWidth = Number(container.querySelector('svg')?.getAttribute('viewBox')?.split(' ')[2]);
    expect(Math.abs(total - svgWidth)).toBeLessThanOrEqual(1);
  });

  it('makes harder steps taller and colours them by effort', () => {
    const { container } = render(<WorkoutShape bars={bars} size="hero" />);
    const [easy, hard] = [...container.querySelectorAll('rect')];
    expect(Number(hard?.getAttribute('height'))).toBeGreaterThan(
      Number(easy?.getAttribute('height')),
    );
    expect(easy?.getAttribute('fill')).toBe('var(--effort-2)');
    expect(hard?.getAttribute('fill')).toBe('var(--effort-5)');
  });

  it('draws rests as thin recovery-coloured bars', () => {
    const { container } = render(<WorkoutShape bars={bars} size="hero" />);
    const rest = container.querySelectorAll('rect')[2];
    expect(rest?.getAttribute('fill')).toBe('var(--effort-1)');
    expect(Number(rest?.getAttribute('height'))).toBeLessThan(64 / 4);
  });

  it('draws a run with no planned session as one neutral bar at easy height', () => {
    const { container } = render(<WorkoutShape bars="unplanned" size="row" />);
    expect(screen.getByRole('img', { name: 'No planned session' })).toBeTruthy();
    const rects = container.querySelectorAll('rect');
    expect(rects).toHaveLength(1);
    expect(rects[0]?.getAttribute('fill')).toBe('var(--ink-3)');
    expect(Number(rects[0]?.getAttribute('height'))).toBe((20 * 2) / 5);
  });

  it('draws strength as one hatched block', () => {
    const { container } = render(<WorkoutShape bars="strength" size="row" />);
    const rects = container.querySelectorAll('rect');
    expect(rects).toHaveLength(1);
    expect(container.querySelector('pattern')).not.toBeNull();
    const patternId = container.querySelector('pattern')?.id;
    expect(rects[0]?.getAttribute('fill')).toBe(`url(#${patternId})`);
  });

  it('gives each shape its own pattern id', () => {
    const { container } = render(
      <>
        <WorkoutShape bars="strength" size="micro" />
        <WorkoutShape bars="strength" size="micro" />
      </>,
    );
    const ids = [...container.querySelectorAll('pattern')].map((p) => p.id);
    expect(new Set(ids).size).toBe(2);
  });

  it('names the efforts for screen readers, without repeating', () => {
    render(<WorkoutShape bars={bars} size="hero" />);
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe(
      'Effort shape: easy, hard, recovery',
    );
  });

  it('labels a strength shape as strength', () => {
    render(<WorkoutShape bars="strength" size="micro" />);
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('Strength session');
  });
});
