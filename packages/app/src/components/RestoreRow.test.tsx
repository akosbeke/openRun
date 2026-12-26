import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { textFor } from '@plansays/text';
import type { RestoreProblem } from '@plansays/text';
import { readStorage } from '../lib/storage';
import { RestoreRow, StatusNotes, restoreNote } from './RestoreRow';

const pick = vi.fn();
const FIRST = { code: 'failed', text: 'First' } as const;
const draw = (disabled = false, busy?: string, open = false) =>
  render(<RestoreRow pick={pick} disabled={disabled} busy={busy} open={open} connected={false} />);
const input = () => screen.getByLabelText('Restore from a file') as HTMLInputElement;
const file = () => new File(['{}'], 'plansays.json', { type: 'application/json' });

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
    ['notExport', "This isn't a Plan Says Run export."],
    ['older', "This file is from an earlier test version of Plan Says Run and can't be restored."],
    ['newer', 'This file is from a newer Plan Says Run. Update the app first.'],
    ['failed', "Couldn't restore. Nothing was changed."],
    ['tooBig', "This file is too big for this browser's storage. Restore it on an iPhone."],
    [
      'unreadableHere',
      "Some stored files can't be read right now. Reopen Plan Says Run and try again.",
    ],
  ])('says %s', (problem, text) => {
    expect(restoreNote(problem, textFor('en'))).toEqual({ code: problem, text });
  });

  it('says nothing without a problem when stored files can be read', () => {
    expect(restoreNote(undefined, textFor('en'))).toBeUndefined();
  });

  it('keeps its status container mounted while empty, so a note is announced when it is filled', () => {
    const { rerender } = render(<StatusNotes notes={[undefined]} />);
    const status = screen.getByRole('status');
    expect(status.textContent).toBe('');
    rerender(<StatusNotes notes={[FIRST, undefined, { code: 'gaps', text: 'Second' }]} />);
    expect(screen.getByRole('status')).toBe(status);
    expect(status.textContent).toBe('FirstSecond');
  });

  it('scrolls to a note that fills later, not to one that stands there from the start', () => {
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView').mockReturnValue(undefined);
    const { rerender } = render(<StatusNotes notes={[FIRST]} />);
    rerender(<StatusNotes notes={[FIRST]} />);
    rerender(<StatusNotes notes={[undefined]} />);
    expect(scroll).not.toHaveBeenCalled();
    rerender(<StatusNotes notes={[FIRST]} />);
    rerender(<StatusNotes notes={[{ ...FIRST, text: 'In another language' }]} />);
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ block: 'nearest' });
    expect(scroll.mock.contexts[0]).toBe(screen.getByRole('status'));
  });

  it('puts focus back on the button when the preview closes, without scrolling', () => {
    const view = draw(true, undefined, true);
    const button = screen.getByRole('button', { name: 'Restore from a file' });
    expect(document.activeElement).not.toBe(button);
    const focus = vi.spyOn(button, 'focus');
    view.rerender(
      <RestoreRow pick={pick} disabled={false} busy={undefined} open={false} connected={false} />,
    );
    expect(document.activeElement).toBe(button);
    expect(focus.mock.calls).toEqual([[{ preventScroll: true, focusVisible: false }]]);
  });

  it('does not take focus when it was never open', () => {
    draw();
    expect(document.activeElement).toBe(document.body);
  });

  it('is disabled while another save runs, and shows what it is busy with', () => {
    draw(true, 'Reading…');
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
    expect(restoreNote(undefined, textFor('en'))?.text).toBe(
      "Some stored files can't be read right now. Reopen Plan Says Run and try again.",
    );
  });
});
