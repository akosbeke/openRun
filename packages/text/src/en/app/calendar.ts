// The way iOS names it
const CALENDAR_ACCESS = 'iOS Settings › Apps › Plan Says Run › Calendars';

// The calendar on the iPhone
export const CALENDAR = {
  // Shown by iOS when it asks for the access. The InfoPlist.strings of the iOS app have a copy
  purpose:
    "Plan Says Run adds your sessions to a calendar of its own and keeps them up to date. It needs full access because, without it, iOS doesn't let an app change its own entries.",
  // The switch in Settings
  title: 'Calendar',
  off: 'Plan Says Run adds a calendar of its own for your sessions and leaves your other calendars alone.',
  on: 'Plan Says Run keeps your sessions up to date in a calendar of its own. Turning this off removes them, and the calendar too unless it has events of your own.',
  denied: `Plan Says Run can't update the calendar without full access. Allow it in ${CALENDAR_ACCESS}.`,
  noAccount:
    'No account on this iPhone accepts a new calendar. Check in iOS Settings that iCloud Calendar is turned on.',
  failed: "Couldn't update the calendar. Plan Says Run will try again the next time you open it.",
  unreadable:
    "Some of your saved training couldn't be read, so the calendar isn't being updated. Close Plan Says Run and open it again. If that doesn't help, restoring an exported file may.",
  // Off, as the calendar is no longer on the iPhone
  gone: 'The calendar was deleted, so this was turned off. Turn it on if you want the calendar back.',
  // Off, but the calendar may still be there
  removeFailed: `Couldn't remove the calendar. Plan Says Run will try again. Check that it has full access in ${CALENDAR_ACCESS}.`,
  // By the choice that couldn't be saved. The app tries to save off again on each return
  notKept: {
    on: "Couldn't save your choice, so this stays off. Try turning it on again later.",
    off: "Couldn't save your choice. The calendar may come back when you open Plan Says Run again. If it does, turn this off again.",
  },
};
