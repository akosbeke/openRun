import type {
  ActivityRecord,
  DistanceUnit,
  FitnessEntry,
  HrSetting,
  RunSummary,
} from '@openrun/engine';
import type { ArchivedPlan } from './archive.js';
import type { ChainState } from './plan.js';

// The runner's training data that an operation changes, shared by every device and the server
export type TrainingDocument = {
  readonly chain?: ChainState;
  readonly pastPlans: readonly ArchivedPlan[]; // newest archivedAt first
  readonly fitness: readonly FitnessEntry[]; // oldest first
  readonly runs: readonly RunSummary[]; // newest end first
  readonly activities: readonly ActivityRecord[]; // newest first
  readonly unit?: DistanceUnit; // defined whenever chain is
  readonly hr: HrSetting;
};

export const emptyDocument: TrainingDocument = {
  pastPlans: [],
  fitness: [],
  runs: [],
  activities: [],
  hr: {},
};
