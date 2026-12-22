import type { StandardDistance } from '@openrun/engine';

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
