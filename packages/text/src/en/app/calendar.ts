// The way iOS names it
const CALENDAR_ACCESS = 'iOS Settings › Apps › Plan Says Run › Calendars';

// The calendar on the iPhone
export const CALENDAR = {
  // Shown by iOS when it asks for the access. The InfoPlist.strings of the iOS app have a copy
  purpose:
    "Plan Says Run adds your sessions to a calendar of its own and keeps them up to date. It needs full access because, without it, iOS doesn't let an app change its own entries.",
  // The row in Settings: how it stands, and in short what is wrong. The page behind it says the rest
  row: {
    on: 'On',
    off: 'Off',
    notUpdated: "Isn't being updated",
    notRemoved: "Sessions couldn't be removed",
    notSaved: "Your choice couldn't be saved",
  },
  // The switch on that page
  switch: 'Sessions in a calendar',
  off: 'Plan Says Run adds a calendar of its own for your sessions and leaves your other calendars alone. It goes to a calendar account, such as iCloud, and includes the time and distance of your finished runs.',
  // After off, while connected to a server
  orServerLink: "Use this or your server's calendar link, not both, or you see each session twice.",
  on: 'Plan Says Run keeps your sessions up to date in a calendar of its own. Turning this off removes them, and the calendar too unless it has events of your own.',
  denied: `Plan Says Run can't update the calendar without full access. Allow it in ${CALENDAR_ACCESS}.`,
  // Screen Time or a managed iPhone blocks it, which the runner may not be able to change
  restricted:
    "Plan Says Run can't update the calendar because this iPhone blocks access to calendars. Screen Time or whoever manages the iPhone can do that.",
  noAccount:
    'No account on this iPhone accepts a new calendar. Check in iOS Settings that iCloud Calendar is turned on.',
  failed: "Couldn't update the calendar. Plan Says Run will try again the next time you open it.",
  // By what can't be read. records: past plans, runs or activities, or a file
  unreadable: {
    plan: "Your saved plan couldn't be read, so the calendar isn't being updated. Start a new plan to update it again.",
    startTimes:
      "Your saved start times couldn't be read, so the calendar isn't being updated. Set them again in your plan to update it.",
    records:
      "Some of your saved training couldn't be read, so the calendar isn't being updated. Close Plan Says Run and open it again. If that doesn't help, restoring an exported file may.",
  },
  // On, but the calendar can't be found: deleted, or its account is signed out
  gone: "Plan Says Run can't find its calendar, so your sessions aren't being updated there. If you deleted it and want it back, turn this off and on again.",
  // On Today, while the switch is on and the calendar isn't updated
  notUpdated: "The calendar isn't being updated. Tap to see why.",
  // Off, but the calendar may still be there
  removeFailed: {
    denied: `Couldn't remove your sessions from the calendar. Plan Says Run will try again. Check that it has full access in ${CALENDAR_ACCESS}.`,
    restricted:
      "Couldn't remove your sessions from the calendar because this iPhone blocks access to calendars. Screen Time or whoever manages the iPhone can do that. Plan Says Run will try again.",
    failed:
      "Couldn't remove your sessions from the calendar. Plan Says Run will try again the next time you open it.",
  },
  // By the choice that couldn't be saved. The app tries to save off again on each return
  notKept: {
    on: "Couldn't save your choice, so this stays off. Try turning it on again later.",
    off: "Couldn't save your choice. The calendar may come back when you open Plan Says Run again. If it does, turn this off again.",
  },
};
