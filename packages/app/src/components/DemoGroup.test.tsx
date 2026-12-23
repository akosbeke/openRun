import { act, fireEvent, render, screen } from '@testing-library/react';
import { textFor } from '@plansays/text';
import { expect, it, vi } from 'vitest';
import type { DemoGroupView } from '../demo/state';
import { TextContext } from '../lib/text';
import { DemoGroup } from './DemoGroup';

const show = (view: DemoGroupView) => {
  const onStart = vi.fn<(view: DemoGroupView) => Promise<boolean>>(() => Promise.resolve(true));
  const onReset = vi.fn<(view: DemoGroupView) => Promise<boolean>>(() => Promise.resolve(true));
  render(<DemoGroup view={view} onStart={onStart} onReset={onReset} />);
  return { onStart, onReset };
};
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const group = () => screen.getByRole('region', { name: 'Demo' });
const NEEDS_IPHONE = 'Runs from the Watch and from Health need the iPhone app.';
const buttons = () => [...group().querySelectorAll('button')].map((b) => b.textContent);

it.each([
  [
    'example',
    "You're looking at an example runner. What you change stays in this browser, and is gone if you clear its data.",
    ['Start with your own plan', 'Reset the example'],
  ],
  [
    'own',
    'Your plan is only in this browser. To keep a copy, export it under Your data.',
    ['Reset the example'],
  ],
  [
    'noPlan',
    'What you enter stays in this browser, and is gone if you clear its data.',
    ['Reset the example'],
  ],
] as const)('says what applies to the %s and what it can do', (view, sentence, actions) => {
  show(view);
  expect(group().textContent).toContain(sentence);
  expect(group().textContent).toContain(NEEDS_IPHONE);
  expect(buttons().map((b) => b?.trim())).toEqual(actions);
});

it.each([
  ['example', 'The example runner starts fresh. Your changes to it are removed.'],
  ['noPlan', 'Anything you entered is deleted, and the example runner comes back.'],
  [
    'own',
    "Your plan and everything you entered are deleted, and the example runner comes back. This can't be undone.",
  ],
] as const)('asks before a reset over the %s, saying what goes', async (view, body) => {
  const { onReset, onStart } = show(view);
  press('Reset the example');
  expect(screen.getByRole('dialog').textContent).toContain(body);
  press('Cancel');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(onReset).not.toHaveBeenCalled();
  press('Reset the example');
  await act(async () => press('Reset'));
  expect(onReset.mock.calls).toEqual([[view]]);
  expect(onStart).not.toHaveBeenCalled();
});

it('asks before the own plan is started', async () => {
  const { onStart, onReset } = show('example');
  press('Start with your own plan');
  await act(async () => press('Start my own plan'));
  expect(onStart.mock.calls).toEqual([['example']]);
  expect(onReset).not.toHaveBeenCalled();
});

it.each([
  ['hu', 'Demó', 'Saját adatok', 'A példa újrakezdése', 'iPhone-alkalmazás'],
  ['de', 'Demo', '„Deine Daten“', 'Beispiel zurücksetzen', 'iPhone-App'],
] as const)('is in the language of the app: %s', (language, label, data, reset, app) => {
  render(
    <TextContext.Provider value={textFor(language)}>
      <DemoGroup view="own" onStart={vi.fn()} onReset={vi.fn()} />
    </TextContext.Provider>,
  );
  const region = screen.getByRole('region', { name: label });
  expect(region.textContent).toContain(data);
  expect(region.textContent).toContain(app);
  expect(screen.getByRole('button', { name: reset })).not.toBeNull();
});
