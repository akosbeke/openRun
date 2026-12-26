import type { ChangeNote, IsoDate, Problem, StandardDistance } from '@plansays/engine';

// What the app has words for and the engine has no type for

export type NearDay = 'yesterday' | 'today' | 'tomorrow';

export type NamedDistance = '1k' | 'mile' | StandardDistance;

// A screen the way back can lead to
export type Place =
  | 'today'
  | 'plan'
  | 'weeks'
  | 'yourPlans'
  | 'paces'
  | 'changes'
  | 'activity'
  | 'allActivities'
  | 'records'
  | 'fitness'
  | 'settings'
  | 'calendar'
  | 'garmin'
  | 'server'
  | 'data'
  | 'developer'
  | 'run'
  | 'workout'
  | 'pastPlan';

export type StepGroup = 'warmup' | 'main' | 'cooldown';

// A form for a race result: the runner's own, or one more over a longer distance
export type ResultForm = 'result' | 'longer';

// A page of setup
export type SetupStep =
  | 'kind'
  | 'race'
  | 'base'
  | 'recovery'
  | 'you'
  | 'week'
  | 'fitness'
  | 'runWalk'
  | 'start'
  | 'strength'
  | 'style'
  | 'preview';

// A day a new plan can start on; earliest: the first that fits a race far away
export type StartChoice = 'today' | 'tomorrow' | 'nextMonday' | 'earliest';

// How a session of the plan stands; past: over, and of a kind that is never logged
export type SessionState =
  'done' | 'skipped' | 'waiting' | 'missed' | 'past' | 'today' | 'upcoming';

// How much of a week or an activity there is
export type Amount = { readonly metres: number } | { readonly seconds: number };

type DatedRace = { readonly distanceM: number; readonly date: IsoDate };
// What today's fitness is based on. inPlan: the plan still has the tune-up race, so it has a name
export type FitnessSource =
  | { readonly from: 'level' }
  | { readonly from: 'timeTrial' | 'training'; readonly date: IsoDate }
  | {
      readonly from: 'tuneUp';
      readonly race: DatedRace & { readonly name?: string };
      readonly inPlan: boolean;
    }
  | { readonly from: 'entered'; readonly race: DatedRace };

// What the app runs on
export type Device = 'iPhone' | 'browser';

// What a delete of all data could not remove yet
export type LeftByDelete = 'watch' | 'calendar' | 'watchAndCalendar';

// Why the connect to intervals.icu failed. noCalendar: the runner did not allow the calendar
export type GarminConnectProblem = 'noCalendar' | 'noSignIn' | 'notSaved' | 'offline';

// Why the connect to the runner's own server failed; unknown: an error with no reason of its own
export type ConnectProblem =
  | 'badAddress'
  | 'noServer'
  | 'noSignIn'
  | 'keyNotSaved'
  | 'exportFailed'
  | 'notReplaced'
  | 'busy'
  | 'unreadableHere'
  | 'unknown'
  | 'offline'
  | 'unauthorized'
  | 'invalid'
  | 'updateApp'
  | 'updateServer'
  | 'tooLarge'
  | 'notEmpty';

// An operation sent to the server that has no change note
export type SyncedOperation =
  | 'undo'
  | 'dismissSuggestion'
  | 'logSession'
  | 'startPlan'
  | 'lineUp'
  | 'removeLined'
  | 'dismissGoal'
  | 'setRaceResult'
  | 'advance'
  | 'setUnit'
  | 'setHr'
  | 'setStartTime'
  | 'recordRuns'
  | 'deleteRuns'
  | 'linkRun'
  | 'unlinkRun'
  | 'recordActivities'
  | 'deleteActivities'
  | 'importRuns';

export type SyncedChange = { readonly note: ChangeNote } | { readonly op: SyncedOperation };

// notAllowed: the server refused it without a problem to name; noLongerFits: dropped while
// rebuilding on a newer plan, before it was sent
export type RefusalReason = Problem | 'notAllowed' | 'noLongerFits';

// gaps: some data is not in the file
export type ExportNote = 'gaps' | 'failed';

// older, newer: than the files this version reads
export type RestoreProblem =
  'notExport' | 'older' | 'newer' | 'unreadableHere' | 'failed' | 'tooBig';

// What a file to restore holds that can't be read. The plan is not among them: it has its own line
export type LostData =
  | 'run'
  | 'activity'
  | 'track'
  | 'pastPlan'
  | 'history'
  | 'log'
  | 'nextPlan'
  | 'linedUp'
  | 'raceResult'
  | 'racePlanId'
  | 'fitness'
  | 'startTimes'
  | 'unit'
  | 'theme'
  | 'language'
  | 'heartRate'
  | 'runs'
  | 'activities'
  | 'pastPlans';

// Why the workouts are not on the Watch
export type WatchErrorCode = 'unsupported' | 'notAuthorized' | 'invalidWorkout' | 'failed';

// How a run of the plan stands with the Watch. off: the runner turned the sync off; sent: the phone
// took it, but nothing tells whether it reached the Watch; weekBefore: it is sent later, as only the
// next days are; notSent: it should be there already
export type WatchRunStatus = 'off' | 'sent' | 'weekBefore' | 'notSent' | WatchErrorCode;

// Why there is no switch for the Watch; noWatch: none is paired
export type WatchRefusal = 'notAuthorized' | 'noWatch' | 'unsupported';

// What the sheet asks for: workouts on the Watch and finished runs, or only the runs, as the Watch
// is refused already or none is paired
export type WatchPermission = 'workoutsAndRuns' | 'watchDenied' | 'noWatch';

// Where the training lives after the welcome
export type TrainingPlace = 'phone' | 'server' | 'file';

// What an assistant can be given access to on the runner's own server, and how much of it
export type AccessCategory = 'plan' | 'runs' | 'fitness' | 'profile' | 'strength';
export type Access = 'none' | 'see' | 'change';

// What is wrong with a username or a password on the pages of the server
export type AccountProblem =
  | {
      readonly code:
        'noName' | 'nameCharacters' | 'nameTaken' | 'wrongPassword' | 'wrongCurrentPassword';
    }
  | { readonly code: 'nameTooLong'; readonly most: number }
  | { readonly code: 'passwordTooShort'; readonly least: number };

export type ThemeChoice = 'system' | 'light' | 'dark';
