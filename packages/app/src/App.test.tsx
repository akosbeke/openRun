import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { App } from './App';
import { FIXTURES, STORAGE_KEY } from './lib/planSource';

const NOTICE = 'The saved request no longer works; showing the benchmark.';

const fixture = (id: string) => {
  const f = FIXTURES.find((x) => x.id === id);
  if (!f) throw new Error(`no fixture ${id}`);
  return f;
};

const dateLabel = (text: string) => screen.findByText(text, { selector: 'p' });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-11T12:00:00'));
  localStorage.clear();
  window.location.hash = '';
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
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

  it('opens on today when today is inside the plan', async () => {
    render(<App />);
    expect(await dateLabel('Fri 11 Dec 2026')).toBeTruthy();
  });

  it('keeps the date when switching tabs', async () => {
    window.location.hash = '#/today?date=2026-12-01';
    render(<App />);
    fireEvent.click(screen.getByRole('link', { name: 'Plan' }));
    await waitFor(() => expect(window.location.hash).toBe('#/plan?date=2026-12-01'));
    expect(await screen.findByRole('group', { name: 'Weeks' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Plan' }).getAttribute('aria-current')).toBe('page');
  });

  it('saves a picked fixture and opens Today on its default date', async () => {
    localStorage.setItem(STORAGE_KEY, 'garbage');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    window.location.hash = '#/plans';
    render(<App />);
    expect(screen.getByText(NOTICE)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Marathon, 3:15/ }));
    expect(localStorage.getItem(STORAGE_KEY)).toBe(JSON.stringify(fixture('marathon315').request));
    await waitFor(() => expect(window.location.hash).toBe('#/today?date=2026-12-14'));
    expect(await dateLabel('Mon 14 Dec 2026')).toBeTruthy();
    window.location.hash = '#/plans';
    const row = await screen.findByRole('button', { name: /Marathon, 3:15/ });
    expect(row.getAttribute('aria-current')).toBe('true');
    expect(screen.queryByText(NOTICE)).toBeNull();
  });

  it('still switches the plan when the choice cannot be saved', async () => {
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {
        throw new DOMException('full', 'QuotaExceededError');
      },
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    window.location.hash = '#/plans';
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Marathon, 3:15/ }));
    await waitFor(() => expect(window.location.hash).toBe('#/today?date=2026-12-14'));
    expect(await dateLabel('Mon 14 Dec 2026')).toBeTruthy();
    expect(warn).toHaveBeenCalledOnce();
  });

  it.each([
    ['corrupt', 'garbage'],
    ['rejected by the engine', '{"kind":"race"}'],
  ])('says so and shows the benchmark when the saved request is %s', (_case, stored) => {
    localStorage.setItem(STORAGE_KEY, stored);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    window.location.hash = '#/plans';
    render(<App />);
    expect(screen.getByText(NOTICE)).toBeTruthy();
    const row = screen.getByRole('button', { name: /Benchmark 10K/ });
    expect(row.getAttribute('aria-current')).toBe('true');
  });

  it('falls back to the benchmark when storage cannot be read', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new DOMException('blocked', 'SecurityError');
      },
    });
    window.location.hash = '#/plan?date=2026-12-01';
    render(<App />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('10 km race');
    expect(screen.getByText('Sun 24 Jan 2027')).toBeTruthy();
  });

  it('uses the default date when the date is malformed', async () => {
    window.location.hash = '#/today?date=abc';
    render(<App />);
    expect(await dateLabel('Fri 11 Dec 2026')).toBeTruthy();
  });

  it('says a session is not in the plan, with an impossible date replaced by the default', () => {
    window.location.hash = '#/workout/nope?date=2027-02-30';
    render(<App />);
    expect(screen.getByText('This session is not in the current plan.')).toBeTruthy();
    const page = within(screen.getByRole('main'));
    expect(page.getByRole('link', { name: 'Today' }).getAttribute('href')).toBe(
      '#/today?date=2026-12-11',
    );
    const tabs = screen.getByRole('navigation', { name: 'Main' }).querySelectorAll('a');
    expect([...tabs].filter((a) => a.hasAttribute('aria-current'))).toHaveLength(0);
  });
});
