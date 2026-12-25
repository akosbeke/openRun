import { textFor } from '../../text.js';

const { calendar } = textFor('en');

it('explains to iOS what the calendar access is for', () => {
  expect(calendar.purpose).toBe(
    "Plan Says Run adds your sessions to a calendar of its own and keeps them up to date. It needs full access because, without it, iOS doesn't let an app change its own entries.",
  );
});

it('names the switch and says what it does', () => {
  expect(calendar).toMatchObject({
    switch: 'Sessions in a calendar',
    off: 'Plan Says Run adds a calendar of its own for your sessions and leaves your other calendars alone. It goes to a calendar account, such as iCloud, and includes the time and distance of your finished runs.',
    on: 'Plan Says Run keeps your sessions up to date in a calendar of its own. Turning this off removes them, and the calendar too unless it has events of your own.',
  });
});

it('says why the calendar is not updated, is gone or is left, and what to do', () => {
  expect(calendar).toMatchObject({
    denied:
      "Plan Says Run can't update the calendar without full access. Allow it in iOS Settings › Apps › Plan Says Run › Calendars.",
    restricted:
      "Plan Says Run can't update the calendar because this iPhone blocks access to calendars. Screen Time or whoever manages the iPhone can do that.",
    noAccount:
      'No account on this iPhone accepts a new calendar. Check in iOS Settings that iCloud Calendar is turned on.',
    failed: "Couldn't update the calendar. Plan Says Run will try again the next time you open it.",
    unreadable: {
      plan: "Your saved plan couldn't be read, so the calendar isn't being updated. Start a new plan to update it again.",
      startTimes:
        "Your saved start times couldn't be read, so the calendar isn't being updated. Set them again in your plan to update it.",
      records:
        "Some of your saved training couldn't be read, so the calendar isn't being updated. Close Plan Says Run and open it again. If that doesn't help, restoring an exported file may.",
    },
    gone: "Plan Says Run can't find its calendar, so your sessions aren't being updated there. If you deleted it and want it back, turn this off and on again.",
    removeFailed: {
      denied:
        "Couldn't remove your sessions from the calendar. Plan Says Run will try again. Check that it has full access in iOS Settings › Apps › Plan Says Run › Calendars.",
      restricted:
        "Couldn't remove your sessions from the calendar because this iPhone blocks access to calendars. Screen Time or whoever manages the iPhone can do that. Plan Says Run will try again.",
      failed:
        "Couldn't remove your sessions from the calendar. Plan Says Run will try again the next time you open it.",
    },
    notKept: {
      on: "Couldn't save your choice, so this stays off. Try turning it on again later.",
      off: "Couldn't save your choice. The calendar may come back when you open Plan Says Run again. If it does, turn this off again.",
    },
  });
});

it('says on Today that the calendar is not updated and how to read why', () => {
  expect(calendar.notUpdated).toBe("The calendar isn't being updated. Tap to see why.");
});

it('says in short in Settings how it stands and what is wrong', () => {
  expect(calendar.row).toEqual({
    on: 'On',
    off: 'Off',
    notUpdated: "Isn't being updated",
    notRemoved: "Sessions couldn't be removed",
    notSaved: "Your choice couldn't be saved",
  });
});

it('says not to use it beside the server’s calendar link', () => {
  expect(calendar.orServerLink).toBe(
    "Use this or your server's calendar link, not both, or you see each session twice.",
  );
});
