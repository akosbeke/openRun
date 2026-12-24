import type {
  ActivityRecord,
  DistanceUnit,
  FitnessEntry,
  HrSetting,
  RunSummary,
} from '@plansays/engine';
import type { ArchivedPlan } from './archive.js';
import type { ChainState } from './plan.js';
import type { StartTimes } from './startTimes.js';

// The runner's training data that an operation changes, shared by every device and the server
export type TrainingDocument = {
  readonly chain?: ChainState;
  readonly pastPlans: readonly ArchivedPlan[]; // newest archivedAt first
  readonly fitness: readonly FitnessEntry[]; // oldest first
  readonly runs: readonly RunSummary[]; // newest end first
  readonly activities: readonly ActivityRecord[]; // newest first
  readonly unit?: DistanceUnit; // defined whenever chain is
  readonly hr: HrSetting;
  readonly startTimes?: StartTimes; // left out when empty
};

// The runs a log names in the current plan, the one that follows or a past plan
export function linkedRunIds({
  chain,
  pastPlans,
}: Pick<TrainingDocument, 'chain' | 'pastPlans'>): ReadonlySet<string> {
  const plans = [chain?.current.plan, chain?.next?.plan, ...pastPlans.map((e) => e.plan)];
  return new Set(plans.flatMap((p) => p?.log?.flatMap((l) => l.runId ?? []) ?? []));
}

export const emptyDocument: TrainingDocument = {
  pastPlans: [],
  fitness: [],
  runs: [],
  activities: [],
  hr: {},
};
