import { checkRunRecord, summarize } from '@openrun/engine';
import type { FitnessEntry, IsoDate } from '@openrun/engine';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { archivePlan } from '../lib/archiveStore';
import { newChainState } from '@openrun/training';
import type { ArchivedPlan } from '@openrun/training';
import { saveFitnessLog } from '../lib/fitnessLog';
import { newId, saveChain } from '../lib/planStore';
import type { RestoreSummary } from '../lib/restore/merge';
import type { RestoreProblem } from '../lib/restore/useRestore';
import { useRestore } from '../lib/restore/useRestore';
import { RUN_SUMMARIES_KEY } from '../lib/runStore';
import { readStorage, readWriteStorage } from '../lib/storage';
import { useWipe } from '../lib/wipe/useWipe';
import { useExport } from '../lib/export/useExport';
import runJson from '../test/fixtures/run.json';
import { fixturePlans } from '../test/plans';
import { ExportRows, SetupData } from './ExportRows';

vi.mock('../lib/export/useExport', () => ({ useExport: vi.fn() }));
vi.mock('../lib/restore/useRestore', () => ({ useRestore: vi.fn() }));
vi.mock('../lib/wipe/useWipe', () => ({ useWipe: vi.fn() }));

const run = vi.fn();
const state = (busy?: 'json' | 'csv', note?: 'gaps' | 'failed') =>
  vi.mocked(useExport).mockReturnValue({ busy, note, run });

const pick = vi.fn();
const cancel = vi.fn();
const nothing: RestoreSummary = {
  plan: { kind: 'none', planHere: false },
  pastPlansAdded: 0,
  runsAdded: 0,
  activitiesAdded: 0,
  activitiesUnreadableHere: false,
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

// The sheets have buttons of their own, so only those of the group's rows
const dataRows = () =>
  within(screen.getByRole('region', { name: 'Your data' }))
    .getAllByRole('button')
    .filter((b): b is HTMLButtonElement => b.closest('[role="dialog"]') === null);

const openDelete = vi.fn();
const wipeState = (phase: 'closed' | 'open' | 'deleting' = 'closed', failed = false) =>
  vi.mocked(useWipe).mockReturnValue({
    phase,
    failed,
    open: openDelete,
    cancel: vi.fn(),
    confirm: vi.fn(),
  });

beforeEach(() => {
  localStorage.clear();
  restoreState();
  wipeState();
});
afterEach(() => {
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

describe('ExportRows', () => {
  it('lists both exports with their format, the restore, the delete and where the files go', () => {
    state();
    render(<ExportRows version="1.0.0" />);
    screen.getByRole('region', { name: 'Your data' });
    expect(screen.getByRole('button', { name: 'Export everything JSON' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Export runs CSV' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Restore from a file' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete my data' })).toBeTruthy();
    screen.getByText(
      'The files include your heart rate and training history. They go only where you save them.',
    );
    expect(useExport).toHaveBeenCalledWith('1.0.0');
  });

  it('restore is off while connected and says why', () => {
    state();
    render(<ExportRows version="1.0.0" serverAddress="https://run.example.com" />);
    const row = screen.getByRole<HTMLButtonElement>('button', { name: /^Restore from a file/ });
    expect(row.disabled).toBe(true);
    screen.getByText('Disconnect from your server to restore from a file.');
    expect(screen.getByLabelText<HTMLInputElement>('Restore from a file').disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Delete my data' }).disabled).toBe(
      false,
    );
  });

  it('names the server host in the delete sheet while connected', () => {
    state();
    wipeState('open');
    render(<ExportRows version="1.0.0" serverAddress="https://run.example.com:8443" />);
    screen.getByText('This also disconnects from run.example.com:8443. The server keeps its copy.');
  });

  it('restore stays on and says nothing when not connected', () => {
    state();
    render(<ExportRows version="1.0.0" />);
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Restore from a file' }).disabled,
    ).toBe(false);
    expect(screen.queryByText(/Disconnect from your server/)).toBeNull();
  });

  it('starts the export of the row that is tapped', () => {
    state();
    render(<ExportRows version="1.0.0" />);
    fireEvent.click(screen.getByRole('button', { name: /^Export everything/ }));
    expect(run).toHaveBeenLastCalledWith('json');
    fireEvent.click(screen.getByRole('button', { name: /^Export runs/ }));
    expect(run).toHaveBeenLastCalledWith('csv');
  });

  it('disables every row while one is made and says which', () => {
    state('csv');
    render(<ExportRows version="1.0.0" />);
    const rows = screen.getAllByRole('button') as HTMLButtonElement[];
    expect(rows.map((r) => r.disabled)).toEqual([true, true, true, true]);
    expect(screen.getByRole('button', { name: 'Export runs Preparing…' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Export everything JSON' })).toBeTruthy();
  });

  it('disables every row while a restore reads or runs, and says which', () => {
    for (const [phase, busy] of [
      ['reading', 'Reading…'],
      ['restoring', 'Restoring…'],
    ] as const) {
      state();
      restoreState(phase);
      const { unmount } = render(<ExportRows version="1.0.0" />);
      const rows = screen.getAllByRole('button') as HTMLButtonElement[];
      expect(rows.map((r) => r.disabled)).toEqual([true, true, true, true]);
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
    expect(order[3]).toContain('Delete my data');
    expect(order[4]).toMatch(/^The files include/);
    const status = screen.getByRole('status');
    expect(status.textContent).toBe(
      "This isn't an openRun export.Some data couldn't be read and isn't in the file.",
    );
    expect(container.querySelector('.panel')?.contains(status)).toBe(false);
    expect(order.at(-3)).toBe(status.textContent);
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
    [
      'a plan',
      () => saveChain(readWriteStorage, newChainState(fixturePlans.benchmark, newId(new Date()))),
    ],
    [
      'a run',
      () =>
        readWriteStorage.setItem(
          RUN_SUMMARIES_KEY,
          JSON.stringify([summarize(checkRunRecord(runJson))]),
        ),
    ],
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

describe('the delete from Settings', () => {
  const row = () => screen.getByRole('button', { name: 'Delete my data' }) as HTMLButtonElement;
  const sheet = () => within(screen.getByRole('dialog', { name: 'Delete my data' }));

  it('opens from its row', () => {
    state();
    render(<ExportRows version="1.0.0" />);
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(row());
    expect(openDelete).toHaveBeenCalledOnce();
  });

  it('keeps every row disabled while deleting', () => {
    state();
    wipeState('deleting');
    render(<ExportRows version="1.0.0" />);
    expect(dataRows().map((r) => r.disabled)).toEqual([true, true, true, true]);
    sheet().getByRole('button', { name: 'Deleting…' });
  });

  it('stays available when stored files cannot be read', () => {
    vi.spyOn(readStorage, 'loaded').mockReturnValue(false);
    state();
    render(<ExportRows version="1.0.0" />);
    expect(row().disabled).toBe(false);
  });

  it('offers the export only when something is stored', () => {
    state();
    wipeState('open');
    const { unmount } = render(<ExportRows version="1.0.0" />);
    expect(sheet().queryByRole('button', { name: 'Export everything' })).toBeNull();
    unmount();
    saveFitnessLog(readWriteStorage, fitness);
    render(<ExportRows version="1.0.0" />);
    fireEvent.click(sheet().getByRole('button', { name: 'Export everything' }));
    expect(run).toHaveBeenCalledWith('json');
  });

  it('shows the note of an export only in the sheet that started it', () => {
    state(undefined, 'failed');
    saveFitnessLog(readWriteStorage, fitness);
    wipeState('open');
    render(<ExportRows version="1.0.0" />);
    expect(screen.queryAllByText(/Couldn't make the file/)).toHaveLength(0);
    fireEvent.click(sheet().getByRole('button', { name: 'Export everything' }));
    expect(screen.getAllByText(/Couldn't make the file/)).toHaveLength(1);
    expect(sheet().getByRole('status').textContent).toContain("Couldn't make the file.");
  });

  it('says when nothing could be deleted', () => {
    state();
    wipeState('open', true);
    render(<ExportRows version="1.0.0" />);
    expect(sheet().getByRole('status').textContent).toBe(
      "Couldn't delete your data. Nothing was changed.",
    );
  });
});

describe('SetupData', () => {
  it('exports everything from a button, with the same busy text and notes', () => {
    state();
    const { rerender } = render(<SetupData version="1.0.0" exportable deletable />);
    fireEvent.click(screen.getByRole('button', { name: 'Export your data' }));
    expect(run).toHaveBeenCalledWith('json');
    state('json');
    rerender(<SetupData version="1.0.0" exportable deletable />);
    const button = screen.getByRole('button', {
      name: 'Export your data Preparing…',
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    state(undefined, 'failed');
    rerender(<SetupData version="1.0.0" exportable deletable />);
    expect(screen.getByText(/Couldn't make the file\./)).toBeTruthy();
  });

  it.each(['delete', 'restore'] as const)(
    'shows an export note only in the %s sheet while it is open',
    (sheet) => {
      state(undefined, 'failed');
      saveFitnessLog(readWriteStorage, fitness);
      if (sheet === 'delete') wipeState('open');
      else restoreState('preview', undefined, nothing);
      render(<SetupData version="1.0.0" exportable deletable />);
      expect(screen.queryAllByText(/Couldn't make the file/)).toHaveLength(0);
      const dialog = within(screen.getByRole('dialog'));
      fireEvent.click(dialog.getByRole('button', { name: /^Export/ }));
      expect(screen.getAllByText(/Couldn't make the file/)).toHaveLength(1);
      expect(dialog.getByText(/Couldn't make the file/)).toBeTruthy();
    },
  );

  it('offers the restore as a tappable row, and only offers the export when asked', () => {
    state();
    render(<SetupData version="1.0.0" exportable={false} deletable={false} />);
    const restore = screen.getByRole('button', { name: 'Restore from a file' });
    expect(restore.querySelector('.row-chevron')).toBeTruthy();
    expect(dataRows()).toEqual([restore]);
    expect(screen.queryByRole('button', { name: 'Export your data' })).toBeNull();
  });

  it('offers the delete as the last row, only when asked', () => {
    state();
    const { rerender } = render(<SetupData version="1.0.0" exportable deletable />);
    const names = dataRows().map((b) => b.textContent?.trim());
    expect(names).toEqual(['Export your data', 'Restore from a file', 'Delete my data']);
    fireEvent.click(screen.getByRole('button', { name: 'Delete my data' }));
    expect(openDelete).toHaveBeenCalledOnce();
    rerender(<SetupData version="1.0.0" exportable deletable={false} />);
    expect(screen.queryByRole('button', { name: 'Delete my data' })).toBeNull();
  });

  it('disables the export and the restore while deleting', () => {
    state();
    wipeState('deleting');
    render(<SetupData version="1.0.0" exportable deletable />);
    expect(dataRows().map((r) => r.disabled)).toEqual([true, true, true]);
  });

  it('disables the restore and the delete while an export runs', () => {
    state('json');
    render(<SetupData version="1.0.0" exportable deletable />);
    const buttons = screen.getAllByRole('button') as HTMLButtonElement[];
    expect(buttons.map((b) => b.disabled)).toEqual([true, true, true]);
  });

  it.each(['reading', 'restoring'] as const)(
    'disables every row while a restore is %s',
    (phase) => {
      state();
      restoreState(phase);
      render(<SetupData version="1.0.0" exportable deletable />);
      const buttons = screen.getAllByRole('button') as HTMLButtonElement[];
      expect(buttons.map((b) => b.disabled)).toEqual([true, true, true]);
    },
  );

  it('shows what the restore is busy with and its problems in a status that stays mounted', () => {
    state();
    const { rerender } = render(<SetupData version="1.0.0" exportable={false} deletable={false} />);
    const status = screen.getByRole('status');
    expect(status.textContent).toBe('');
    restoreState('reading');
    rerender(<SetupData version="1.0.0" exportable={false} deletable={false} />);
    screen.getByRole('button', { name: 'Restore from a file Reading…' });
    restoreState('idle', 'newer');
    rerender(<SetupData version="1.0.0" exportable={false} deletable={false} />);
    expect(screen.getByRole('status')).toBe(status);
    expect(status.textContent).toBe('This file is from a newer openRun. Update the app first.');
  });
});
