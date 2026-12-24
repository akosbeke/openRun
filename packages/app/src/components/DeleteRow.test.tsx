import type { FitnessEntry, IsoDate } from '@plansays/engine';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ON_KEY, REMOVE_KEY } from '../lib/calendar/sync';
import { saveFitnessLog } from '../lib/fitnessLog';
import { restartApp } from '../lib/restart';
import { readStorage, readWriteStorage } from '../lib/storage';
import { runWipe } from '../lib/wipe/run';
import { ExportRows } from './ExportRows';

const platform = vi.hoisted(() => ({ name: 'ios' }));
vi.mock('@capacitor/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@capacitor/core')>();
  return {
    ...actual,
    Capacitor: { ...actual.Capacitor, getPlatform: () => platform.name },
  };
});
vi.mock('../lib/restart', () => ({ restartApp: vi.fn() }));
vi.mock('../lib/wipe/run', () => ({ runWipe: vi.fn() }));

const fitness: FitnessEntry[] = [
  { date: '2026-12-01' as IsoDate, vdot: 50, cause: { kind: 'plan', planKind: 'race' } },
];
const CALENDAR = 'The sessions Plan Says Run added to its calendar';
const row = () => screen.getByRole('button', { name: 'Delete my data' });
const button = (name: string) => screen.getByRole('button', { name });
const open = () => {
  saveFitnessLog(readWriteStorage, fitness);
  render(<ExportRows version="1.0.0" />);
  fireEvent.click(row());
};

beforeEach(() => {
  localStorage.clear();
  platform.name = 'ios';
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

describe('DeleteRow', () => {
  it('opens the sheet and deletes nothing on Cancel, with focus back on the row', () => {
    open();
    screen.getByRole('dialog', { name: 'Delete my data' });
    fireEvent.click(button('Cancel'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(row());
    expect(runWipe).not.toHaveBeenCalled();
  });

  it.each([
    [ON_KEY, 1],
    [REMOVE_KEY, 1],
    [undefined, 0],
  ])('names the calendar while it is on or still to be removed: %s', (key, times) => {
    if (key !== undefined) localStorage.setItem(key, '1');
    open();
    expect(screen.queryAllByText(CALENDAR)).toHaveLength(times);
  });

  it('names the calendar when it cannot read whether there is one', () => {
    vi.spyOn(readStorage, 'loaded').mockReturnValue(false);
    open();
    screen.getByText(CALENDAR);
  });

  it('names no calendar on Android', () => {
    platform.name = 'android';
    localStorage.setItem(ON_KEY, '1');
    vi.spyOn(readStorage, 'loaded').mockReturnValue(false);
    open();
    expect(screen.queryByText(CALENDAR)).toBeNull();
  });

  it('does not take focus before the sheet was open', () => {
    render(<ExportRows version="1.0.0" />);
    expect(document.activeElement).toBe(document.body);
  });

  it('deletes once and stays open, whatever is tapped while deleting', async () => {
    let finish: (result: 'deleted') => void = () => undefined;
    vi.mocked(runWipe).mockReturnValue(new Promise((resolve) => (finish = resolve)));
    open();
    const confirm = button('Delete everything');
    // Both taps land before React draws the disabled button
    act(() => {
      confirm.click();
      confirm.click();
    });
    fireEvent.click(button('Deleting…'));
    fireEvent.click(button('Cancel'));
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(document.querySelector('.sheet-backdrop') as HTMLElement);
    screen.getByRole('dialog', { name: 'Delete my data' });
    expect(runWipe).toHaveBeenCalledOnce();
    expect(restartApp).not.toHaveBeenCalled();
    await act(async () => finish('deleted'));
    expect(restartApp).toHaveBeenCalledOnce();
    button('Deleting…');
  });

  it('stays open with the reason when nothing was deleted, and can be tried again', async () => {
    vi.mocked(runWipe).mockResolvedValue('failed');
    open();
    await act(async () => button('Delete everything').click());
    screen.getByText("Couldn't delete your data. Nothing was changed.");
    expect(restartApp).not.toHaveBeenCalled();
    await act(async () => button('Delete everything').click());
    expect(runWipe).toHaveBeenCalledTimes(2);
  });
});
