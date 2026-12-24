import type {
  Device,
  LeftByDelete,
  RefusalReason,
  SyncedChange,
  SyncedOperation,
} from '../../codes.js';
import type { Format } from '../../format.js';
import type { Plural } from '../../plural.js';
import type { ChangeContext, ChangeText } from '../changes.js';
import type { ProblemText } from '../problems.js';
import { serverText } from './dataServer.js';
import { exportText, removeText, restoreText } from './dataTransfer.js';
import type { Shared } from './shared.js';

const OPERATIONS: Record<SyncedOperation, string> = {
  undo: 'Undo',
  dismissSuggestion: 'Dismissed suggestion',
  logSession: 'Logged session',
  startPlan: 'New plan',
  lineUp: 'Next plan',
  removeLined: 'Removed next plan',
  dismissGoal: 'Dismissed goal',
  setRaceResult: 'Race result',
  advance: 'Next plan started',
  setUnit: 'Distance unit',
  setHr: 'Heart rate setting',
  setStartTime: 'Start time',
  recordRuns: 'Logged run',
  deleteRuns: 'Deleted runs',
  linkRun: 'Linked run',
  unlinkRun: 'Unlinked run',
  recordActivities: 'Logged activity',
  deleteActivities: 'Deleted activities',
  importRuns: 'Imported runs',
};

const DELETED: Record<Device, string> = {
  iPhone: 'Your data is deleted from this iPhone.',
  browser: 'Your data is deleted from this browser.',
};

// After DELETED
const LEFT: Record<LeftByDelete, string> = {
  watch: 'Workouts may still be on your Watch. Plan Says Run will keep trying to remove them.',
  calendar:
    "The calendar with your sessions may still be there, and so may the app's list of its entries. Plan Says Run will keep trying to remove both.",
  watchAndCalendar:
    "Workouts may still be on your Watch. The calendar with your sessions may still be on this iPhone, and so may the app's list of its entries. Plan Says Run will keep trying to remove them.",
};

// A change that was made here first
const UNDONE: Record<Device, string> = {
  iPhone: 'Something went wrong, so it was undone on this phone.',
  browser: 'Something went wrong, so it was undone.',
};

// A connect and a restore need everything stored here
const UNREADABLE_HERE =
  "Some stored files can't be read right now. Reopen Plan Says Run and try again.";

const OLD_DATA =
  "Earlier test versions saved plans in a way this version can't read. Delete the data on this device and set up again.";

// The runner's data: their server, export, restore and delete, and what could not be read or saved
export function dataText(
  f: Format,
  plural: Plural,
  shared: Shared,
  change: ChangeText,
  problem: ProblemText,
) {
  // The title of a change that is sent to the server
  const changeName = (made: SyncedChange, context: ChangeContext): string =>
    'note' in made ? change(made.note, context) : OPERATIONS[made.op];

  const refusal = (reason: RefusalReason, context: ChangeContext, device: Device): string => {
    if (reason === 'notAllowed') return "Your server's plan doesn't allow it.";
    if (reason === 'noLongerFits') return 'It no longer fits your plan as it is now.';
    // The sentence of problem says that the plan is unchanged, but this change was made here
    if (reason.code === 'general') return UNDONE[device];
    return problem(reason, context.unit);
  };

  return {
    changeName,
    server: serverText(f, plural, shared, changeName, UNREADABLE_HERE),
    exports: exportText,
    restore: restoreText(f, plural, shared, UNREADABLE_HERE),
    remove: removeText,

    // The app-wide warnings
    notice: {
      planUnreadable: "Your saved plan couldn't be read. Start a new plan when you're ready.",
      unreadable:
        "Some of your saved data couldn't be read. Nothing is deleted, and changes won't be saved. Close Plan Says Run and open it again.",
      // Nothing is saved: there is no room, or another tab saved meanwhile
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
      // left: what may still be there, which the app tries to remove later
      deleted: (device: Device, left?: LeftByDelete): string =>
        left === undefined ? DELETED[device] : `${DELETED[device]} ${LEFT[left]}`,
      // A change made here that is not on the server's plan
      // device: where the change was made
      refused: (
        made: SyncedChange,
        reason: RefusalReason,
        context: ChangeContext,
        device: Device,
      ) =>
        `“${changeName(made, context)}” couldn't be made on your server's plan. ${refusal(reason, context, device)}`,
    },

    // The page in place of the app when another version stored the data
    otherVersion: {
      older: {
        title: 'This data is from an earlier Plan Says Run',
        body: (device: Device): string =>
          device === 'iPhone' ? `${OLD_DATA} Your runs can be read from Health again.` : OLD_DATA,
        action: 'Delete and set up again',
      },
      newer: {
        title: 'This data is from a newer Plan Says Run',
        body: 'Update Plan Says Run to open it.',
      },
    },
  };
}
