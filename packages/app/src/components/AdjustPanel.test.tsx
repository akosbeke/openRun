import { fireEvent, render, screen, within } from '@testing-library/react';
import { vi } from 'vitest';
import { AdjustPanel } from './AdjustPanel';

describe('AdjustPanel', () => {
  it('asks how the runner is and says what the plan does with it', () => {
    render(<AdjustPanel onEase={vi.fn()} onAway={vi.fn()} onMore={vi.fn()} />);
    const panel = within(screen.getByRole('region', { name: 'Not feeling well, or going away?' }));
    expect(panel.getByRole('heading', { level: 2 }).textContent).toBe(
      'Not feeling well, or going away?',
    );
    expect(panel.getByText('Tell the plan, and it makes room for it.')).toBeTruthy();
  });

  it('has a way to each answer, and to the others', () => {
    const [onEase, onAway, onMore] = [vi.fn(), vi.fn(), vi.fn()];
    render(<AdjustPanel onEase={onEase} onAway={onAway} onMore={onMore} />);
    expect(screen.getAllByRole('button').map((b) => b.textContent?.trim())).toEqual([
      'Not feeling 100%',
      'Going away',
      'More ways to adjust',
    ]);
    for (const [name, open] of [
      ['Not feeling 100%', onEase],
      ['Going away', onAway],
      ['More ways to adjust', onMore],
    ] as const) {
      expect(open).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name }));
      expect(open).toHaveBeenCalledOnce();
    }
  });
});
