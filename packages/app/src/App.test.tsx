import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { App } from './App';

beforeEach(() => {
  localStorage.clear();
  window.location.hash = '';
});
afterEach(() => vi.restoreAllMocks());

describe('App', () => {
  it('shows the plan screen for #/plan', () => {
    window.location.hash = '#/plan?date=2026-12-01';
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Plan' })).toBeTruthy();
  });

  it('shows Today for an unknown route', () => {
    window.location.hash = '#/nope';
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Today' })).toBeTruthy();
  });

  it('keeps the date when switching tabs', async () => {
    window.location.hash = '#/today?date=2026-12-01';
    render(<App />);
    fireEvent.click(screen.getByRole('link', { name: 'Plan' }));
    await waitFor(() => expect(window.location.hash).toBe('#/plan?date=2026-12-01'));
    expect(screen.getByRole('heading', { name: 'Plan' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Plan' }).getAttribute('aria-current')).toBe('page');
  });

  it('falls back to the benchmark when storage cannot be read', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Today' })).toBeTruthy();
  });
});
