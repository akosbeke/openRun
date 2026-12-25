import type { ExerciseId } from './strengthLibrary.js';

export type IsoDate = string; // YYYY-MM-DD
export type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
export type Level = 1 | 2 | 3 | 4 | 5;
export type Effort = 1 | 2 | 3 | 4 | 5; // DESIGN.md: Recovery, Easy, Steady, Threshold, Hard
export type HrZone = 1 | 2 | 3 | 4 | 5;
export type StandardDistance = '5k' | '10k' | 'half' | 'marathon';
export type Distance = StandardDistance | { readonly customM: number };
export type PlanKind = 'race' | 'runWalk' | 'base' | 'recovery';
export type PhaseName = 'leadIn' | 'runWalk' | 'base' | 'build' | 'peak' | 'taper' | 'recovery';
export type Purpose =
  'vo2max' | 'threshold' | 'speed' | 'endurance' | 'raceSpecific' | 'recovery' | 'aerobic' | 'test';

export interface RaceResult {
  readonly distanceM: number;
  readonly timeS: number;
  readonly date: IsoDate;
  // absent: typed in by the runner
  readonly source?: 'timeTrial' | 'tuneUp' | 'training';
}
export interface Runner {
  readonly level: Level;
  readonly runsPerWeek: number;
  readonly availableDays: readonly Weekday[];
  readonly longRunDay: Weekday;
  readonly injuryHistory: boolean;
  readonly injuryNotes?: string;
  readonly age?: number;
  readonly maxHr?: number;
  readonly lthr?: number;
  readonly hrZones?: HrZones;
  readonly canRunContinuouslyMinutes?: number;
}
export interface Fitness {
  readonly results: readonly RaceResult[];
  readonly weeklyVolumeKm?: number;
  readonly longestRunKm?: number;
  // s/km that turns stated km into planned time; recalibration pins it so volume stays put
  readonly conversionPace?: number;
}
export interface Style {
  readonly volume: 'steady' | 'progressive';
  readonly difficulty: 'comfortable' | 'balanced' | 'challenging';
}
export type StrengthFocus = 'overall' | 'running';
export type StrengthMinutes = 20 | 30 | 45 | 60 | 75;
export type StrengthEquipment = 'gym' | 'dumbbells' | 'none';
export interface StrengthPrefs {
  readonly enabled: boolean;
  readonly sessionsPerWeek: 0 | 1 | 2 | 3 | 4;
  readonly availableDays: readonly Weekday[];
  readonly legDay: 'withHardRuns' | 'separate';
  readonly focus: StrengthFocus;
  readonly minutes: StrengthMinutes;
  readonly equipment: StrengthEquipment;
}
export type DistanceUnit = 'km' | 'mi';
interface RequestBase {
  readonly startDate: IsoDate;
  readonly runner: Runner;
  readonly fitness: Fitness;
  readonly style: Style;
  readonly strength: StrengthPrefs;
  // Absent means km, the same as 'km'; stored values stay metric
  readonly unit?: DistanceUnit;
}
export type PlanRequest =
  | (RequestBase & {
      readonly kind: 'race';
      readonly race: {
        readonly date: IsoDate;
        readonly distance: Distance;
        readonly elevation: 'flat' | 'rolling' | 'hilly';
        readonly name?: string;
        readonly goalTimeS?: number;
      };
    })
  | (RequestBase & { readonly kind: 'runWalk' })
  | (RequestBase & {
      readonly kind: 'base';
      readonly base: { readonly ceilingKm: number; readonly weeks?: number }; // weeks absent = open-ended
    })
  | (RequestBase & {
      readonly kind: 'recovery';
      readonly recoveringFrom: { readonly distance: Distance; readonly date: IsoDate };
    });

// All paces in s/km
export interface PaceZones {
  readonly easyCeiling: number;
  readonly marathon: number;
  readonly threshold: number;
  readonly interval: number;
  readonly repetition: number;
}
export type HrZones = readonly [ZoneRange, ZoneRange, ZoneRange, ZoneRange, ZoneRange];
export interface ZoneRange {
  readonly min: number; // bpm
  readonly max: number; // bpm
}
export interface Profile {
  readonly vdot?: number;
  readonly vdotEstimated: boolean;
  readonly paces?: PaceZones; // present exactly when vdot is
  readonly hrZones?: HrZones;
  readonly planBy: 'time' | 'distance';
  readonly conversionPace?: number;
}

export type StepGoal =
  | { readonly type: 'distance'; readonly metres: number }
  | { readonly type: 'time'; readonly seconds: number }
  | { readonly type: 'open' };
export interface StepTarget {
  readonly pace?: { readonly fast: number; readonly slow: number };
  readonly paceCeiling?: number;
  readonly hrZone?: HrZone;
  readonly effort: Effort;
}
export interface Step {
  readonly kind: 'run' | 'walk' | 'recover';
  readonly goal: StepGoal;
  readonly target: StepTarget;
}
export interface Block {
  readonly repeat: number;
  readonly steps: readonly Step[];
}

export type StrengthPlacement = 'withHardRun' | 'qualityDay' | 'restDay' | 'easyDay';
export interface StrengthKind {
  readonly type: StrengthSession['type'];
  readonly intensity: StrengthSession['intensity'];
}
// Parameters per reason code; `undefined` marks a code without parameters
export interface ReasonParams {
  readonly PHASE_PURPOSE: { readonly phase: PhaseName };
  readonly SESSION_PURPOSE: {
    readonly nameId: RunNameId;
    readonly purpose: Purpose;
  };
  readonly CUTBACK_WEEK: undefined;
  readonly TIME_TRIAL_RECALIBRATE: undefined;
  readonly TIME_TRIAL_ESTIMATED_FITNESS: undefined;
  readonly TAPER_WEEK: undefined;
  readonly RACE_DAY: undefined;
  readonly RACE_FORECAST: { readonly weeks: number };
  readonly LEAD_IN_WEEK: undefined;
  readonly PLAN_SHORT: { readonly weeks: number; readonly recommended: number };
  readonly RESULT_OLD: { readonly days: number };
  readonly RUN_WALK_PLAN_SUGGESTED: {
    readonly weeksNeeded: number;
    readonly weeksAvailable: number;
  };
  readonly QUALITY_REDUCED: { readonly from: number; readonly to: number; readonly week: number };
  readonly STRENGTH_DOWNGRADED: {
    readonly from: StrengthKind;
    readonly to: StrengthKind;
    readonly week: number;
  };
  readonly STRENGTH_DROPPED: { readonly type: StrengthSession['type']; readonly week: number };
  readonly STRENGTH_PLACEMENT: {
    readonly type: StrengthSession['type'];
    readonly reason: StrengthPlacement;
  };
  readonly INJURY_GROWTH_REDUCED: undefined;
  readonly RUN_WALK_WEEK: { readonly row: number }; // 1-based row of the run/walk table
  readonly VOLUME_LIMITED_BY_RUNS: { readonly runsPerWeek: number };
  readonly RUNS_REDUCED: { readonly from: number; readonly to: number; readonly week: number };
  readonly TIME_TRIAL_SKIPPED: { readonly week: number };
  readonly AWAY_EASY: { readonly week: number };
  readonly EASING: { readonly week: number };
  readonly RETURN: { readonly week: number };
  readonly TUNE_UP: { readonly week: number };
  readonly TUNE_UP_BEFORE: { readonly week: number };
  readonly TUNE_UP_AFTER: { readonly week: number };
  readonly SHORTENED: { readonly week: number; readonly easy: boolean }; // easy: too short for its main set
  readonly EASED_FOR_ACTIVITY: { readonly week: number };
  // type and date name the planned activity the run made way for
  readonly MOVED_FOR_ACTIVITY: { readonly type: ActivityType; readonly date: IsoDate };
  readonly SHORTENED_FOR_ACTIVITY: { readonly type: ActivityType; readonly date: IsoDate };
  readonly ACTIVITY_CLASH_KEPT: { readonly type: ActivityType; readonly date: IsoDate };
  readonly ACTIVITY_NEAR_RACE: { readonly type: ActivityType; readonly date: IsoDate };
  readonly PLANNED_ACTIVITY: { readonly type: ActivityType };
  readonly MOVED_HARD_ADJACENT: {
    readonly week: number;
    readonly first: IsoDate;
    readonly second: IsoDate;
  };
  readonly MOVED_STRENGTH_AFTER_LONG: { readonly week: number; readonly date: IsoDate };
  readonly MOVED_STRENGTH_BEFORE_HARD: { readonly week: number; readonly date: IsoDate };
  readonly MOVED_RUN_UNAVAILABLE: { readonly week: number; readonly date: IsoDate };
  // fromKm is the volume or ceiling the runner gave (stated), or the level default
  readonly START_VOLUME_RAISED: {
    readonly fromKm: number;
    readonly toKm: number;
    readonly stated: boolean;
  };
  readonly QUALITY_FIT_TO_WEEK: {
    readonly from: number;
    readonly to: number;
    readonly week: number;
  };
  readonly STYLE_RECOMMENDED: { readonly basis: StyleBasis };
  readonly REALIGN_LATE: { readonly daysOff: number; readonly goal: boolean };
  // pct rounded to 0.1; paces false past the cut-off, where the run keeps only effort and HR
  readonly HOT_DAY: { readonly celsius: number; readonly pct: number; readonly paces: boolean };
  readonly ALTITUDE: {
    readonly metres: number;
    readonly pct: number;
    readonly paces: boolean;
    readonly reps: boolean; // a repetition step kept its speed
  };
}
export type StyleBasis = 'runWalk' | 'recovery' | 'newer' | 'injury' | 'regular' | 'experienced';
export type ReasonCode = keyof ReasonParams;
// Codes whose params name the week they describe
export type WeekScopedCode = {
  [C in ReasonCode]: ReasonParams[C] extends { readonly week: number } ? C : never;
}[ReasonCode];
export type Reason = {
  [C in ReasonCode]: ReasonParams[C] extends undefined
    ? { readonly code: C }
    : { readonly code: C; readonly params: ReasonParams[C] };
}[ReasonCode];
// A session's name; a few templates are named differently in miles or for one of their sessions
export type RunNameId =
  TemplateId | 'cruise-1mi' | 'cruise-1.5mi' | 'intervals-1000m' | 'easy-walk';
export type TemplateId =
  | 'easy'
  | 'recovery-run'
  | 'easy-strides'
  | 'fartlek-light'
  | 'hill-sprints'
  | 'fartlek-structured'
  | 'hill-repeats'
  | 'reps-200'
  | 'reps-400'
  | 'intervals-800'
  | 'intervals-1000'
  | 'intervals-1200'
  | 'intervals-3min'
  | 'pyramid'
  | 'cruise-1k'
  | 'cruise-2k'
  | 'tempo-continuous'
  | 'tempo-split'
  | 'threshold-speed'
  | 'progression'
  | 'marathon-pace'
  | 'long-easy'
  | 'long-progressive'
  | 'long-fast-finish'
  | 'long-mp-blocks'
  | 'time-trial-5k'
  | 'sharpener'
  | 'run-walk';

export interface RunSession {
  readonly kind: 'run';
  readonly id: string;
  readonly date: IsoDate;
  readonly templateId: TemplateId;
  readonly nameId: RunNameId;
  readonly purpose: Purpose;
  readonly quality: boolean;
  readonly effort: Effort;
  readonly why: readonly Reason[];
  readonly estimatedDurationS: number;
  readonly estimatedDistanceM?: number;
  readonly warmup?: Step;
  readonly blocks: readonly Block[];
  readonly cooldown?: Step;
  readonly movedFrom?: IsoDate; // set when the runner moved the session off its planned date
  readonly baseSteps?: RunSteps; // the sea-level steps; present exactly on a run eased for heat or altitude
}
export interface RunSteps {
  readonly warmup?: Step;
  readonly blocks: readonly Block[];
  readonly cooldown?: Step;
}
export interface RaceSession {
  readonly kind: 'race';
  readonly id: string;
  readonly date: IsoDate;
  readonly name?: string; // only what the runner typed
  readonly distanceM: number;
  readonly targetTimeS: number;
  readonly goalTimeS?: number;
  readonly forecast?: { readonly fastS: number; readonly slowS: number }; // set on every generated race
  readonly effort: 5;
  readonly why: readonly Reason[];
}
export interface TuneUpSession {
  readonly kind: 'tuneUp';
  readonly id: string;
  readonly date: IsoDate;
  readonly name?: string; // only what the runner typed
  readonly distanceM: number;
  readonly targetTimeS: number; // the runner's goal time if given, else predicted from the plan's VDOT
  readonly goal: boolean; // true when targetTimeS is the runner's goal
  readonly effort: 5;
  readonly why: readonly Reason[];
}
export interface StrengthSession {
  readonly kind: 'strength';
  readonly id: string;
  readonly date: IsoDate;
  readonly type: 'lower' | 'upper' | 'full' | 'core';
  readonly intensity: 'light' | 'moderate' | 'heavy';
  readonly minutes: StrengthMinutes;
  readonly slot: 'A' | 'B';
  readonly why: readonly Reason[];
  readonly movedFrom?: IsoDate;
}
export type StrengthItem = {
  readonly exerciseId: ExerciseId;
  readonly sets: number;
  readonly perSide?: true;
} & ({ readonly reps: number } | { readonly seconds: number });
export interface ActivitySession {
  readonly kind: 'activity';
  readonly id: string;
  readonly date: IsoDate;
  readonly type: ActivityType;
  readonly minutes: number;
  readonly effort?: Effort;
  readonly why: readonly Reason[];
}
export type Session = RunSession | RaceSession | TuneUpSession | StrengthSession | ActivitySession;
export interface Week {
  readonly index: number;
  readonly startDate: IsoDate;
  readonly phase: PhaseName;
  readonly isCutback: boolean;
  readonly adjustment?: 'shortened' | 'away' | 'easing' | 'tuneUp' | 'return'; // set by adjusting operations; relaxes week-to-week checks
  readonly plannedDurationS: number;
  readonly plannedDistanceM?: number;
  readonly sessions: readonly Session[]; // sorted by date, run before strength
}
export type Adjustment = NonNullable<Week['adjustment']>;
export type RunDays = {
  readonly availableDays: readonly Weekday[];
  readonly longRunDay: Weekday;
  readonly runsPerWeek: number;
};
export type Trip = {
  readonly start: IsoDate;
  readonly end: IsoDate;
  readonly running: 'none' | 'easy';
};
export type EaseWindow = { readonly start: IsoDate; readonly days: number };
export type HotDay = { readonly date: IsoDate; readonly celsius: number };
export type AltitudeStay = { readonly window: EaseWindow; readonly metres: number };
export type ShortenTarget = { readonly seconds: number } | { readonly metres: number };
// The shortest and current length of a session; metres when the session has a distance
export interface ShortenLimits {
  readonly minS: number;
  readonly currentS: number;
  readonly minM?: number;
  readonly currentM?: number;
}
export type PlanRecord =
  | { readonly kind: 'away'; readonly trip: Trip }
  | { readonly kind: 'easing'; readonly window: EaseWindow }
  | { readonly kind: 'days'; readonly from: IsoDate; readonly days: RunDays }
  | { readonly kind: 'style'; readonly from: IsoDate; readonly style: Style }
  | { readonly kind: 'unit'; readonly from: IsoDate; readonly unit: DistanceUnit }
  | { readonly kind: 'realign'; readonly from: IsoDate; readonly daysOff: number }
  | ({ readonly kind: 'heat' } & HotDay)
  | ({ readonly kind: 'altitude' } & AltitudeStay)
  | {
      readonly kind: 'activity';
      readonly date: IsoDate;
      readonly type: ActivityType;
      readonly minutes: number;
      readonly effort?: Effort;
    };
export interface Plan {
  readonly engineVersion: string;
  readonly request: PlanRequest;
  readonly profile: Profile;
  readonly phases: readonly {
    readonly name: PhaseName;
    readonly startWeek: number;
    readonly endWeek: number;
  }[];
  readonly weeks: readonly Week[];
  readonly warnings: readonly Reason[];
  readonly openEnded: boolean;
  readonly nextPlan?: PlanRequest;
  readonly adjustments?: readonly PlanRecord[];
  readonly log?: readonly SessionLog[]; // sorted by date, then by sessionId
  readonly paceDismissed?: PaceDismissal;
  readonly skipDismissed?: SkipDismissal;
  readonly missedDismissed?: MissedDismissal;
  readonly activityDismissed?: ActivityDismissal;
}
export interface PaceDismissal {
  readonly sessionId: string; // a logged session
  readonly direction: 'up' | 'down';
}
export interface SkipDismissal {
  readonly sessionId: string; // a logged session
  readonly reason: SkipReason;
}
export interface ActivityDismissal {
  readonly plannedId: string; // the run the card was about, by its id on its planned day
}
export interface ActivitySuggestion {
  readonly activityId: string;
  readonly sessionId: string; // the long or quality run to ease
  readonly run: 'long' | 'quality';
  readonly ratio: number; // the activity's load over the run's planned load
  readonly comparison: 'harder' | 'aboutAs' | 'nearly';
  readonly when: 'today' | 'yesterday';
  readonly runDay: 'today' | 'tomorrow';
  readonly canShorten: boolean;
  readonly canEase: boolean;
}
export interface MissedDismissal {
  readonly date: IsoDate; // the newest missed run when dismissed
}
export interface MissedSuggestion {
  // missed runs in the window, plus the earlier runs of a full missed week that started before it
  readonly missed: number;
  readonly since: IsoDate; // the first of those runs
  readonly fullWeek: boolean; // a whole missed week, not the count, set it off
  readonly daysOff: number;
  readonly late: boolean; // easing back in warns REALIGN_LATE
}
export type SkipReason = 'ill' | 'injured' | 'noTime' | 'tiredOrSore' | 'other';
export type SkipSuggestion = {
  readonly sessionId: string;
  readonly reason: 'ill' | 'injured' | 'tiredOrSore';
} & (
  | { readonly kind: 'away'; readonly trip: Trip }
  | { readonly kind: 'easing'; readonly window: EaseWindow }
);
export interface SessionLog {
  readonly sessionId: string;
  readonly date: IsoDate;
  readonly status: 'done' | 'skipped';
  readonly skipReason?: SkipReason; // only when skipped
  readonly where?: 'treadmill' | 'outdoors'; // only when done
  readonly effort?: number; // RPE 1-10
  readonly repKph?: readonly number[]; // one per paced rep; required on a treadmill, optional outdoors
  readonly repUnit?: 'mi'; // the treadmill speeds were typed in mph
  readonly runId?: string; // the recorded run behind a done log
  readonly runAttached?: true; // the run was added to a log made without it; only with runId
}
export interface PacedRep {
  readonly goal: StepGoal;
  readonly band: { readonly minKph: number; readonly maxKph: number };
  readonly plannedKph: number;
}
export type RepVerdict = 'fast' | 'inBand' | 'slow';
export type SessionVerdict = 'onTarget' | 'runningFast' | 'struggling';
export interface PaceSession {
  readonly sessionId: string;
  readonly date: IsoDate;
  readonly nameId: RunNameId;
  readonly kind: 'speed' | 'long';
  readonly effort?: number;
  readonly reps?: {
    readonly fastestKph: number;
    readonly slowestKph: number;
    readonly bands: readonly PacedRep['band'][];
  };
  readonly verdict?: SessionVerdict; // absent for logs without rep speeds
  readonly conditions?: 'heat' | 'altitude' | 'both'; // in scope: judged, but not in the evidence
}
export interface PaceSuggestion {
  readonly direction: 'up' | 'down';
  readonly fromVdot: number;
  readonly toVdot: number;
  readonly result: RaceResult;
  readonly sessionIds: readonly string[];
}
export interface PaceCheck {
  readonly status: 'noData' | SessionVerdict;
  readonly sinceDate: IsoDate; // the fitness basis date
  readonly sessions: readonly PaceSession[]; // every counted done log after sinceDate, oldest first
  readonly suggestion?: PaceSuggestion; // omitted when dismissed
}
export interface PlanDiff {
  readonly days: readonly {
    readonly date: IsoDate;
    readonly before: readonly Session[];
    readonly after: readonly Session[];
  }[];
}
export type WeekTotals = Pick<Week, 'plannedDurationS' | 'plannedDistanceM'>;
export interface WeekChange {
  readonly index: number;
  readonly before: WeekTotals;
  readonly after: WeekTotals;
}
export interface Proposal {
  readonly proposed: Plan;
  readonly diff: PlanDiff;
  readonly warnings: readonly Reason[];
  readonly weekChanges?: readonly WeekChange[]; // a move across weeks: those whose totals change, in order
}

export interface RecordedStep {
  readonly durationS: number;
  readonly distanceM: number;
}
export interface RecordedRun {
  readonly steps: readonly RecordedStep[];
}
export interface TrackPoint {
  readonly t: number; // moving seconds since start
  readonly d: number; // cumulative metres
  readonly hr?: number; // bpm
}
// Pace and delta are per km whichever unit the split is in
export interface Split {
  readonly index: number; // 1-based km or mile; the last split may be a partial one
  readonly distanceM: number;
  readonly movingS: number;
  readonly paceS: number; // seconds per km, rounded to whole seconds per km or mile of the split
  readonly deltaS?: number; // seconds per km faster than the previous split (negative: slower)
  readonly avgHr?: number;
}
// Upper bpm of zones 1-4; zone 5 is above the last.
export type ZoneLimits = readonly [number, number, number, number];

export interface HrSetting {
  readonly birthDate?: IsoDate;
  readonly maxHr?: number;
  readonly restHr?: number;
  readonly limits?: ZoneLimits;
}

export interface ResolvedZones {
  readonly maxHr: number;
  readonly maxHrFrom: 'age' | 'set';
  readonly limits: ZoneLimits;
  readonly limitsFrom: 'max' | 'set';
}
export interface PlannedRep {
  readonly band: PacedRep['band'];
  readonly kph?: number; // absent until known (treadmill speeds not yet entered)
}
// One step of a workout shape: estimated seconds, effort, and whether it is a rest
export interface ShapeBar {
  readonly weight: number;
  readonly effort: Effort;
  readonly rest: boolean;
}
export interface RunPlanned {
  readonly nameId: RunNameId;
  readonly where: 'treadmill' | 'outdoors';
  readonly reps: readonly PlannedRep[];
  readonly repUnit?: 'mi'; // the treadmill speeds were typed in mph
  readonly shape?: readonly ShapeBar[]; // set by every run import
}
export interface RepResult {
  readonly band: PacedRep['band'];
  readonly kph?: number;
  readonly verdict?: RepVerdict; // absent when the rep has no speed
}
export interface RunSource {
  readonly bundleId: string;
  readonly app?: string; // its name; absent exactly for Apple's own apps
}
export interface RunRecord {
  readonly id: string;
  readonly source: RunSource;
  readonly start: string; // ISO instant
  readonly end: string; // ISO instant
  readonly date: IsoDate; // local date the run ended
  readonly location: 'outdoor' | 'indoor';
  readonly distanceM: number;
  readonly movingS: number;
  readonly elapsedS: number;
  readonly ascentM?: number; // metres, from Health; absent when it has none
  readonly descentM?: number;
  readonly effort?: number;
  readonly steps?: readonly RecordedStep[];
  readonly planned?: RunPlanned;
  readonly track: readonly TrackPoint[];
}
export type ActivityType =
  | 'walk'
  | 'hike'
  | 'cycle'
  | 'swim'
  | 'row'
  | 'elliptical'
  | 'stairs'
  | 'crossCountrySki'
  | 'downhillSki'
  | 'snowboard'
  | 'strength'
  | 'hiit'
  | 'yoga'
  | 'pilates'
  | 'dance'
  | 'climbing'
  | 'paddle'
  | 'teamSport'
  | 'racketSport'
  | 'other';
// A workout from Health that is not a run
export interface ActivityRecord {
  readonly id: string;
  readonly source: RunSource;
  readonly start: string; // ISO instant
  readonly end: string; // ISO instant
  readonly date: IsoDate; // local date the activity ended
  readonly type: ActivityType;
  readonly durationS: number; // active time, pauses removed
  readonly distanceM?: number;
  readonly avgHr?: number;
  readonly maxHr?: number;
  readonly ascentM?: number;
}
export interface BestEffort {
  readonly distanceM: number;
  readonly timeS: number;
}
export type RunSummary = Omit<RunRecord, 'track'> & {
  readonly hasTrack: boolean;
  readonly bests: readonly BestEffort[]; // empty for indoor runs and runs without a track
};
export type RecordingMismatch = 'noPacedReps' | 'stepCount' | 'stepGoal' | 'speed';
// The speeds are logged as an outdoor run's repKph (treadmill evidence stays typed).
export type RecordingMatch =
  { readonly repKph: readonly number[] } | { readonly mismatch: RecordingMismatch };

export type WatchMode = 'outdoor' | 'treadmill';
export type StepCode = 'warmup' | 'run' | 'walk' | 'recover' | 'cooldown';
// What a step is, with the speed to hold or not to pass on a treadmill
export type StepLabel = { readonly step: StepCode } & (
  | { readonly kph?: never; readonly maxKph?: never; readonly unit?: never }
  | { readonly kph: number; readonly maxKph?: never; readonly unit: DistanceUnit }
  | { readonly kph?: never; readonly maxKph: number; readonly unit: DistanceUnit }
);
export interface WatchStep {
  readonly goal: StepGoal;
  readonly goalUnit?: 'mi'; // the distance goal is a whole number of half miles
  readonly purpose: 'work' | 'recovery';
  readonly label: StepLabel;
  readonly speedAlert?: { readonly minKph: number; readonly maxKph: number };
}
export interface WatchWorkout {
  readonly sessionId: string;
  readonly date: IsoDate;
  readonly nameId: RunNameId;
  readonly location: 'outdoor' | 'indoor';
  readonly warmup?: WatchStep;
  readonly blocks: readonly { readonly repeat: number; readonly steps: readonly WatchStep[] }[];
  readonly cooldown?: WatchStep;
}

// A workout sent to the watch, with the planned id of its session
export interface SentWorkout {
  readonly plannedId: string;
  readonly workout: WatchWorkout;
}

// date is the local date the run ended
export interface FoundRun {
  readonly runId: string;
  readonly date: IsoDate;
  readonly steps: readonly RecordedStep[];
  readonly effort?: number;
}
// A session as planned, before it moved to the day it was run
export interface MovedFrom {
  readonly sessionId: string;
  readonly date: IsoDate;
}
export type RunImport =
  | {
      readonly kind: 'logged';
      readonly plan: Plan;
      readonly sessionId: string; // after any move
      readonly movedFrom?: MovedFrom;
    }
  | { readonly kind: 'treadmill'; readonly sessionId: string; readonly date: IsoDate }
  | { readonly kind: 'skipped'; readonly reason: 'gone' | 'alreadyLogged' };
export interface RunLink {
  readonly plan: Plan;
  readonly sessionId: string; // after any move
  readonly movedFrom?: MovedFrom;
}
// What the runner types for a treadmill run with paced reps
export type TreadmillEntry = Required<Pick<SessionLog, 'effort' | 'repKph'>> &
  Pick<SessionLog, 'repUnit'>;
