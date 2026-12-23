import { render, screen } from '@testing-library/react';
import { WorkoutShape } from './WorkoutShape';
import type { ShapeBar } from '@plansays/engine';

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
    expect(Number(rest?.getAttribute('height'))).toBeLessThan(88 / 4);
  });

  it('draws separate rounded blocks in the effort colours in a row', () => {
    render(<WorkoutShape bars={bars} size="row" />);
    const shape = screen.getByRole('img', { name: 'Effort shape: easy, hard, recovery' });
    const drawn = ([...shape.children] as HTMLElement[]).map(({ style }) => ({
      grow: Number(style.flexGrow),
      height: parseFloat(style.height),
      colour: style.background,
    }));
    expect(drawn.slice(0, 3)).toEqual([
      { grow: 600, height: 8, colour: 'var(--effort-2)' },
      { grow: 240, height: 20, colour: 'var(--effort-5)' },
      { grow: 120, height: 4, colour: 'var(--effort-1)' },
    ]);
  });

  it('draws the same blocks, only taller, in a panel', () => {
    render(<WorkoutShape bars={bars} size="panel" />);
    const shape = screen.getByRole('img', { name: 'Effort shape: easy, hard, recovery' });
    expect(shape.className).toBe('block-shape');
    const drawn = ([...shape.children] as HTMLElement[]).map(({ style }) => ({
      grow: Number(style.flexGrow),
      height: parseFloat(style.height),
      colour: style.background,
      opacity: style.opacity,
    }));
    expect(drawn.slice(0, 3)).toEqual([
      { grow: 600, height: 32, colour: 'var(--effort-2)', opacity: '' },
      { grow: 240, height: 80, colour: 'var(--effort-5)', opacity: '' },
      { grow: 120, height: 16, colour: 'var(--effort-1)', opacity: '' },
    ]);
  });

  it('keeps the blocks of a row apart, unless so many gaps would leave the reps too narrow', () => {
    const rep: ShapeBar[] = [
      { weight: 45, effort: 5, rest: false },
      { weight: 60, effort: 1, rest: true },
    ];
    const gap = (blocks: ShapeBar[], size: 'row' | 'panel') => {
      const { unmount } = render(<WorkoutShape bars={blocks} size={size} tone="onFill" />);
      const { style } = screen.getByRole('img');
      unmount();
      return style.gap;
    };
    const many = Array.from({ length: 10 }, () => rep).flat();
    expect(gap(bars, 'row')).toBe('');
    expect(gap(many, 'row')).toBe('0');
    expect(gap(many, 'panel')).toBe('');
  });

  it('draws a run with no planned session as one neutral bar at easy height', () => {
    const { container } = render(<WorkoutShape bars="unplanned" size="row" />);
    const shape = container.firstElementChild;
    const bars = shape?.querySelectorAll('span') ?? [];
    expect(bars).toHaveLength(1);
    expect(bars[0]?.style.background).toBe('var(--ink-2)');
    expect(bars[0]?.style.opacity).toBe('0.5');
    expect(bars[0]?.style.height).toBe('8px');
    expect(shape?.className).toContain('block-shape-row');
    // It says nothing about the run, so a screen reader passes over it
    expect(shape?.getAttribute('aria-hidden')).toBe('true');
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

  it('on a filled panel draws dark bars that get taller and stronger with effort', () => {
    render(<WorkoutShape bars={bars} size="panel" tone="onFill" />);
    const shape = screen.getByRole('img', { name: 'Effort shape: easy, hard, recovery' });
    const drawn = [...shape.children] as HTMLElement[];
    expect(drawn).toHaveLength(bars.length);
    expect(drawn.map((b) => Number(b.style.flexGrow))).toEqual(bars.map((b) => b.weight));
    const [easy, hard, rest] = drawn.map((b) => ({
      height: parseFloat(b.style.height),
      opacity: Number(b.style.opacity),
    }));
    if (!easy || !hard || !rest) throw new Error('expected three bars');
    expect([rest.height, easy.height, hard.height]).toEqual([16, 32, 80]);
    expect(rest.opacity).toBeLessThan(easy.opacity);
    expect(easy.opacity).toBeLessThan(hard.opacity);
    expect(hard.opacity).toBe(1);
  });
});
