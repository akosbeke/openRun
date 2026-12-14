import {
  EngineError,
  InvalidRequestError,
  carryLog,
  chainEnd,
  checkChain,
  extendIfDue,
  followOn,
  generatePlan,
  recalibrate,
} from '@openrun/engine';
import type { IsoDate, Plan, PlanRequest, RaceResult } from '@openrun/engine';
import type { ArchivedPlan } from './archiveStore';
import { nextMonday } from './dates';
import { newId, newPlanState, updatePlan } from './planStore';
import type { ChainState, PlanState } from './planStore';

// Reports whether the entry was stored
export type Archive = (entry: ArchivedPlan) => boolean;

const NO_WEEK_LEFT = 'leaves no week of the plan to recalibrate';

const isOpenEndedBase = (plan: Plan): boolean =>
  plan.request.kind === 'base' && plan.request.base.weeks === undefined;

function withoutNext(state: ChainState): ChainState {
  const { current, currentId, fallback, goalDismissed, lined, raceResult } = state;
  return {
    current,
    currentId,
    fallback,
    goalDismissed,
    ...(lined && { lined }),
    ...(raceResult && { raceResult }),
  };
}

const holdsResult = (req: PlanRequest, r: RaceResult): boolean =>
  req.fitness.results.some(
    (x) => x.distanceM === r.distanceM && x.timeS === r.timeS && x.date === r.date,
  );

// The race result joins the follower's fitness once: a follower built from a recovery that holds
// it already has it
function followerRequest(state: ChainState): PlanRequest {
  const { current, lined, raceResult } = state;
  const opts = lined ? { lined } : {};
  const req = followOn(current.plan, opts);
  if (!raceResult || holdsResult(req, raceResult)) return req;
  return followOn(current.plan, { ...opts, raceResult });
}

// An open-ended base has no follower until the runner lines one up
export function rebuildNext(state: ChainState): ChainState {
  const rest = withoutNext(state);
  const { current, lined } = state;
  if (lined === undefined && isOpenEndedBase(current.plan)) return rest;
  try {
    const plan = generatePlan(followerRequest(state));
    checkChain(current.plan, plan);
    // A race plan is always followed by its recovery; the lined-up plan waits behind it
    const isLined = lined !== undefined && current.plan.request.kind !== 'race';
    return { ...rest, next: { plan, lined: isLined } };
  } catch (e) {
    if (!(e instanceof EngineError)) throw e;
    return { ...rest, nextError: e.message };
  }
}

function archived(state: ChainState, outcome: ArchivedPlan['outcome'], now: Date): ArchivedPlan {
  const { current, currentId, raceResult } = state;
  const entry: ArchivedPlan = {
    id: currentId,
    plan: current.plan,
    history: current.history,
    outcome,
    archivedAt: now.toISOString(),
  };
  return raceResult && current.plan.request.kind === 'race' ? { ...entry, raceResult } : entry;
}

// Archives the current plan as completed and makes `plan` current; undefined when the archive
// write fails
function switchTo(
  state: ChainState,
  plan: Plan,
  lined: boolean,
  archive: Archive,
  now: Date,
): ChainState | undefined {
  if (!archive(archived(state, 'completed', now))) return undefined;
  // The result stays until the recovery after the race has been archived too
  const keepResult = state.current.plan.request.kind === 'race';
  return rebuildNext({
    current: newPlanState(plan),
    currentId: newId(now),
    fallback: !lined && isOpenEndedBase(plan),
    goalDismissed: false,
    ...(!lined && state.lined && { lined: state.lined }),
    ...(keepResult && state.raceResult && { raceResult: state.raceResult }),
  });
}

// Walks every plan boundary passed by `today` and keeps an open-ended base ahead of it. Stops at
// the first failed archive write, keeping the boundaries already passed
export function advance(
  state: ChainState,
  today: IsoDate,
  archive: Archive,
  now: Date,
): ChainState {
  let s = state;
  for (;;) {
    const { current, next } = s;
    if (next && today > chainEnd(current.plan, next.plan)) {
      const switched = switchTo(s, next.plan, next.lined, archive, now);
      if (!switched) return s;
      s = switched;
      continue;
    }
    const due = extendIfDue(current.plan, today);
    if (due.kind === 'extended') {
      // Not the runner's change, so not an undo entry
      s = { ...s, current: updatePlan(current, carryLog(due.plan, current.plan)) };
      continue;
    }
    // A base at its longest runs out, then a fresh base from it takes over
    if (due.kind === 'full' && today > chainEnd(current.plan)) {
      const switched = switchTo(s, generatePlan(followOn(current.plan)), false, archive, now);
      if (!switched) return s;
      s = switched;
      continue;
    }
    return s;
  }
}

// The fallback base was never the runner's goal, so leaving it completes it
export function replaceCurrent(
  state: ChainState,
  plan: Plan,
  archive: Archive,
  now: Date,
): ChainState {
  if (!archive(archived(state, state.fallback ? 'completed' : 'abandoned', now))) return state;
  return rebuildNext({
    current: newPlanState(plan),
    currentId: newId(now),
    fallback: false,
    goalDismissed: false,
  });
}

export function lineUp(state: ChainState, request: PlanRequest): ChainState {
  return rebuildNext({ ...state, lined: request });
}

export function removeLined(state: ChainState): ChainState {
  const { current, currentId, fallback, goalDismissed, raceResult } = state;
  return rebuildNext({
    current,
    currentId,
    fallback,
    goalDismissed,
    ...(raceResult && { raceResult }),
  });
}

// On the recovery plan the result also recalibrates its paces from the Monday after `today`
export function setRaceResult(state: ChainState, result: RaceResult, today: IsoDate): ChainState {
  const { current } = state;
  const kind = current.plan.request.kind;
  if (kind !== 'race' && kind !== 'recovery') {
    throw new Error(`A goal-race result needs a race or recovery plan, not ${kind}`);
  }
  let updated = current;
  if (kind === 'recovery') {
    try {
      const proposal = recalibrate(current.plan, result, today);
      updated = updatePlan(current, carryLog(proposal.proposed, current.plan));
    } catch (e) {
      if (!(e instanceof InvalidRequestError && e.message === NO_WEEK_LEFT)) throw e;
    }
  }
  return rebuildNext({ ...state, current: updated, raceResult: result });
}

export function dismissGoal(state: ChainState): ChainState {
  return { ...state, goalDismissed: true };
}

export function withCurrent(state: ChainState, current: PlanState): ChainState {
  return rebuildNext({ ...state, current });
}

// Where a lined-up plan starts: after the recovery for a race plan; undefined on an open-ended base,
// where the runner picks the start, or when the recovery could not be built
export function followerStart(state: ChainState): IsoDate | undefined {
  const { current, next } = state;
  const plan = current.plan.request.kind === 'race' ? next?.plan : current.plan;
  if (plan === undefined || isOpenEndedBase(plan)) return undefined;
  return nextMonday(chainEnd(plan));
}
