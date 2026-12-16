import { checkRunRecord, summarize } from '@openrun/engine';
import type { FitnessEntry, IsoDate } from '@openrun/engine';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { archivePlan } from '../lib/archiveStore';
import type { ArchivedPlan } from '../lib/archiveStore';
import { saveFitnessLog } from '../lib/fitnessLog';
import { newChainState, saveChain } from '../lib/planStore';
import type { RestoreSummary } from '../lib/restore/merge';
import type { RestoreProblem } from '../lib/restore/useRestore';
import { useRestore } from '../lib/restore/useRestore';
import { saveSummaries } from '../lib/runStore';
import { readWriteStorage } from '../lib/storage';
import { useExport } from '../lib/export/useExport';
import runJson from '../test/fixtures/run.json';
import { fixturePlans } from '../test/plans';
import { ExportRows, SetupData } from './ExportRows';

vi.mock('../lib/export/useExport', () => ({ useExport: vi.fn() }));
vi.mock('../lib/restore/useRestore', () => ({ useRestore: vi.fn() }));

const run = vi.fn();
const state = (busy?: 'json' | 'csv', note?: 'gaps' | 'failed') =>
  vi.mocked(useExport).mockReturnValue({ busy, note, run });

const pick = vi.fn();
const cancel = vi.fn();
const nothing: RestoreSummary = {
  plan: { kind: 'none', planHere: false },
  pastPlansAdded: 0,
  runsAdded: 0,
  runsHere: 0,
  unlogged: 0,
  unreadable: [],
  incomplete: false,
};
const restoreState = (
  phase: 'idle' | 'reading' | 'preview' | 'restoring' = 'idle',
  problem?: RestoreProblem,
  summary?: RestoreSummary,
) =>
  vi.mocked(useRestore).mockReturnValue({
    phase,
    summary,
    problem,
    pick,
    confirm: vi.fn(),
    cancel,
  });

beforeEach(() => {
  localStorage.clear();
  restoreState();
});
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

  it('orders the rows, then the note about the files, then the status notes', () => {
    state(undefined, 'gaps');
    restoreState('idle', 'notExport');
    const { container } = render(<ExportRows version="1.0.0" />);
    const order = [...container.querySelectorAll('button, p, [role="status"]')].map(
      (el) => el.textContent,
    );
    expect(order[0]).toContain('Export everything');
    expect(order[1]).toContain('Export runs');
    expect(order[2]).toContain('Restore from a file');
    expect(order[3]).toMatch(/^The files include/);
    const status = screen.getByRole('status');
    expect(status.textContent).toBe(
      "This isn't an openRun export.Some data couldn't be read and isn't in the file.",
    );
    expect(status.previousElementSibling?.textContent).toMatch(/^The files include/);
  });

  it('keeps one status container mounted while there is nothing to say', () => {
    state();
    const { rerender } = render(<ExportRows version="1.0.0" />);
    const status = screen.getByRole('status');
    expect(status.textContent).toBe('');
    restoreState('idle', 'failed');
    rerender(<ExportRows version="1.0.0" />);
    expect(screen.getByRole('status')).toBe(status);
    expect(status.textContent).toBe("Couldn't restore. Nothing was changed.");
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

const fitness: FitnessEntry[] = [
  { date: '2026-12-01' as IsoDate, vdot: 50, cause: { kind: 'plan', planKind: 'race' } },
];
const archived: ArchivedPlan = {
  id: 'a',
  plan: fixturePlans.baseOpenEnded,
  history: [],
  outcome: 'completed',
  archivedAt: '2026-12-10T07:00:00.000Z',
};

describe('the restore preview from Settings', () => {
  const exportButton = () => screen.queryByRole('button', { name: "Export what's here now" });
  const open = () => {
    restoreState('preview', undefined, nothing);
    render(<ExportRows version="1.0.0" />);
  };

  it('leaves the export out when nothing is stored', () => {
    state();
    open();
    expect(exportButton()).toBeNull();
  });

  it.each<[string, () => void]>([
    ['a plan', () => saveChain(readWriteStorage, newChainState(fixturePlans.benchmark))],
    ['a run', () => saveSummaries(readWriteStorage, [summarize(checkRunRecord(runJson))])],
    ['a past plan', () => archivePlan(readWriteStorage, archived)],
    ['a fitness entry', () => saveFitnessLog(readWriteStorage, fitness)],
  ])('offers the export when %s is stored', (_name, store) => {
    state();
    store();
    open();
    expect(exportButton()).toBeTruthy();
  });

  it('does not show an export note from before the sheet opened', () => {
    state(undefined, 'failed');
    saveFitnessLog(readWriteStorage, fitness);
    open();
    const sheet = within(screen.getByRole('dialog'));
    expect(sheet.queryByText(/Couldn't make the file/)).toBeNull();
    expect(screen.queryAllByText(/Couldn't make the file/)).toHaveLength(0);
  });

  it('shows the note of an export started from the sheet', () => {
    state(undefined, 'failed');
    saveFitnessLog(readWriteStorage, fitness);
    open();
    fireEvent.click(screen.getByRole('button', { name: "Export what's here now" }));
    expect(run).toHaveBeenCalledWith('json');
    expect(within(screen.getByRole('dialog')).getByRole('status').textContent).toContain(
      "Couldn't make the file.",
    );
  });

  it('opens without the note of an export started from an earlier preview', () => {
    state(undefined, 'failed');
    saveFitnessLog(readWriteStorage, fitness);
    restoreState('preview', undefined, nothing);
    const { rerender } = render(<ExportRows version="1.0.0" />);
    fireEvent.click(screen.getByRole('button', { name: "Export what's here now" }));
    expect(within(screen.getByRole('dialog')).getByText(/Couldn't make the file/)).toBeTruthy();

    restoreState();
    rerender(<ExportRows version="1.0.0" />);
    expect(screen.queryByRole('dialog')).toBeNull();
    restoreState('preview', undefined, { ...nothing });
    rerender(<ExportRows version="1.0.0" />);
    expect(within(screen.getByRole('dialog')).queryByText(/Couldn't make the file/)).toBeNull();
  });
});

describe('SetupData', () => {
  it('exports everything from a button, with the same busy text and notes', () => {
    state();
    const { rerender } = render(<SetupData version="1.0.0" exportable />);
    fireEvent.click(screen.getByRole('button', { name: 'Export your data' }));
    expect(run).toHaveBeenCalledWith('json');
    state('json');
    rerender(<SetupData version="1.0.0" exportable />);
    const button = screen.getByRole('button', { name: 'Preparing…' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    state(undefined, 'failed');
    rerender(<SetupData version="1.0.0" exportable />);
    expect(screen.getByText(/Couldn't make the file\./)).toBeTruthy();
  });

  it('offers the restore as a tappable row, and only offers the export when asked', () => {
    state();
    const { container } = render(<SetupData version="1.0.0" exportable={false} />);
    screen.getByRole('button', { name: 'Restore from a file' });
    expect(container.querySelector('.settings-chevron')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Export your data' })).toBeNull();
  });

  it('disables the restore while an export runs', () => {
    state('json');
    render(<SetupData version="1.0.0" exportable />);
    const buttons = screen.getAllByRole('button') as HTMLButtonElement[];
    expect(buttons.map((b) => b.disabled)).toEqual([true, true]);
  });

  it.each(['reading', 'restoring'] as const)(
    'disables both rows while a restore is %s',
    (phase) => {
      state();
      restoreState(phase);
      render(<SetupData version="1.0.0" exportable />);
      const buttons = screen.getAllByRole('button') as HTMLButtonElement[];
      expect(buttons.map((b) => b.disabled)).toEqual([true, true]);
    },
  );

  it('shows what the restore is busy with and its problems in a status that stays mounted', () => {
    state();
    const { rerender } = render(<SetupData version="1.0.0" exportable={false} />);
    const status = screen.getByRole('status');
    expect(status.textContent).toBe('');
    restoreState('reading');
    rerender(<SetupData version="1.0.0" exportable={false} />);
    screen.getByRole('button', { name: 'Reading…' });
    restoreState('idle', 'newer');
    rerender(<SetupData version="1.0.0" exportable={false} />);
    expect(screen.getByRole('status')).toBe(status);
    expect(status.textContent).toBe('This file is from a newer openRun. Update the app first.');
  });
});
