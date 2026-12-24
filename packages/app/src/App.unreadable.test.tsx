import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { PLAN_KEY } from './lib/planStore';
import { fixturePlans } from './test/plans';

// A stored file that could not be read makes the storage read-only and its key look missing
vi.mock('./lib/storage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./lib/storage')>();
  const readStorage = { ...actual.readStorage, loaded: () => false };
  const writeStorage = { setItem: () => false, removeItem: () => false };
  return {
    ...actual,
    readStorage,
    writeStorage,
    readWriteStorage: { ...readStorage, ...writeStorage },
  };
});

const NOTICE =
  "Some of your saved data couldn't be read. Nothing is deleted, and changes won't be saved. Close Plan Says Run and open it again.";

beforeEach(() => {
  vi.stubGlobal('localStorage', new Storage());
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const open = (hash: string) => {
  window.location.hash = hash;
  render(<App />);
};

describe('stored data that could not be read', () => {
  it.each(['#/today', '#/plan', '#/activity', '#/settings', '#/settings/data'])(
    'is not shown as an empty app: %s',
    async (hash) => {
      open(hash);
      expect(await screen.findAllByText(NOTICE)).toHaveLength(1);
      expect(screen.queryByText(/changes? will be lost|Start a new plan/i)).toBeNull();
      expect(screen.queryByRole('button', { name: 'Start a plan' })).toBeNull();
      expect(screen.queryByText('No plan yet')).toBeNull();
      expect(screen.queryByText('No plan right now')).toBeNull();
    },
  );

  it('opens Today instead of setup', async () => {
    open('#/setup/kind');
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/today/));
    expect(await screen.findByText(NOTICE)).toBeTruthy();
  });

  it('offers no other plan beside one that could be read', async () => {
    localStorage.setItem(
      PLAN_KEY,
      JSON.stringify({
        version: 3,
        plan: fixturePlans.benchmark,
        history: [],
        currentId: 'p1',
        fallback: false,
        goalDismissed: false,
      }),
    );
    open('#/plan?date=2026-12-11');
    expect(await screen.findByText(NOTICE)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'New plan' })).toBeNull();
    fireEvent.click(screen.getByRole('link', { name: /^Your plans / }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Your plans' })).toBeTruthy();
    for (const name of ['New plan', 'Set up next plan', 'Change']) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
  });

  it('shows Settings, without a way to the developer view, instead of that view', async () => {
    open('#/settings/developer');
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Developer' })).toBeNull();
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/settings\?/));
  });

  it('says before a delete that the data is still there', async () => {
    open('#/settings/data');
    (await screen.findByRole('button', { name: /^Delete my data/ })).click();
    const sheet = within(await screen.findByRole('dialog', { name: 'Delete my data' }));
    expect(
      sheet.getByText(
        "Some of your data couldn't be read, but it is still here. Before you delete it, close Plan Says Run and open it again.",
      ),
    ).toBeTruthy();
  });
});
