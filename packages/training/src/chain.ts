import {
  EngineError,
  adoptUnit,
  carryLog,
  carryLogByPlan,
  chainEnd,
  chainPart,
  checkChain,
  deepEqual,
  extendIfDue,
  followOn,
  followerStartDate,
  generatePlan,
  isOpenEndedBase,
  plannedId,
  problemOf,
  recalibrate,
  withUnit,
} from '@plansays/engine';
import type {
  DistanceUnit,
  IsoDate,
  Plan,
  PlanRequest,
  Problem,
  RaceResult,
} from '@plansays/engine';
import type { ArchivedPlan } from './archive.js';
import { newChainState, newPlanState, updatePlan } from './plan.js';
import type { ChainState, PlanState } from './plan.js';
import { describeError } from './read.js';

// A goal-race result was given while no race or recovery plan is current
export class NoGoalRaceError extends Error {
  override readonly name = 'NoGoalRaceError';
}

// Every advance can hit the same fault again
const loggedFaults = new Set<string>();

// Why a plan could not be made, as the state keeps it. A fault without a code of its own is logged
// once in each run of the app, without the values of the plan
function reasonFor(e: EngineError, what: string): Problem {
  const problem = problemOf(e);
  const fault = `${what}: ${describeError(e)}`;
  if (problem.code === 'general' && !loggedFaults.has(fault)) {
    loggedFaults.add(fault);
    console.error(fault);
  }
  return problem;
}

function withoutNext(state: ChainState): ChainState {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { next, nextError, ...rest } = state;
  return rest;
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
// it already has it. The follower takes the app's unit, whatever the current plan's is
function followerRequest(state: ChainState, unit: DistanceUnit): PlanRequest {
  const { current, lined, raceResult } = state;
  const opts = lined ? { lined } : {};
  const req = followOn(current.plan, opts);
  if (!raceResult || holdsResult(req, raceResult)) return withUnit(req, unit);
  return withUnit(followOn(current.plan, { ...opts, raceResult }), unit);
}

// A session moved to before the follower starts, out of the weeks it replaces, which the follower has
// too. A session is known by its planned id, so the two would be mistaken for each other
class NextMovedSessionError extends EngineError {
  override readonly name = 'NextMovedSessionError';
  constructor(id: string) {
    super(`${id} was moved out of the weeks the next plan replaces, which has it too`, {
      code: 'next-moved-session',
    });
  }
}

function checkMovedOut(current: Plan, next: Plan): void {
  const end = chainEnd(current, next);
  const nextIds = new Set(next.weeks.flatMap((w) => w.sessions).map(plannedId));
  for (const s of current.weeks.flatMap((w) => w.sessions)) {
    const planned = 'movedFrom' in s ? s.movedFrom : undefined;
    if (planned === undefined || s.date > end || planned <= end) continue;
    if (nextIds.has(plannedId(s))) throw new NextMovedSessionError(plannedId(s));
  }
}

// An open-ended base has no follower until the runner lines one up. Runs already logged in the
// follower, such as a run imported on its first day, move to the rebuilt one by planned id
export function rebuildNext(state: ChainState, unit: DistanceUnit): ChainState {
  const rest = withoutNext(state);
  const { current, lined } = state;
  if (lined === undefined && isOpenEndedBase(current.plan)) return rest;
  try {
    const built = generatePlan(followerRequest(state, unit));
    const old = state.next?.plan;
    const plan = old?.log?.length ? carryLogByPlan(built, old) : built;
    checkMovedOut(current.plan, plan);
    checkChain(current.plan, plan);
    // A race plan is always followed by its recovery; the lined-up plan waits behind it
    const isLined = lined !== undefined && current.plan.request.kind !== 'race';
    return { ...rest, next: { plan, lined: isLined, id: followerId(state.currentId, plan) } };
  } catch (e) {
    if (!(e instanceof EngineError)) throw e;
    return { ...rest, nextError: reasonFor(e, 'No next plan') };
  }
}

// end: the day an open-ended base stopped because its follower took over
export function archived(
  state: ChainState,
  outcome: ArchivedPlan['outcome'],
  at: string,
  end?: IsoDate,
): ArchivedPlan {
  const { current, currentId, raceResult } = state;
  const entry: ArchivedPlan = {
    id: currentId,
    plan: current.plan,
    history: current.history,
    outcome,
    archivedAt: at,
    ...(end !== undefined && { end }),
  };
  return raceResult && current.plan.request.kind === 'race' ? { ...entry, raceResult } : entry;
}

// Makes the follower current, with the current plan archived as completed. A base the follower
// replaces before its first day leaves nothing to archive
function switchTo(
  state: ChainState,
  next: NonNullable<ChainState['next']>,
  at: string,
  unit: DistanceUnit,
): { state: ChainState; archived?: ArchivedPlan } {
  const { plan, lined, id } = next;
  const current = state.current.plan;
  const part = chainPart(current, plan);
  const end = part !== current && part !== undefined ? chainEnd(current, plan) : undefined;
  // The result and the race plan's id stay until the recovery after the race has been archived too
  const fromRace = current.request.kind === 'race';
  const switched = rebuildNext(
    {
      current: newPlanState(plan),
      currentId: id,
      fallback: !lined && isOpenEndedBase(plan),
      goalDismissed: false,
      ...(!lined && state.lined && { lined: state.lined }),
      ...(fromRace && state.raceResult && { raceResult: state.raceResult }),
      ...(fromRace && { raceId: state.currentId }),
    },
    unit,
  );
  if (part === undefined) return { state: switched };
  return { state: switched, archived: archived(state, 'completed', at, end) };
}

// The same state when the reason is already there, so an advance that fails again stores nothing
const withReason = (
  s: ChainState,
  key: 'nextError' | 'extendError',
  reason: Problem,
): ChainState => (deepEqual(s[key], reason) ? s : { ...s, [key]: reason });

// Walks every plan boundary passed by `today` and keeps an open-ended base ahead of it. archived:
// the plans it finished, oldest first
export function advance(
  state: ChainState,
  today: IsoDate,
  at: string,
  unit: DistanceUnit,
): { state: ChainState; archived: ArchivedPlan[] } {
  let s = state;
  const done: ArchivedPlan[] = [];
  const moveTo = (next: NonNullable<ChainState['next']>) => {
    const switched = switchTo(s, next, at, unit);
    if (switched.archived) done.push(switched.archived);
    s = switched.state;
  };
  for (;;) {
    const { current, next } = s;
    if (next && today > chainEnd(current.plan, next.plan)) {
      moveTo(next);
      continue;
    }
    let due: ReturnType<typeof extendIfDue>;
    try {
      due = extendIfDue(current.plan, today, next?.plan);
    } catch (e) {
      if (!(e instanceof EngineError)) throw e;
      const reason = reasonFor(e, 'The base was not extended');
      return { state: withReason(s, 'extendError', reason), archived: done };
    }
    // The extend no longer fails, so its reason goes
    if (s.extendError !== undefined) {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { extendError, ...rest } = s;
      s = rest;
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
        plan = generatePlan(withUnit(followOn(current.plan), unit));
      } catch (e) {
        if (!(e instanceof EngineError)) throw e;
        const reason = reasonFor(e, 'No fresh base');
        return { state: withReason(s, 'nextError', reason), archived: done };
      }
      moveTo({ plan, lined: false, id: followerId(s.currentId, plan) });
      continue;
    }
    return { state: s, archived: done };
  }
}

// The fallback base was never the runner's goal, so leaving it completes it
export function replaceCurrent(
  state: ChainState,
  plan: Plan,
  id: string,
  at: string,
  unit: DistanceUnit,
): { state: ChainState; archived: ArchivedPlan } {
  return {
    state: rebuildNext(newChainState(plan, id), unit),
    archived: archived(state, state.fallback ? 'completed' : 'abandoned', at),
  };
}

// A lined-up plan starting today or earlier behind an open-ended base
export class LinedStartError extends EngineError {
  override readonly name = 'LinedStartError';
  constructor(startDate: IsoDate) {
    super(`A plan lined up on easy running starts after today, not ${startDate}`, {
      code: 'lined-start',
    });
  }
}

// Behind an open-ended base the lined-up plan takes over on its start, so it starts tomorrow at
// the earliest: today's run is logged in the base
export function lineUp(
  state: ChainState,
  request: PlanRequest,
  today: IsoDate,
  unit: DistanceUnit,
): ChainState {
  if (isOpenEndedBase(state.current.plan) && request.startDate <= today) {
    throw new LinedStartError(request.startDate);
  }
  return rebuildNext({ ...state, lined: request }, unit);
}

export function removeLined(state: ChainState, unit: DistanceUnit): ChainState {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { lined, ...rest } = state;
  return rebuildNext(rest, unit);
}

// On the recovery plan the result also recalibrates its paces from the Monday after `today`
export function setRaceResult(
  state: ChainState,
  result: RaceResult,
  today: IsoDate,
  pendingIds: readonly string[],
  unit: DistanceUnit,
): ChainState {
  const { current } = state;
  const kind = current.plan.request.kind;
  if (kind !== 'race' && kind !== 'recovery') {
    throw new NoGoalRaceError(`A goal-race result needs a race or recovery plan, not ${kind}`);
  }
  let updated = current;
  if (kind === 'recovery') {
    try {
      const proposal = recalibrate(current.plan, result, today, pendingIds);
      updated = updatePlan(current, carryLog(proposal.proposed, current.plan));
    } catch (e) {
      // The result date or today can leave no week after them
      if (!(e instanceof EngineError) || e.problem?.code !== 'no-week-left') throw e;
    }
  }
  return rebuildNext({ ...state, current: updated, raceResult: result }, unit);
}

export function dismissGoal(state: ChainState): ChainState {
  return { ...state, goalDismissed: true };
}

// A plan by time takes the app's unit here, so undoing to a state from before a switch keeps it
export function withCurrent(state: ChainState, current: PlanState, unit: DistanceUnit): ChainState {
  const plan = adoptUnit(current.plan, unit);
  const adopted = plan === current.plan ? current : updatePlan(current, plan);
  return rebuildNext({ ...state, current: adopted }, unit);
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
