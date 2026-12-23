import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useExport } from '../lib/export/useExport';
import { useRestore } from '../lib/restore/useRestore';
import { useWipe } from '../lib/wipe/useWipe';
import { SettingsData } from './SettingsData';

vi.mock('../lib/export/useExport', () => ({ useExport: vi.fn() }));
vi.mock('../lib/restore/useRestore', () => ({ useRestore: vi.fn() }));
vi.mock('../lib/wipe/useWipe', () => ({ useWipe: vi.fn() }));

const run = vi.fn();
const open = vi.fn();

beforeEach(() => {
  vi.mocked(useExport).mockReturnValue({ busy: undefined, note: undefined, run });
  vi.mocked(useRestore).mockReturnValue({
    phase: 'idle',
    summary: undefined,
    problem: undefined,
    pick: vi.fn(),
    confirm: vi.fn(),
    cancel: vi.fn(),
  });
  vi.mocked(useWipe).mockReturnValue({
    phase: 'closed',
    failed: false,
    open,
    cancel: vi.fn(),
    confirm: vi.fn(),
  });
});
afterEach(() => vi.resetAllMocks());

describe('SettingsData', () => {
  it('is titled Your data and goes back to Settings', () => {
    render(<SettingsData date="2026-12-15" version="1.0.0" />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Your data');
    expect(screen.getByRole('link', { name: 'Back to Settings' }).getAttribute('href')).toBe(
      '#/settings?date=2026-12-15',
    );
  });

  it('lists the exports, the restore and the delete under the title, with the note after them', () => {
    const { container } = render(<SettingsData date="2026-12-15" version="1.0.0" />);
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
    const rows = screen.getAllByRole('button').map((b) => b.textContent);
    expect(rows).toEqual([
      expect.stringContaining('Export everything'),
      expect.stringContaining('Export runs'),
      expect.stringContaining('Restore from a file'),
      expect.stringContaining('Delete my data'),
    ]);
    screen.getByText(
      'The files include your heart rate and training history. They go only where you save them.',
    );
    expect(container.querySelector('.panel')?.nextElementSibling?.textContent).toMatch(
      /^The files include/,
    );
    expect(useExport).toHaveBeenCalledWith('1.0.0');
  });

  it("lists only the exports when the training is a server's", () => {
    render(<SettingsData date="2026-12-15" version="1.0.0" exportOnly />);
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual([
      expect.stringContaining('Export everything'),
      expect.stringContaining('Export runs'),
    ]);
  });

  it('starts the export of the row that is tapped', () => {
    render(<SettingsData date="2026-12-15" version="1.0.0" />);
    fireEvent.click(screen.getByRole('button', { name: /^Export everything/ }));
    expect(run).toHaveBeenLastCalledWith('json');
    fireEvent.click(screen.getByRole('button', { name: /^Export runs/ }));
    expect(run).toHaveBeenLastCalledWith('csv');
  });

  it('turns restore off while connected and says why', () => {
    render(
      <SettingsData date="2026-12-15" version="1.0.0" serverAddress="https://run.example.com" />,
    );
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: /^Restore from a file/ }).disabled,
    ).toBe(true);
    screen.getByText('Disconnect from your server to restore from a file.');
  });

  it('opens the delete sheet from its row and names the server host', () => {
    vi.mocked(useWipe).mockReturnValue({
      phase: 'open',
      failed: false,
      open,
      cancel: vi.fn(),
      confirm: vi.fn(),
    });
    render(
      <SettingsData date="2026-12-15" version="1.0.0" serverAddress="https://run.example.com" />,
    );
    const sheet = within(screen.getByRole('dialog', { name: 'Delete my data' }));
    sheet.getByText('This also disconnects from run.example.com. The server keeps its copy.');
    fireEvent.click(screen.getByRole('button', { name: 'Delete my data' }));
    expect(open).toHaveBeenCalledOnce();
  });
});
