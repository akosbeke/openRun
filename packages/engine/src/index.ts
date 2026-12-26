export { ENGINE_VERSION, generatePlan } from './generate.js';
export { renamedSessions, sessionsLeftOut } from './acrossweeks.js';
export { checkPlan, planWarnings } from './checks.js';
export {
  chainEnd,
  chainPart,
  checkChain,
  cutPlanAt,
  extendIfDue,
  followOn,
  followerStartDate,
  isOpenEndedBase,
  withFreeIds,
} from './chain.js';
export { CHANGE_NOTE_KINDS, checkChangeNote } from './changenote.js';
export type { ChangeNote } from './changenote.js';
export { WEEKDAYS, daysBetween, isInstant, sameWeek, weekdayOf, windowEnd } from './dates.js';
export { RUN_NAME_IDS, runNameId } from './library.js';
export { STANDARD_DISTANCES } from './phases.js';
export { recommendStyle } from './style.js';
export type { StyleInput } from './style.js';
export { fitnessBasis } from './profile.js';
export {
  ESTIMATE_DISTANCES_M,
  checkFitnessLog,
  fitnessEntry,
  raceEstimates,
} from './fitnesslog.js';
export type { FitnessCause, FitnessEntry, RaceEstimate } from './fitnesslog.js';
export {
  checkHrSetting,
  checkHrShape,
  hrZones,
  resolveZones,
  setBirthDate,
  setMaxHr,
  setRestHr,
  setZoneLimits,
} from './hr.js';
export { easeOff, goAway } from './adjust.js';
export { easeSession, shortenLimits, shortenSession } from './shorten.js';
export {
  activitySuggestion,
  dismissActivitySuggestion,
  easeForActivity,
  shortenForActivity,
} from './activitycard.js';
export {
  altitudeSlowdown,
  atAltitude,
  clearHotDay,
  conditionsOn,
  heatSlowdown,
  hotDay,
  paceTargetsAtSeaLevel,
  withConditions,
} from './conditions.js';
export type { Slowdown } from './conditions.js';
export { dismissMissedSuggestion, easeBackIn, missedSuggestion } from './missed.js';
export { runDaysOn, sameRunDays, styleOn, unitOn } from './records.js';
export {
  FEET_PER_METRE,
  MILE_M,
  ceilingF,
  ceilingFt,
  floorF,
  floorFt,
  kphPer,
  metresPer,
  stepSpeed,
} from './units.js';
export { changeDays } from './days.js';
export type { DaysChange } from './days.js';
export { changeStyle } from './restyle.js';
export type { StyleChange } from './restyle.js';
export { adoptUnit, changeUnit, withUnit } from './reunit.js';
export type { UnitChange } from './reunit.js';
export { setGoalTime } from './goal.js';
export { addTuneUp } from './tuneup.js';
export type { TuneUp } from './tuneup.js';
export {
  deepEqual,
  diffPlans,
  extendPlan,
  inMoveRange,
  isoDate,
  moveDays,
  moveSession,
  plannedId,
  recalibrate,
  regenerateFrom,
  repeatWeek,
} from './operations.js';
export {
  carryLog,
  carryLogByPlan,
  countsForPaceCheck,
  doneDays,
  logFor,
  logSession,
  pacedReps,
  plannedKph,
  plannedSteps,
  pruneLog,
  readableLog,
  runById,
  runByPlannedId,
  unlinkRun,
} from './log.js';
export { undoPlan } from './undo.js';
export { isStepLabel, runsAhead, watchSchedule, watchWorkout } from './watch.js';
export { importRun, logDay } from './runimport.js';
export { linkableRuns, linkableSessions, linkRun, needsSpeeds, unlinkLog } from './linkrun.js';
export {
  averagePaceS,
  checkRunRecord,
  checkRunSummary,
  checkTrack,
  hrSummary,
  isAppleSource,
  plannedSnapshot,
  repResults,
  sourceOf,
  summarize,
  timeInZones,
  unitSplits,
  withRepKph,
} from './activity.js';
export { ACTIVITY_TYPES, checkActivityRecord } from './activityrecord.js';
export { activityLoad, effortLoad, runLoad, trimp } from './load.js';
export type { LoadHr } from './load.js';
export { bestEfforts } from './bests.js';
export { matchRecording } from './recording.js';
export { dismissPaceSuggestion, judgeSession, paceCheck } from './pacecheck.js';
export { dismissSkipSuggestion, skipSuggestion } from './skip.js';
export type { ExerciseId } from './strengthLibrary.js';
export { strengthBlocks, strengthChecklist } from './checklist.js';
export { stepDurationS } from './steps.js';
export { validateRequest } from './validate.js';
export {
  ACTIVITY_METS,
  ALTITUDE_MAX_DAYS,
  ALTITUDE_MAX_M,
  ALTITUDE_MIN_M,
  ALTITUDE_PACE_CUTOFF_M,
  DEFAULT_REST_HR,
  EFFORT_RANGE,
  HEAT_MAX_C,
  HEAT_MIN_C,
  HEAT_PACE_CUTOFF_C,
  HR_SAMPLE_RANGE,
  INTERVALS_DAYS,
  LOADED_WEEKS_BEFORE_CUTBACK,
  MAX_CLIMB_M,
  MAX_FITNESS_ENTRIES,
  MAX_HR_AGE_BASE,
  MAX_HR_RANGE,
  MAX_REPEAT,
  MAX_SOURCE_LENGTH,
  MAX_ACTIVITIES_PER_DAY,
  MAX_ACTIVITY_M,
  MAX_ACTIVITY_S,
  MIN_PLANNED_ACTIVITY_MIN,
  REALIGN_MAX_DAYS_OFF,
  RECORD_DISTANCES_M,
  REST_HR_RANGE,
  STRENGTH_MINUTES,
  TRIP_MAX_DAYS,
  WATCH_DAYS,
  ZONE_LIMIT_RANGE,
} from './tables.js';
export { distanceMetres, paceZones, predictRaceTimeS, vdotFromResult } from './vdot.js';
export {
  EngineError,
  EngineFaultError,
  InvalidRequestError,
  PlanInvariantError,
  PlanTooLongError,
  PlanTooShortError,
  UnknownFieldError,
} from './errors.js';
export { PROBLEM_CODES, problemOf, readProblem } from './problem.js';
export type { Problem, ProblemCode, ProblemDate } from './problem.js';
export type * from './types.js';
export { countedRuns, withCopies } from './overlap.js';
export { personalRecords, runBestEfforts } from './runrecords.js';
export type { DistanceRecord, PersonalRecords, RecordRun, RunBestEffort } from './runrecords.js';
export { periodVolume, shiftPeriod } from './runvolume.js';
export type { PeriodVolume, VolumeBucket, VolumePeriod, VolumeRun } from './runvolume.js';
export { activityDone, addActivity, placeActivity, removeActivity } from './plannedactivity.js';
export type { PlannedActivity } from './plannedactivity.js';
