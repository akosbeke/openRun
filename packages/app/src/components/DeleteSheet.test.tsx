import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeleteSheet } from './DeleteSheet';

function show(over: Partial<Parameters<typeof DeleteSheet>[0]> = {}) {
  const fns = { onExport: vi.fn(), onDelete: vi.fn(), onCancel: vi.fn() };
  render(
    <DeleteSheet
      native={true}
      calendar={false}
      host={undefined}
      unreadable={false}
      canExport={true}
      exporting={false}
      exportNote={undefined}
      deleting={false}
      failed={false}
      {...fns}
      {...over}
    />,
  );
  return fns;
}

// The text beside a label
const line = (label: string) => screen.getByText(label).nextElementSibling?.textContent;
// Without the handle every sheet has
const buttons = () =>
  (screen.getAllByRole('button') as HTMLButtonElement[]).filter((b) => b !== handle());
const handle = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Dismiss' });
const tryToClose = () => {
  fireEvent.keyDown(document, { key: 'Escape' });
  fireEvent.click(document.querySelector('.sheet-backdrop') as HTMLElement);
};

afterEach(cleanup);

describe('DeleteSheet', () => {
  it('delete while connected says it disconnects', () => {
    show({ host: 'run.example.com' });
    screen.getByText('This also disconnects from run.example.com. The server keeps its copy.');
  });

  it('says nothing about a server when not connected', () => {
    show();
    expect(screen.queryByText(/disconnects from/)).toBeNull();
  });

  it('says what goes from the iPhone and the Watch, and what stays', () => {
    show();
    screen.getByRole('dialog', { name: 'Delete my data' });
    screen.getByRole('heading', { name: 'Delete my data' });
    expect(line('Deleted from this iPhone')).toBe('Your plans, runs, fitness history and settings');
    expect(line('Removed from your Watch')).toBe('The workouts Plan Says Run scheduled');
    expect(line('Not deleted')).toBe('Runs in Apple Health, files you exported and iPhone backups');
    screen.getByText("This can't be undone.");
  });

  it('names the sessions in the calendar among what goes from the iPhone, only when there is one', () => {
    show({ calendar: true });
    expect(
      [...(screen.getByText('Deleted from this iPhone').nextElementSibling?.children ?? [])].map(
        (p) => p.textContent,
      ),
    ).toEqual([
      'Your plans, runs, fitness history and settings',
      'The sessions Plan Says Run added to its calendar',
    ]);
    cleanup();
    show();
    expect(screen.queryByText(/calendar/)).toBeNull();
  });

  it('names the browser, without the Watch and Apple Health', () => {
    show({ native: false });
    expect(line('Deleted from this browser')).toBe(
      'Your plans, runs, fitness history and settings',
    );
    expect(screen.queryByText('Removed from your Watch')).toBeNull();
    expect(line('Not deleted')).toBe('Files you exported');
    screen.getByText("This can't be undone.");
  });

  it('exports, deletes and cancels from its buttons, in that order', () => {
    const { onExport, onDelete, onCancel } = show();
    expect(buttons().map((b) => b.textContent)).toEqual([
      'Export everything',
      'Delete everything',
      'Cancel',
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Export everything' }));
    expect(onExport).toHaveBeenCalledOnce();
    expect(onDelete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete everything' }));
    expect(onDelete).toHaveBeenCalledOnce();
    expect(onCancel).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('leaves the export out when there is nothing to export', () => {
    show({ canExport: false });
    expect(buttons().map((b) => b.textContent)).toEqual(['Delete everything', 'Cancel']);
  });

  it('cancels on Escape and on the backdrop', () => {
    const { onCancel } = show();
    tryToClose();
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['deleting', ['Export everything', 'Deleting…', 'Cancel']],
    ['exporting', ['Preparing…', 'Delete everything', 'Cancel']],
  ])('while %s says so, disables every button and cannot be closed', (busy, names) => {
    const { onCancel } = show({ [busy]: true });
    expect(buttons().map((b) => b.textContent)).toEqual(names);
    expect(buttons().map((b) => b.disabled)).toEqual([true, true, true]);
    expect(handle().disabled).toBe(true);
    tryToClose();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('says in its status that the delete failed, and how the export went', () => {
    show();
    expect(screen.getByRole('status').textContent).toBe('');
    cleanup();
    show({ failed: true });
    expect(screen.getByRole('status').textContent).toBe(
      "Couldn't delete your data. Nothing was changed.",
    );
    cleanup();
    show({ exportNote: "Couldn't make the file." });
    expect(screen.getByRole('status').textContent).toBe("Couldn't make the file.");
  });
});
