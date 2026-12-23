import { textFor } from '../../text.js';

const { shell } = textFor('en');

it('words the page shown in place of a broken one', () => {
  expect(shell.error).toEqual({
    title: 'Something went wrong',
    body: "Plan Says Run can't show this page. Close it and open it again. If that doesn't help, resetting deletes the saved plan on this device.",
    reset: 'Reset saved plan',
    notReset: "Couldn't reset. Nothing was changed. Close Plan Says Run and open it again.",
  });
});

it('words a slow start and a failed one', () => {
  expect(shell.start).toEqual({
    slow: 'This is taking longer than usual.',
    failed: "Plan Says Run couldn't start.",
    tryAgain: 'Try again',
  });
});

it('words a broken page of the web view, which has nothing to reset', () => {
  expect(shell.errorOnServer).toEqual({
    body: "Plan Says Run can't show this page. Reload it to try again.",
    reload: 'Reload',
  });
});
