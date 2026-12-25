import type { WatchErrorCode, WatchPermission, WatchRefusal, WatchRunStatus } from '../../codes.js';

const UNREACHABLE = "Couldn't reach an Apple Watch. Check that one is paired.";
const NOT_SENT =
  "Couldn't send to your Watch. Plan Says Run will try again the next time you open it.";

const ERRORS: Record<WatchErrorCode, string> = {
  notAuthorized: 'Allow Plan Says Run in the Watch app: Apps › Workout › Connected Apps.',
  unsupported: UNREACHABLE,
  invalidWorkout: NOT_SENT,
  failed: NOT_SENT,
};

const RUN_STATUSES: Record<WatchRunStatus, string> = {
  ...ERRORS,
  off: 'Apple Watch sync is off.',
  sent: 'Sent to your Apple Watch',
  weekBefore: 'Goes to your Watch in the week before',
  notSent: 'Open Plan Says Run to send it to your Watch.',
};

const REFUSALS: Record<WatchRefusal, string> = {
  notAuthorized:
    "Plan Says Run isn't allowed to add workouts to your Watch. Allow it in the Watch app: Apps › Workout › Connected Apps.",
  noWatch: 'No Apple Watch is paired with this iPhone.',
  unsupported: UNREACHABLE,
};

// body: one text per paragraph
const PERMISSIONS: Record<WatchPermission, { title: string; body: readonly string[] }> = {
  workoutsAndRuns: {
    title: 'Runs on your Apple Watch',
    body: [
      'Plan Says Run puts your next week of runs on your Apple Watch, with pace alerts on reps, and reads back the runs you finish to log them.',
    ],
  },
  watchDenied: {
    title: 'Runs on your Apple Watch',
    body: [
      'Plan Says Run reads back the runs you finish to log them in your plan.',
      'Workouts on your Watch stay off. Allow them in the Watch app: Apps › Workout › Connected Apps.',
    ],
  },
  noWatch: {
    title: 'Your finished runs',
    body: [
      'Plan Says Run reads the runs you finish from Apple Health, whichever app saved them there. You can then link each one to your plan.',
    ],
  },
};

// Workouts on the Apple Watch: iPhone only
export const WATCH = {
  // On the run's own row
  run: RUN_STATUSES,
  turnOn: 'Turn on',
  // In Settings
  title: 'Workouts on your Watch',
  refused: REFUSALS,
  clearFailed: "Couldn't remove workouts from your Watch. Plan Says Run will try again.",
  // The sheet before iOS asks
  permission: PERMISSIONS,
};
