export type IsoDate = string; // YYYY-MM-DD
export type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
export type Level = 1 | 2 | 3 | 4 | 5;
export type Effort = 1 | 2 | 3 | 4 | 5; // DESIGN.md: Recovery, Easy, Steady, Threshold, Hard
export type HrZone = 1 | 2 | 3 | 4 | 5;
export type StandardDistance = '5k' | '10k' | 'half' | 'marathon';
export type Distance = StandardDistance | { customM: number };
export type PlanKind = 'race' | 'runWalk' | 'base' | 'recovery';
export type PhaseName = 'leadIn' | 'runWalk' | 'base' | 'build' | 'peak' | 'taper' | 'recovery';
export type Purpose =
  'vo2max' | 'threshold' | 'speed' | 'endurance' | 'raceSpecific' | 'recovery' | 'aerobic' | 'test';

export interface RaceResult {
  distanceM: number;
  timeS: number;
  date: IsoDate;
}
export interface Runner {
  level: Level;
  runsPerWeek: number;
  availableDays: Weekday[];
  longRunDay: Weekday;
  injuryHistory: boolean;
  injuryNotes?: string;
  age?: number;
  maxHr?: number;
  lthr?: number;
  hrZones?: HrZones;
  canRunContinuouslyMinutes?: number;
}
export interface Fitness {
  results: RaceResult[];
  weeklyVolumeKm?: number;
  longestRunKm?: number;
}
export interface Style {
  volume: 'steady' | 'progressive';
  difficulty: 'comfortable' | 'balanced' | 'challenging';
}
export interface StrengthPrefs {
  enabled: boolean;
  sessionsPerWeek: 0 | 1 | 2 | 3 | 4;
  availableDays: Weekday[];
  legDay: 'withHardRuns' | 'separate';
}
interface RequestBase {
  startDate: IsoDate;
  runner: Runner;
  fitness: Fitness;
  style: Style;
  strength: StrengthPrefs;
}
export type PlanRequest =
  | (RequestBase & {
      kind: 'race';
      race: {
        date: IsoDate;
        distance: Distance;
        elevation: 'flat' | 'rolling' | 'hilly';
        name?: string;
      };
    })
  | (RequestBase & { kind: 'runWalk' })
  | (RequestBase & { kind: 'base'; base: { ceilingKm: number; weeks?: number } }) // weeks absent = open-ended
  | (RequestBase & { kind: 'recovery'; recoveringFrom: { distance: Distance; date: IsoDate } });

export interface PaceZones {
  easyCeiling: number;
  marathon: number;
  threshold: number;
  interval: number;
  repetition: number;
} // s/km
export type HrZones = readonly [ZoneRange, ZoneRange, ZoneRange, ZoneRange, ZoneRange];
export interface ZoneRange {
  min: number;
  max: number;
} // bpm
export interface Profile {
  vdot?: number;
  vdotEstimated: boolean;
  paces?: PaceZones;
  hrZones?: HrZones;
  planBy: 'time' | 'distance';
  conversionPace?: number; // s/km used to turn time volume into km
}

export type StepGoal =
  { type: 'distance'; metres: number } | { type: 'time'; seconds: number } | { type: 'open' };
export interface StepTarget {
  pace?: { fast: number; slow: number };
  paceCeiling?: number;
  hrZone?: HrZone;
  effort: Effort;
}
export interface Step {
  kind: 'run' | 'walk' | 'recover';
  goal: StepGoal;
  target: StepTarget;
}
export interface Block {
  repeat: number;
  steps: Step[];
}

export interface Reason {
  code: ReasonCode;
  params: Record<string, string | number>;
}
export type ReasonCode = string; // narrowed to a union in Task 15
export type TemplateId = string; // narrowed to a union in Task 10

export interface RunSession {
  kind: 'run';
  id: string;
  date: IsoDate;
  templateId: TemplateId;
  name: string;
  purpose: Purpose;
  quality: boolean;
  effort: Effort;
  why: Reason[];
  estimatedDurationS: number;
  estimatedDistanceM?: number;
  warmup?: Step;
  blocks: Block[];
  cooldown?: Step;
}
export interface RaceSession {
  kind: 'race';
  id: string;
  date: IsoDate;
  name: string;
  distanceM: number;
  targetTimeS?: number;
  effort: 5;
  why: Reason[];
}
export interface StrengthSession {
  kind: 'strength';
  id: string;
  date: IsoDate;
  type: 'lower' | 'upper' | 'full' | 'core';
  intensity: 'light' | 'moderate' | 'heavy';
  checklist: string[];
  why: Reason[];
}
export type Session = RunSession | RaceSession | StrengthSession;
export interface Week {
  index: number;
  startDate: IsoDate;
  phase: PhaseName;
  isCutback: boolean;
  plannedDurationS: number;
  plannedDistanceM?: number;
  sessions: Session[]; // sorted by date, run before strength
}
export interface Plan {
  engineVersion: string;
  request: PlanRequest;
  profile: Profile;
  phases: { name: PhaseName; startWeek: number; endWeek: number }[];
  weeks: Week[];
  warnings: Reason[];
  openEnded: boolean;
  nextPlan?: PlanRequest;
}
export interface PlanDiff {
  days: { date: IsoDate; before: Session[]; after: Session[] }[];
}
export interface Proposal {
  proposed: Plan;
  diff: PlanDiff;
}
