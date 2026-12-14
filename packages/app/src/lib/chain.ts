import {
  EngineError,
  InvalidRequestError,
  carryLog,
  carryLogByPlan,
  chainEnd,
  chainPart,
  checkChain,
  extendIfDue,
  followOn,
  followerStartDate,
  generatePlan,
  isOpenEndedBase,
  recalibrate,
} from '@openrun/engine';
import type { IsoDate, Plan, PlanRequest, RaceResult } from '@openrun/engine';
import type { ArchivedPlan } from './archiveStore';
import { newId, newPlanState, updatePlan } from './planStore';
import type { ChainState, PlanState } from './planStore';

// A goal-race result was given while no race or recovery plan is current
export class NoGoalRaceError extends Error {
  override readonly name = 'NoGoalRaceError';
}

// Reports whether the entry was stored
export type Archive = (entry: ArchivedPlan) => boolean;

const NO_WEEK_LEFT = 'leaves no week of the plan to recalibrate';

function withoutNext(state: ChainState): ChainState {
  const { current, currentId, fallback, goalDismissed, lined, raceResult, raceId } = state;
  return {
    current,
    currentId,
    fallback,
    goalDismissed,
    ...(lined && { lined }),
    ...(raceResult && { raceResult }),
    ...(raceId !== undefined && { raceId }),
  };
}

// FNV-1a, enough to tell the plans of one runner apart
function hash36(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

// Derived, not random, so a switch retried after a lost plan write archives under the same ids
const followerId = (currentId: string, plan: Plan): string =>
  `${hash36(`${currentId}|${plan.request.startDate}`)}-${plan.request.startDate}`;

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

// An open-ended base has no follower until the runner lines one up. Runs already logged in the
// follower, such as a run imported on its first day, move to the rebuilt one by planned id
export function rebuildNext(state: ChainState): ChainState {
  const rest = withoutNext(state);
  const { current, lined } = state;
  if (lined === undefined && isOpenEndedBase(current.plan)) return rest;
  try {
    const built = generatePlan(followerRequest(state));
    const old = state.next?.plan;
    const plan = old?.log?.length ? carryLogByPlan(built, old) : built;
    checkChain(current.plan, plan);
    // A race plan is always followed by its recovery; the lined-up plan waits behind it
    const isLined = lined !== undefined && current.plan.request.kind !== 'race';
    return { ...rest, next: { plan, lined: isLined, id: followerId(state.currentId, plan) } };
  } catch (e) {
    if (!(e instanceof EngineError)) throw e;
    return { ...rest, nextError: e.message };
  }
}

// end: the day an open-ended base stopped because its follower took over
function archived(
  state: ChainState,
  outcome: ArchivedPlan['outcome'],
  now: Date,
  end?: IsoDate,
): ArchivedPlan {
  const { current, currentId, raceResult } = state;
  const entry: ArchivedPlan = {
    id: currentId,
    plan: current.plan,
    history: current.history,
    outcome,
    archivedAt: now.toISOString(),
    ...(end !== undefined && { end }),
  };
  return raceResult && current.plan.request.kind === 'race' ? { ...entry, raceResult } : entry;
}

// Archives the current plan as completed and makes the follower current; undefined when the archive
// write fails. A base the follower replaces before its first day leaves nothing to archive
function switchTo(
  state: ChainState,
  next: NonNullable<ChainState['next']>,
  archive: Archive,
  now: Date,
): ChainState | undefined {
  const { plan, lined, id } = next;
  const current = state.current.plan;
  const part = chainPart(current, plan);
  const end = part !== current && part !== undefined ? chainEnd(current, plan) : undefined;
  if (part !== undefined && !archive(archived(state, 'completed', now, end))) return undefined;
  // The result and the race plan's id stay until the recovery after the race has been archived too
  const fromRace = current.request.kind === 'race';
  return rebuildNext({
    current: newPlanState(plan),
    currentId: id,
    fallback: !lined && isOpenEndedBase(plan),
    goalDismissed: false,
    ...(!lined && state.lined && { lined: state.lined }),
    ...(fromRace && state.raceResult && { raceResult: state.raceResult }),
    ...(fromRace && { raceId: state.currentId }),
  });
}

// The same state when the reason is already there, so an advance that fails again stores nothing
const withNextError = (s: ChainState, reason: string): ChainState =>
  s.nextError === reason ? s : { ...s, nextError: reason };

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
      const switched = switchTo(s, next, archive, now);
      if (!switched) return s;
      s = switched;
      continue;
    }
    let due: ReturnType<typeof extendIfDue>;
    try {
      due = extendIfDue(current.plan, today, next?.plan);
    } catch (e) {
      if (!(e instanceof EngineError)) throw e;
      return withNextError(s, e.message);
    }
    if (due.kind === 'extended') {
      // Not the runner's change, so not an undo entry
      s = { ...s, current: updatePlan(current, carryLog(due.plan, current.plan)) };
      continue;
    }
    // A base at its longest runs out, then a fresh base from it takes over
    if (due.kind === 'full' && today > chainEnd(current.plan)) {
      let plan: Plan;
      try {
        plan = generatePlan(followOn(current.plan));
      } catch (e) {
        if (!(e instanceof EngineError)) throw e;
        return withNextError(s, e.message);
      }
      const fresh = { plan, lined: false, id: followerId(s.currentId, plan) };
      const switched = switchTo(s, fresh, archive, now);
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

// A lined-up plan starting today or earlier behind an open-ended base
export class LinedStartError extends Error {
  override readonly name = 'LinedStartError';
}

// Behind an open-ended base the lined-up plan takes over on its start, so it starts tomorrow at
// the earliest: today's run is logged in the base
export function lineUp(state: ChainState, request: PlanRequest, today: IsoDate): ChainState {
  if (isOpenEndedBase(state.current.plan) && request.startDate <= today) {
    throw new LinedStartError(
      `A plan lined up on easy running starts after today, not ${request.startDate}`,
    );
  }
  return rebuildNext({ ...state, lined: request });
}

export function removeLined(state: ChainState): ChainState {
  const { current, currentId, fallback, goalDismissed, raceResult, raceId } = state;
  return rebuildNext({
    current,
    currentId,
    fallback,
    goalDismissed,
    ...(raceResult && { raceResult }),
    ...(raceId !== undefined && { raceId }),
  });
}

// On the recovery plan the result also recalibrates its paces from the Monday after `today`
export function setRaceResult(state: ChainState, result: RaceResult, today: IsoDate): ChainState {
  const { current } = state;
  const kind = current.plan.request.kind;
  if (kind !== 'race' && kind !== 'recovery') {
    throw new NoGoalRaceError(`A goal-race result needs a race or recovery plan, not ${kind}`);
  }
  let updated = current;
  if (kind === 'recovery') {
    try {
      const proposal = recalibrate(current.plan, result, today);
      updated = updatePlan(current, carryLog(proposal.proposed, current.plan));
    } catch (e) {
      // The result date or today can leave no week after them
      const noWeekLeft =
        e instanceof InvalidRequestError &&
        (e.field === 'result.date' || e.field === 'notBefore') &&
        e.message === NO_WEEK_LEFT;
      if (!noWeekLeft) throw e;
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

// Stores a follower changed in place, such as by a run import, without building it again
export function withNext(state: ChainState, plan: Plan): ChainState {
  if (state.next === undefined) throw new Error('The chain has no follower to change');
  return { ...state, next: { ...state.next, plan } };
}

// Where a lined-up plan starts: after the recovery for a race plan; undefined on an open-ended base,
// where the runner picks the start, or when the recovery could not be built
export function followerStart(current: Plan, next: Plan | undefined): IsoDate | undefined {
  const plan = current.request.kind === 'race' ? next : current;
  if (plan === undefined || isOpenEndedBase(plan)) return undefined;
  return followerStartDate(plan);
}
