import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RestoreProblem } from '../lib/restore/useRestore';
import { readStorage } from '../lib/storage';
import { RestoreRow } from './RestoreRow';

const pick = vi.fn();
const draw = (problem?: RestoreProblem, disabled = false, busy?: string) =>
  render(<RestoreRow pick={pick} problem={problem} disabled={disabled} busy={busy} />);
const input = () => screen.getByLabelText('Restore from a file') as HTMLInputElement;
const file = () => new File(['{}'], 'openrun.json', { type: 'application/json' });

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  pick.mockReset();
});

describe('RestoreRow', () => {
  it('is a row with a hidden file input that takes JSON', () => {
    draw();
    screen.getByRole('button', { name: 'Restore from a file' });
    expect(input().accept).toBe('application/json,.json');
    expect(input().hidden).toBe(true);
  });

  it('opens the file picker from the button, and the input is not a second keyboard stop', () => {
    draw();
    const click = vi.spyOn(input(), 'click');
    fireEvent.click(screen.getByRole('button', { name: 'Restore from a file' }));
    expect(click).toHaveBeenCalledOnce();
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('passes a picked file on, and again when the same file is picked twice', () => {
    draw();
    const f = file();
    for (let i = 0; i < 2; i++) {
      fireEvent.change(input(), { target: { files: [f] } });
      expect(input().value).toBe('');
    }
    expect(pick).toHaveBeenCalledTimes(2);
    expect(pick).toHaveBeenLastCalledWith(f);
  });

  it.each<[RestoreProblem, string]>([
    ['notExport', "This isn't an openRun export."],
    ['newer', 'This file is from a newer openRun. Update the app first.'],
    ['failed', "Couldn't restore. Nothing was changed."],
    ['tooBig', "This file is too big for this browser's storage. Restore it on an iPhone."],
    ['unreadableHere', "Some stored files can't be read right now. Reopen openRun and try again."],
  ])('says %s in a status note', (problem, text) => {
    draw(problem);
    expect(screen.getByRole('status').textContent).toBe(text);
  });

  it('shows no note without a problem', () => {
    draw();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('is disabled while another save runs, and shows what it is busy with', () => {
    draw(undefined, true, 'Reading…');
    const button = screen.getByRole('button', { name: 'Restore from a file Reading…' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(input().disabled).toBe(true);
  });

  it('is disabled with a note when stored files cannot be read', () => {
    vi.spyOn(readStorage, 'loaded').mockReturnValue(false);
    draw();
    expect(
      (screen.getByRole('button', { name: 'Restore from a file' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(screen.getByRole('status').textContent).toBe(
      "Some stored files can't be read right now. Reopen openRun and try again.",
    );
  });
});
