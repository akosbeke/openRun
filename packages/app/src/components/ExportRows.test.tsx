import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useExport } from '../lib/export/useExport';
import { useRestore } from '../lib/restore/useRestore';
import { ExportRows, SetupExport, SetupRestore } from './ExportRows';

vi.mock('../lib/export/useExport', () => ({ useExport: vi.fn() }));
vi.mock('../lib/restore/useRestore', () => ({ useRestore: vi.fn() }));

const run = vi.fn();
const state = (busy?: 'json' | 'csv', note?: 'gaps' | 'failed') =>
  vi.mocked(useExport).mockReturnValue({ busy, note, run });

const pick = vi.fn();
const restoreState = (
  phase: 'idle' | 'reading' | 'preview' | 'restoring' = 'idle',
  problem?: never,
) =>
  vi.mocked(useRestore).mockReturnValue({
    phase,
    summary: undefined,
    problem,
    pick,
    confirm: vi.fn(),
    cancel: vi.fn(),
  });

beforeEach(() => restoreState());
afterEach(() => vi.resetAllMocks());

describe('ExportRows', () => {
  it('lists both exports with their format, the restore and where the files go', () => {
    state();
    render(<ExportRows version="1.0.0" />);
    screen.getByRole('heading', { name: 'Your data' });
    expect(screen.getByRole('button', { name: 'Export everything JSON' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Export runs CSV' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Restore from a file' })).toBeTruthy();
    screen.getByText(
      'The files include your heart rate and training history. They go only where you save them.',
    );
    expect(useExport).toHaveBeenCalledWith('1.0.0');
  });

  it('starts the export of the row that is tapped', () => {
    state();
    render(<ExportRows version="1.0.0" />);
    fireEvent.click(screen.getByRole('button', { name: /^Export everything/ }));
    expect(run).toHaveBeenLastCalledWith('json');
    fireEvent.click(screen.getByRole('button', { name: /^Export runs/ }));
    expect(run).toHaveBeenLastCalledWith('csv');
  });

  it('disables both rows while one is made and says which', () => {
    state('csv');
    render(<ExportRows version="1.0.0" />);
    const rows = screen.getAllByRole('button') as HTMLButtonElement[];
    expect(rows.map((r) => r.disabled)).toEqual([true, true, true]);
    expect(screen.getByRole('button', { name: 'Export runs Preparing…' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Export everything JSON' })).toBeTruthy();
  });

  it('disables all three rows while a restore reads or runs, and says which', () => {
    for (const [phase, busy] of [
      ['reading', 'Reading…'],
      ['restoring', 'Restoring…'],
    ] as const) {
      state();
      restoreState(phase);
      const { unmount } = render(<ExportRows version="1.0.0" />);
      const rows = screen.getAllByRole('button') as HTMLButtonElement[];
      expect(rows.map((r) => r.disabled)).toEqual([true, true, true]);
      screen.getByRole('button', { name: `Restore from a file ${busy}` });
      unmount();
    }
  });

  it('says when some data is missing from the file', () => {
    state(undefined, 'gaps');
    render(<ExportRows version="1.0.0" />);
    expect(screen.getByRole('status').textContent).toBe(
      "Some data couldn't be read and isn't in the file.",
    );
  });

  it('says when the file could not be made', () => {
    state(undefined, 'failed');
    render(<ExportRows version="1.0.0" />);
    expect(screen.getByRole('status').textContent).toBe(
      "Couldn't make the file. Try again, and free up some space if it keeps failing.",
    );
  });
});

describe('SetupExport', () => {
  it('exports everything from a button, with the same busy text and notes', () => {
    state();
    const { rerender } = render(<SetupExport version="1.0.0" />);
    fireEvent.click(screen.getByRole('button', { name: 'Export your data' }));
    expect(run).toHaveBeenCalledWith('json');
    state('json');
    rerender(<SetupExport version="1.0.0" />);
    const button = screen.getByRole('button', { name: 'Preparing…' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    state(undefined, 'failed');
    rerender(<SetupExport version="1.0.0" />);
    expect(screen.getByRole('status').textContent).toContain("Couldn't make the file.");
  });
});

describe('SetupRestore', () => {
  it('offers the restore as a button and shows what it is busy with', () => {
    state();
    const { rerender } = render(<SetupRestore version="1.0.0" />);
    screen.getByRole('button', { name: 'Restore from a file' });
    restoreState('reading');
    rerender(<SetupRestore version="1.0.0" />);
    const button = screen.getByRole('button', { name: 'Reading…' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });
});
