import { textFor } from '../../text.js';

const { calendar } = textFor('en');

it('explains to iOS what the calendar access is for', () => {
  expect(calendar.purpose).toBe(
    "Plan Says Run adds your sessions to a calendar of its own and keeps them up to date. It needs full access because, without it, iOS doesn't let an app change its own entries.",
  );
});
