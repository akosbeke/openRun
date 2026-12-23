import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { textFor } from '@openrun/text';
import { beforeEach, expect, it, vi } from 'vitest';
import { TextContext } from '../lib/text';
import { DemoNote } from './DemoNote';

beforeEach(() => localStorage.clear());

const show = (onStart = vi.fn(() => Promise.resolve(true))) => {
  render(<DemoNote onStart={onStart} />);
  return onStart;
};
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const note = () => screen.queryByRole('region', { name: 'This is a demo' });

it('says that this is a demo with an example runner', () => {
  show();
  expect(note()?.textContent).toContain(
    "You're looking at an example runner. What you change stays in this browser, and is gone if you clear its data.",
  );
});

it('is hidden by Hide, and stays hidden after a reload', () => {
  show();
  press('Hide');
  expect(note()).toBeNull();
  cleanup();
  show();
  expect(note()).toBeNull();
});

it('asks before the own plan is started', async () => {
  const onStart = show();
  press('Start with your own plan');
  expect(screen.getByRole('dialog').textContent).toContain(
    'This removes the example runner and everything you changed in it.',
  );
  expect(onStart).not.toHaveBeenCalled();
  await act(async () => press('Start my own plan'));
  expect(onStart).toHaveBeenCalledTimes(1);
});

it('leaves everything as it is on Cancel', () => {
  const onStart = show();
  press('Start with your own plan');
  press('Cancel');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(onStart).not.toHaveBeenCalled();
  expect(note()).not.toBeNull();
});

it('locks the sheet while the browser is cleared', () => {
  const onStart = show(vi.fn(() => new Promise<boolean>(() => {})));
  press('Start with your own plan');
  press('Start my own plan');
  for (const name of ['Deleting…', 'Cancel']) {
    expect(screen.getByRole<HTMLButtonElement>('button', { name }).disabled).toBe(true);
  }
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  expect(screen.getByRole('dialog')).not.toBeNull();
  expect(onStart).toHaveBeenCalledTimes(1);
});

it('stays open and says so when the browser could not be cleared', async () => {
  show(vi.fn(() => Promise.resolve(false)));
  press('Start with your own plan');
  expect(screen.getByRole('status').textContent).toBe('');
  await act(async () => press('Start my own plan'));
  expect(screen.getByRole('status').textContent).toBe(
    "This browser's data couldn't be cleared. Nothing was deleted. Try again.",
  );
  expect(
    screen.getByRole<HTMLButtonElement>('button', { name: 'Start my own plan' }).disabled,
  ).toBe(false);
});

it.each([
  ['hu', 'Ez egy demó', 'Saját tervvel kezdem', 'Elrejtés'],
  ['de', 'Das ist eine Demo', 'Eigenen Plan starten', 'Ausblenden'],
] as const)('is in the language of the app: %s', (language, title, start, hide) => {
  render(
    <TextContext.Provider value={textFor(language)}>
      <DemoNote onStart={vi.fn()} />
    </TextContext.Provider>,
  );
  expect(screen.getByRole('region', { name: title })).not.toBeNull();
  expect(screen.getByRole('button', { name: start })).not.toBeNull();
  expect(screen.getByRole('button', { name: hide })).not.toBeNull();
});
