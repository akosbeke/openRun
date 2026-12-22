import type { IsoDate, StandardDistance } from '@openrun/engine';

// What the app has words for and the engine has no type for

export type NearDay = 'yesterday' | 'today' | 'tomorrow';

export type NamedDistance = '1k' | 'mile' | StandardDistance;

// A screen the way back can lead to
export type Place =
  | 'today'
  | 'plan'
  | 'activity'
  | 'allActivities'
  | 'records'
  | 'fitness'
  | 'settings'
  | 'server'
  | 'data'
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
