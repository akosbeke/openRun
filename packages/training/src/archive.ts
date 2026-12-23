import type { IsoDate, Plan, RaceResult } from '@plansays/engine';
import type { HistoryEntry } from './plan.js';

export type ArchivedPlan = {
  readonly id: string;
  readonly plan: Plan;
  readonly history: readonly HistoryEntry[];
  readonly outcome: 'completed' | 'abandoned';
  readonly archivedAt: string;
  readonly raceResult?: RaceResult;
  // The day an open-ended base stopped as its follower took over. The plan is stored whole, so it
  // passes the plan checks, and is loaded cut at this day
  readonly end?: IsoDate;
};
