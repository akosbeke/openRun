import { textFor } from '../../text.js';

it('words the demo note, its group in Settings and their sheets', () => {
  expect(textFor('en').demo).toEqual({
    note: {
      title: 'This is a demo',
      text: "You're looking at an example runner. What you change stays in this browser, and is gone if you clear its data.",
      hide: 'Hide',
    },
    group: {
      label: 'Demo',
      own: 'Your plan is only in this browser. To keep a copy, export it under Your data.',
      noPlan: 'What you enter stays in this browser, and is gone if you clear its data.',
      needsPhone: 'Runs from the Watch and from Health need the iPhone app.',
    },
    start: {
      action: 'Start with your own plan',
      title: 'Start with your own plan?',
      body: 'This removes the example runner and everything you changed in it.',
      confirm: 'Start my own plan',
    },
    reset: {
      action: 'Reset the example',
      title: 'Reset the example?',
      body: {
        example: 'The example runner starts fresh. Your changes to it are removed.',
        own: "Your plan and everything you entered are deleted, and the example runner comes back. This can't be undone.",
        noPlan: 'Anything you entered is deleted, and the example runner comes back.',
      },
      confirm: 'Reset',
    },
    failed: "This browser's data couldn't be cleared. Nothing was deleted. Try again.",
  });
});
