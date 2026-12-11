import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { App } from './App';
import { FIXTURES, STORAGE_KEY } from './lib/planSource';
import { DRAFT_KEY } from './lib/setup/storage';

const SETUP_NOTICE = "Your saved plan couldn't be read, so let's set up a new one.";

const fixture = (id: string) => {
  const f = FIXTURES.find((x) => x.id === id);
  if (!f) throw new Error(`no fixture ${id}`);
  return f;
};

const dateLabel = (text: string) => screen.findByText(text, { selector: 'p' });

const storeFixture = (id: string) =>
  localStorage.setItem(STORAGE_KEY, JSON.stringify(fixture(id).request));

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
    storeFixture('benchmark');
    window.location.hash = '#/plan?date=2026-12-01';
    render(<App />);
    expect(screen.getByRole('group', { name: 'Weeks' })).toBeTruthy();
  });

  it('shows Today for an unknown route', () => {
    storeFixture('benchmark');
    window.location.hash = '#/nope';
    render(<App />);
    expect(screen.getByRole('group', { name: 'Week' })).toBeTruthy();
  });

  it('opens on today when today is inside the plan', async () => {
    storeFixture('benchmark');
    render(<App />);
    expect(await dateLabel('Fri 11 Dec 2026')).toBeTruthy();
  });

  it('keeps the date when switching tabs', async () => {
    storeFixture('benchmark');
    window.location.hash = '#/today?date=2026-12-01';
    render(<App />);
    fireEvent.click(screen.getByRole('link', { name: 'Plan' }));
    await waitFor(() => expect(window.location.hash).toBe('#/plan?date=2026-12-01'));
    expect(await screen.findByRole('group', { name: 'Weeks' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Plan' }).getAttribute('aria-current')).toBe('page');
  });

  it('saves a picked fixture and opens Today on its default date', async () => {
    window.location.hash = '#/plans';
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Marathon, 3:15/ }));
    expect(localStorage.getItem(STORAGE_KEY)).toBe(JSON.stringify(fixture('marathon315').request));
    await waitFor(() => expect(window.location.hash).toBe('#/today?date=2026-12-14'));
    expect(await dateLabel('Mon 14 Dec 2026')).toBeTruthy();
    window.location.hash = '#/plans';
    const row = await screen.findByRole('button', { name: /Marathon, 3:15/ });
    expect(row.getAttribute('aria-current')).toBe('true');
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

  it('opens the kind step without a tab bar when no plan is stored', async () => {
    render(<App />);
    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe('What’s next?');
    expect(window.location.hash).toBe('#/setup/kind');
    expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull();
    expect(screen.queryByText(SETUP_NOTICE)).toBeNull();
  });

  it('redirects #/today to the kind step when no plan is stored', async () => {
    window.location.hash = '#/today?date=2026-12-01';
    render(<App />);
    await waitFor(() => expect(window.location.hash).toBe('#/setup/kind'));
  });

  it('keeps the developer picker reachable when no plan is stored', () => {
    window.location.hash = '#/plans';
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Choose a plan' })).toBeTruthy();
    expect(window.location.hash).toBe('#/plans');
  });

  it.each([
    ['corrupt', 'garbage'],
    ['rejected by the engine', '{"kind":"race"}'],
  ])('says so on the kind step when the saved request is %s', async (_case, stored) => {
    localStorage.setItem(STORAGE_KEY, stored);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    render(<App />);
    expect(await screen.findByText(SETUP_NOTICE)).toBeTruthy();
    expect(window.location.hash).toBe('#/setup/kind');
  });

  it('redirects a step the draft cannot open to the first incomplete step', async () => {
    window.location.hash = '#/setup/preview';
    render(<App />);
    await waitFor(() => expect(window.location.hash).toBe('#/setup/kind'));
  });

  it('resumes a stored draft', async () => {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ v: 1, mode: 'first', kind: 'race' }));
    window.location.hash = '#/setup/preview';
    render(<App />);
    await waitFor(() => expect(window.location.hash).toBe('#/setup/race'));
  });

  it('discards a stored draft of another version and starts at kind', async () => {
    localStorage.setItem(DRAFT_KEY, '{ "v": 2, "kind": "race" }');
    window.location.hash = '#/setup/race';
    render(<App />);
    await waitFor(() => expect(window.location.hash).toBe('#/setup/kind'));
  });

  it('advances from the kind step and saves the draft', async () => {
    window.location.hash = '#/setup/kind';
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Train for a race/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(window.location.hash).toBe('#/setup/race'));
    expect(JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null')).toMatchObject({ kind: 'race' });
  });

  it('discards a new plan draft on Close and keeps the stored plan', async () => {
    storeFixture('benchmark');
    const stored = localStorage.getItem(STORAGE_KEY);
    window.location.hash = '#/setup/kind';
    const { unmount } = render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Build a base/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(window.location.hash).toBe('#/setup/base'));
    fireEvent.click(await screen.findByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.getByRole('group', { name: 'Weeks' })).toBeTruthy());
    expect(window.location.hash).toBe('#/plan');
    expect(localStorage.getItem(STORAGE_KEY)).toBe(stored);
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
    unmount();

    window.location.hash = '#/setup/base';
    render(<App />);
    await waitFor(() => expect(window.location.hash).toBe('#/setup/kind'));
    const base = await screen.findByRole('button', { name: /Build a base/ });
    expect(base.getAttribute('aria-pressed')).toBe('false');
  });

  it('still advances from the kind step when the draft cannot be saved', async () => {
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {
        throw new DOMException('full', 'QuotaExceededError');
      },
    });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    window.location.hash = '#/setup/kind';
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Train for a race/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(window.location.hash).toBe('#/setup/race'));
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Which race?'),
    );
  });

  it('opens setup when storage cannot be read', async () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new DOMException('blocked', 'SecurityError');
      },
    });
    window.location.hash = '#/plan?date=2026-12-01';
    render(<App />);
    await waitFor(() => expect(window.location.hash).toBe('#/setup/kind'));
  });

  it('uses the default date when the date is malformed', async () => {
    storeFixture('benchmark');
    window.location.hash = '#/today?date=abc';
    render(<App />);
    expect(await dateLabel('Fri 11 Dec 2026')).toBeTruthy();
  });

  it('says a session is not in the plan, with an impossible date replaced by the default', () => {
    storeFixture('benchmark');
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
