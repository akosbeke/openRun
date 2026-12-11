import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { App } from './App';

beforeEach(() => {
  localStorage.clear();
  window.location.hash = '';
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('App', () => {
  it('shows the plan screen for #/plan', () => {
    window.location.hash = '#/plan?date=2026-12-01';
    render(<App />);
    expect(screen.getByRole('group', { name: 'Weeks' })).toBeTruthy();
  });

  it('shows Today for an unknown route', () => {
    window.location.hash = '#/nope';
    render(<App />);
    expect(screen.getByRole('group', { name: 'Week' })).toBeTruthy();
  });

  it('keeps the date when switching tabs', async () => {
    window.location.hash = '#/today?date=2026-12-01';
    render(<App />);
    fireEvent.click(screen.getByRole('link', { name: 'Plan' }));
    await waitFor(() => expect(window.location.hash).toBe('#/plan?date=2026-12-01'));
    expect(screen.getByRole('group', { name: 'Weeks' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Plan' }).getAttribute('aria-current')).toBe('page');
  });

  it('still switches the plan when the choice cannot be saved', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-11T12:00:00'));
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    window.location.hash = '#/plans';
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Marathon, 3:15/ }));
    await waitFor(() => expect(window.location.hash).toBe('#/today?date=2026-12-14'));
    expect(await screen.findByText('Mon 14 Dec 2026', { selector: 'p' })).toBeTruthy();
    expect(warn).toHaveBeenCalledOnce();
  });

  it('falls back to the benchmark when storage cannot be read', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    render(<App />);
    expect(screen.getByRole('group', { name: 'Week' })).toBeTruthy();
  });
});
