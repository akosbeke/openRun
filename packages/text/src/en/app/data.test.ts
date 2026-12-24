import type { Problem } from '@plansays/engine';
import { textFor } from '../../text.js';

const { data } = textFor('en');
const context = { unit: 'km', today: '2026-12-16' } as const;

it('names a change by its note, or by what was done', () => {
  expect(data.changeName({ note: { kind: 'goalTime', timeS: 3000 } }, context)).toBe(
    'Goal time: 50:00',
  );
  const said = (
    [
      'undo',
      'dismissSuggestion',
      'logSession',
      'startPlan',
      'lineUp',
      'removeLined',
      'dismissGoal',
      'setRaceResult',
      'advance',
      'setUnit',
      'setHr',
      'setStartTime',
      'recordRuns',
      'deleteRuns',
      'linkRun',
      'unlinkRun',
      'recordActivities',
      'deleteActivities',
      'importRuns',
    ] as const
  ).map((op) => data.changeName({ op }, context));
  expect(said).toEqual([
    'Undo',
    'Dismissed suggestion',
    'Logged session',
    'New plan',
    'Next plan',
    'Removed next plan',
    'Dismissed goal',
    'Race result',
    'Next plan started',
    'Distance unit',
    'Heart rate setting',
    'Start time',
    'Logged run',
    'Deleted runs',
    'Linked run',
    'Unlinked run',
    'Logged activity',
    'Deleted activities',
    'Imported runs',
  ]);
});

const moveRace: Problem = { code: 'move-race' };
const general: Problem = { code: 'general' };
it.each([
  ['notAllowed', "Your server's plan doesn't allow it."],
  ['noLongerFits', 'It no longer fits your plan as it is now.'],
  [general, 'Something went wrong, so it was undone on this phone.'],
  [moveRace, "A race can't be moved."],
] as const)('says why the server refused a change: %j', (reason, why) => {
  expect(data.notice.refused({ op: 'logSession' }, reason, context, 'iPhone')).toBe(
    `“Logged session” couldn't be made on your server's plan. ${why}`,
  );
  expect(data.notice.refused({ note: { kind: 'goalTime' } }, reason, context, 'iPhone')).toBe(
    `“Goal time cleared” couldn't be made on your server's plan. ${why}`,
  );
});

it('speaks of no phone when a change made in a browser is undone', () => {
  const said = data.notice.refused({ op: 'logSession' }, general, context, 'browser');
  expect(said).toContain('Something went wrong, so it was undone.');
});

it.each([
  ['iPhone', undefined, 'Your data is deleted from this iPhone.'],
  ['browser', undefined, 'Your data is deleted from this browser.'],
  [
    'iPhone',
    'watch',
    'Your data is deleted from this iPhone. Workouts may still be on your Watch. Plan Says Run will keep trying to remove them.',
  ],
  [
    'iPhone',
    'calendar',
    "Your data is deleted from this iPhone. The calendar with your sessions may still be there, and so may the app's list of its entries. Plan Says Run will keep trying to remove both.",
  ],
  [
    'iPhone',
    'watchAndCalendar',
    "Your data is deleted from this iPhone. Workouts may still be on your Watch. The calendar with your sessions may still be on this iPhone, and so may the app's list of its entries. Plan Says Run will keep trying to remove them.",
  ],
] as const)('says the data is deleted from the %s (left: %s)', (device, left, said) => {
  expect(data.notice.deleted(device, left)).toBe(said);
});

it('says what could not be read, saved or deleted', () => {
  const { planUnreadable, unreadable, notSaving, unsaved, logUnsaved, ...rest } = data.notice;
  const { startTimesUnreadable, archiveFailed, resultUnarchived, deleteFailed } = rest;
  expect({
    planUnreadable,
    unreadable,
    notSaving,
    unsaved,
    logUnsaved,
    startTimesUnreadable,
    archiveFailed,
    resultUnarchived,
    deleteFailed,
  }).toEqual({
    planUnreadable: "Your saved plan couldn't be read. Start a new plan when you're ready.",
    unreadable:
      "Some of your saved data couldn't be read. Nothing is deleted, and changes won't be saved. Close Plan Says Run and open it again.",
    notSaving: {
      blocked:
        "Plan Says Run can't save on this device right now. Changes will be lost when you close it. Free up some space, then come back.",
      changed:
        "Plan Says Run was changed in another tab. Reload to see it. Changes made here can't be saved.",
    },
    unsaved: "Couldn't save on this device. This change will be lost when you close the app.",
    logUnsaved: "Your fitness history couldn't be saved. It will be rebuilt from your plan.",
    startTimesUnreadable: "Your saved start times couldn't be read. Set them again.",
    archiveFailed:
      "Your finished plan couldn't be saved under Past plans. Free up space on this device or reopen the app to try again.",
    resultUnarchived: "Your result is saved on your plan but couldn't be added to Past plans.",
    deleteFailed: "Couldn't finish deleting your data. Reopen Plan Says Run to try again.",
  });
});

it('says that the stored data is of another version', () => {
  const { older, newer } = data.otherVersion;
  expect(older.title).toBe('This data is from an earlier Plan Says Run');
  expect(older.body('browser')).toBe(
    "Earlier test versions saved plans in a way this version can't read. Delete the data on this device and set up again.",
  );
  expect(older.body('iPhone')).toBe(
    "Earlier test versions saved plans in a way this version can't read. Delete the data on this device and set up again. Your runs can be read from Health again.",
  );
  expect(older.action).toBe('Delete and set up again');
  expect(newer).toEqual({
    title: 'This data is from a newer Plan Says Run',
    body: 'Update Plan Says Run to open it.',
  });
});
