import { carryLog, undoPlan } from '@plansays/engine';
import type {
  ChangeNote,
  Plan,
  PlanRequest,
  Problem,
  Proposal,
  RaceResult,
} from '@plansays/engine';

export const MAX_HISTORY = 20;

export type HistoryEntry = {
  readonly id: string;
  readonly note: ChangeNote;
  readonly appliedAt: string;
  readonly before: Plan;
};

// History is newest first
export type PlanState = { readonly plan: Plan; readonly history: readonly HistoryEntry[] };

// The plan being run, the plan that follows it once built, and what the runner lined up
export type ChainState = {
  readonly current: PlanState;
  readonly currentId: string; // the archive id the current plan gets when it is finished
  readonly fallback: boolean; // the current plan is the open-ended base started because nothing was lined up
  readonly goalDismissed: boolean;
  // id: the archive id the follower gets once it becomes current
  readonly next?: { readonly plan: Plan; readonly lined: boolean; readonly id: string };
  readonly nextError?: Problem;
  readonly extendError?: Problem; // why the open-ended current plan could not be extended
  readonly lined?: PlanRequest;
  readonly raceResult?: RaceResult;
  // The archive id of the race plan while its recovery is current, where a result given later goes
  readonly raceId?: string;
};

export function newChainState(plan: Plan, id: string): ChainState {
  return {
    current: newPlanState(plan),
    currentId: id,
    fallback: false,
    goalDismissed: false,
  };
}

export function newPlanState(plan: Plan): PlanState {
  return { plan, history: [] };
}

// A change the runner can undo; the plan is kept as given, log included
export function recordChange(
  state: PlanState,
  plan: Plan,
  entry: { id: string; note: ChangeNote },
  at: string,
): PlanState {
  const recorded: HistoryEntry = {
    id: entry.id,
    note: entry.note,
    appliedAt: at,
    before: state.plan,
  };
  return { plan, history: [recorded, ...state.history].slice(0, MAX_HISTORY) };
}

export function applyProposal(
  state: PlanState,
  proposal: Proposal,
  entry: { id: string; note: ChangeNote },
  at: string,
): PlanState {
  return recordChange(state, carryLog(proposal.proposed, state.plan), entry, at);
}

// Keeps the runs done since that the undone change had altered; pendingIds: the treadmill runs
// waiting for their speeds
export function undoTo(
  state: PlanState,
  entryId: string,
  pendingIds: readonly string[],
): PlanState {
  const i = state.history.findIndex((e) => e.id === entryId);
  const entry = state.history[i];
  if (entry === undefined) throw new Error(`No history entry ${entryId}`);
  const since = state.history.slice(0, i).map((e) => e.before);
  return {
    plan: undoPlan(entry.before, state.plan, pendingIds, since),
    history: state.history.slice(i + 1),
  };
}

export function updatePlan(state: PlanState, plan: Plan): PlanState {
  return { plan, history: state.history };
}
