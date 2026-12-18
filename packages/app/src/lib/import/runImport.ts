import {
  EFFORT_RANGE,
  HR_SAMPLE_RANGE,
  InvalidRequestError,
  MAX_SOURCE_LENGTH,
  chainEnd,
  checkRunRecord,
  countsForPaceCheck,
  deepEqual,
  importRun,
  isInstant,
  logFor,
  logSession,
  paceCheck,
  plannedId,
  plannedSnapshot,
  runByPlannedId,
  sourceApp,
  unlinkRun,
} from '@openrun/engine';
import type {
  IsoDate,
  Plan,
  RunImport,
  RunPlanned,
  RunRecord,
  RunSession,
  SessionLog,
} from '@openrun/engine';
import type {
  NativeFoundRun,
  NativeHistoryRun,
  NativeTrackPoint,
  Notice,
  RunImportPlugin,
} from '@openrun/capacitor-watch';
import { findSession, localToday } from '../dates';
import type { PlanStorage } from '../planStore';
import { toHash } from '../route';
import { shapeBars } from '../session';
import { readSent } from '../watch/sync';
import { loadImportState, pruneImportState } from './importState';
import type { ImportState } from './importState';

export type Chain = { current: Plan; next?: Plan };

// The archive ids of the plans of a chain
export type ChainIds = { current: string; next?: string };

export type PassResult = {
  plan: Plan;
  // The follower, when the pass changed it
  next?: Plan;
  // Moves in the current plan; a move in the follower has no undo, as the follower has no history
  moved: { sessionId: string }[];
  notices: Notice[];
  handledWorkoutIds: string[];
  handledPlanIds: string[];
  // At most one per acknowledged run; none when the core fields are invalid.
  records: RunRecord[];
  // The sent record is unreadable and found runs were held back for it
  waiting: boolean;
  // Workouts the watch could not read; they come back on a later pass
  failed: number;
  state: ImportState;
};
type Deps = {
  plugin: Pick<RunImportPlugin, 'foundRuns' | 'efforts'>;
  storage: Pick<PlanStorage, 'getItem' | 'setItem'>;
};

// The pass logged these sessions itself, so a missing one means the import contract broke
export class ImportInvariantError extends Error {
  override readonly name = 'ImportInvariantError';
}

function runAt(plan: Plan, id: string): RunSession {
  const session = findSession(plan, id);
  if (session?.kind !== 'run') throw new ImportInvariantError(`No run ${id} after the import`);
  return session;
}

function logOf(plan: Plan, sessionId: string): SessionLog {
  const log = logFor(plan, sessionId);
  if (log === undefined) throw new ImportInvariantError(`No log for ${sessionId} after the import`);
  return log;
}

// The snapshot keeps the shape, so the run's row still shows it after the plan changes
const snapshot = (plan: Plan, session: RunSession, log: SessionLog | undefined): RunPlanned => ({
  ...plannedSnapshot(session, log),
  shape: shapeBars(session, plan.profile),
});

const inRange = (v: number, range: { min: number; max: number }) =>
  v >= range.min && v <= range.max;

// A Watch rating as the log takes it: whole, from 1 to 10; undefined otherwise
function effortOf(rating: number | undefined): number | undefined {
  if (rating === undefined) return undefined;
  const whole = Math.round(rating);
  return inRange(whole, EFFORT_RANGE) ? whole : undefined;
}

// Fixes values the engine would reject so one bad field does not lose the run: the effort is
// rounded (half up) or dropped, and a heart rate outside the plausible range keeps the point
// without its heart rate.
function normalised(run: NativeFoundRun): NativeFoundRun {
  const { effort: rating, ...rest } = run;
  const effort = effortOf(rating);
  if (rating !== undefined && effort === undefined) {
    console.warn(`Dropping the effort ${rating} of the run ${run.workoutId}`);
  }
  const implausible = (p: NativeTrackPoint) =>
    p.hr !== undefined && !inRange(p.hr, HR_SAMPLE_RANGE);
  const dropped = run.track.filter(implausible).length;
  if (dropped > 0) console.warn(`Dropping ${dropped} heart rates of the run ${run.workoutId}`);
  return {
    ...rest,
    ...(effort !== undefined && { effort }),
    track: run.track.map((p) => (implausible(p) ? { t: p.t, d: p.d } : p)),
  };
}

const isIn = (field: string, key: string) =>
  field === key || field.startsWith(`${key}[`) || field.startsWith(`${key}.`);

// The record with as much of the watch's data as the engine accepts: a record rejected for its
// track is kept without it, one rejected for its steps or snapshot without both, one rejected
// for its climbing without that. undefined, with a warning, when the core (id, times, distance)
// fails. The source keeps the app's label, never the Apple source name, which is the device's name.
export function recordOf(
  run: NativeFoundRun | NativeHistoryRun,
  date: IsoDate,
  planned?: RunPlanned,
): RunRecord | undefined {
  const core = {
    id: run.workoutId,
    // Clipped so a long source cannot lose the run
    source: {
      bundleId: run.source.bundleId.slice(0, MAX_SOURCE_LENGTH),
      app: sourceApp(run.source.bundleId, run.source.name).slice(0, MAX_SOURCE_LENGTH),
    },
    start: run.start,
    end: run.end,
    date,
    location: run.indoor ? 'indoor' : 'outdoor',
    distanceM: run.distanceM,
    movingS: run.movingS,
    elapsedS: run.elapsedS,
    ...(run.effort !== undefined && { effort: run.effort }),
  };
  let extras = {
    ...('steps' in run && run.steps.length > 0 && { steps: run.steps }),
    ...(planned !== undefined && { planned }),
  };
  let climb = {
    ...(run.ascentM !== undefined && { ascentM: run.ascentM }),
    ...(run.descentM !== undefined && { descentM: run.descentM }),
  };
  let track = run.track;
  // At most one retry each for the track, the steps and the climbing
  for (let tries = 0; tries < 4; tries++) {
    try {
      return checkRunRecord({ ...core, ...extras, ...climb, track });
    } catch (e) {
      if (!(e instanceof InvalidRequestError)) throw e;
      if (isIn(e.field, 'run.track')) {
        console.warn(`Keeping the run ${run.workoutId} without its track: ${e.message}`);
        track = [];
      } else if (isIn(e.field, 'run.steps') || isIn(e.field, 'run.planned')) {
        console.warn(`Keeping the run ${run.workoutId} without its steps: ${e.message}`);
        extras = {};
      } else if (isIn(e.field, 'run.ascentM') || isIn(e.field, 'run.descentM')) {
        console.warn(`Keeping the run ${run.workoutId} without its climbing: ${e.message}`);
        climb = {};
      } else {
        console.warn(`Keeping no record of the run ${run.workoutId}: ${e.message}`);
        return undefined;
      }
    }
  }
  throw new ImportInvariantError(`The record of ${run.workoutId} stayed invalid`);
}

const workoutRoute = (sessionId: string, date: IsoDate) =>
  toHash({ name: 'workout', id: sessionId }, date);

type Key = keyof Chain;

// Logs the finished runs the watch found, refreshes Watch efforts and picks a notice per session.
// A run is logged in the plan of the chain that holds its planned session. Saves nothing: the
// caller saves the result before it acknowledges the handled runs. In record-only mode every run
// is recorded and none is logged. A found run whose record is already stored (a restore on a new
// phone) is acknowledged without a record or notice unless the pass logs it from a sent workout.
export async function importPass(
  deps: Deps,
  start: Chain,
  ids: ChainIds,
  today: IsoDate,
  options: { recordOnly?: boolean; storedIds?: ReadonlySet<string> } = {},
): Promise<PassResult> {
  const { sent, readable } = readSent(deps.storage);
  if (!readable) {
    console.warn(
      'The record of workouts sent to the watch is unreadable; runs wait for a later pass',
    );
  }
  const stored = loadImportState(deps.storage);
  let fromWatch = [...stored.fromWatch];
  const treadmill = [...stored.treadmill];
  const plans: Chain = { ...start };
  const planOf = (key: Key): Plan => {
    const held = plans[key];
    if (held === undefined) throw new ImportInvariantError(`No ${key} plan in the import`);
    return held;
  };
  // The current plan's sessions after its chain end give way to the follower, as on the watch
  const end = start.next && chainEnd(start.current, start.next);
  const holderOf = (planned: string): Key | undefined => {
    const session = runByPlannedId(plans.current, planned);
    if (session !== undefined && (end === undefined || session.date <= end)) return 'current';
    return plans.next && runByPlannedId(plans.next, planned) ? 'next' : undefined;
  };
  const moved: PassResult['moved'] = [];
  const handledWorkoutIds: string[] = [];
  const handledPlanIds = new Set<string>();
  const records: RunRecord[] = [];
  // Reports whether a record was made
  const record = (run: NativeFoundRun, date: IsoDate, planned?: RunPlanned) => {
    const made = recordOf(run, date, planned);
    if (made !== undefined) records.push(made);
    return made !== undefined;
  };
  const imported: { key: Key; sessionId: string; date: IsoDate }[] = [];
  const newTreadmill: { key: Key; sessionId: string; date: IsoDate }[] = [];
  // Runs the pass could not log, by workout id, with the day they were run
  const unlogged: { workoutId: string; date: IsoDate }[] = [];
  // Sessions logged or re-logged in this pass, in order
  const logged: string[] = [];
  let waiting = false;

  const recordOnly = options.recordOnly === true;
  const storedIds = options.storedIds ?? new Set<string>();
  const { runs, failed, unreadable } = await deps.plugin.foundRuns();
  // Recorded without a plan, so the run is not lost; only logging it is given up
  for (const found of unreadable) {
    const run = normalised({ ...found, steps: [] });
    handledWorkoutIds.push(run.workoutId);
    if (storedIds.has(run.workoutId)) continue;
    console.warn(`Not logging the workout ${run.workoutId}: its plan stayed unreadable`);
    const ended = Date.parse(run.end);
    const date = Number.isNaN(ended) ? today : localToday(new Date(ended));
    if (!Number.isNaN(ended)) record(run, date);
    if (!recordOnly) unlogged.push({ workoutId: run.workoutId, date });
  }
  for (const found of runs) {
    const run = normalised(found);
    const hasEnd = isInstant(run.end);
    const entry = run.planId === undefined ? undefined : sent[run.planId];
    // Logged from a sent workout, or held until the sent record can be read
    const logs = run.planId !== undefined && !recordOnly && (entry !== undefined || !readable);
    if (storedIds.has(run.workoutId) && (!logs || !hasEnd)) {
      handledWorkoutIds.push(run.workoutId);
      continue;
    }
    if (!hasEnd) {
      console.warn(`Skipping the run ${run.workoutId}: its end is not a date`);
      handledWorkoutIds.push(run.workoutId);
      if (run.planId !== undefined && !recordOnly) {
        unlogged.push({ workoutId: run.workoutId, date: today });
      }
      continue;
    }
    const date = localToday(new Date(run.end));
    // A run started in the Workout app has no planned session to log
    if (run.planId === undefined || recordOnly) {
      handledWorkoutIds.push(run.workoutId);
      record(run, date);
      continue;
    }
    if (entry === undefined) {
      // Without the record the run may still match a sent workout: keep it for a later pass
      if (!readable) {
        waiting = true;
        continue;
      }
      console.warn(`No sent workout for the run ${run.workoutId} (plan id ${run.planId})`);
      handledWorkoutIds.push(run.workoutId);
      unlogged.push({ workoutId: run.workoutId, date });
      record(run, date);
      continue;
    }
    handledWorkoutIds.push(run.workoutId);
    for (const [planId, other] of Object.entries(sent)) {
      if (other.plannedId === entry.plannedId) handledPlanIds.add(planId);
    }
    const key = holderOf(entry.plannedId);
    // No plan of the chain holds the session any more
    if (key === undefined) {
      unlogged.push({ workoutId: run.workoutId, date });
      record(run, date);
      continue;
    }
    let plan = planOf(key);
    let result: RunImport;
    try {
      result = importRun(
        plan,
        { plannedId: entry.plannedId, workout: entry.workout },
        {
          runId: run.workoutId,
          date,
          steps: run.steps,
          ...(run.effort !== undefined && { effort: run.effort }),
        },
        today,
      );
    } catch (e) {
      if (!(e instanceof InvalidRequestError)) throw e;
      // Acked anyway, so data the engine rejects cannot stop every later pass
      console.warn(`Skipping the run ${run.workoutId}: ${e.message}`);
      unlogged.push({ workoutId: run.workoutId, date });
      record(run, date);
      continue;
    }
    if (result.kind === 'skipped' && result.reason === 'gone') {
      unlogged.push({ workoutId: run.workoutId, date });
      record(run, date);
    }
    if (result.kind === 'skipped' && result.reason === 'alreadyLogged') {
      const session = runByPlannedId(plan, entry.plannedId);
      if (session === undefined) {
        throw new ImportInvariantError(`No run ${entry.plannedId} for an already logged run`);
      }
      const log = logFor(plan, session.id);
      const kept = record(run, date, snapshot(plan, session, log));
      // A log written by hand, or before records, gets its run so the run can be opened
      if (kept && log?.status === 'done' && log.runId === undefined) {
        try {
          plan = logSession(
            plan,
            { ...log, runId: run.workoutId },
            log.date > today ? log.date : today,
          );
        } catch (e) {
          if (!(e instanceof InvalidRequestError)) throw e;
          console.warn(
            `Leaving the log of ${session.id} unlinked from ${run.workoutId}: ${e.message}`,
          );
        }
      }
    }
    if (result.kind === 'logged') {
      const { sessionId } = result;
      plan = result.plan;
      // A log carries a run id only when the run's record is kept
      if (!record(run, date, snapshot(plan, runAt(plan, sessionId), logOf(plan, sessionId)))) {
        plan = unlinkRun(plan, run.workoutId);
      }
      if (result.movedFrom !== undefined && key === 'current') moved.push({ sessionId });
      const planned = plannedId(runAt(plan, sessionId));
      fromWatch = fromWatch.filter((f) => f.plannedId !== planned);
      fromWatch.push({
        plannedId: planned,
        workoutId: run.workoutId,
        date,
        entry: logOf(plan, sessionId),
      });
      imported.push({ key, sessionId, date });
      logged.push(sessionId);
    } else if (result.kind === 'treadmill') {
      const session = runAt(plan, result.sessionId);
      // The speeds come later, when the runner enters them
      record(run, date, { ...snapshot(plan, session, undefined), where: 'treadmill' });
      const planned = plannedId(session);
      const planId = ids[key];
      if (planId === undefined) throw new ImportInvariantError(`No id of the ${key} plan`);
      if (!treadmill.some((t) => t.planId === planId && t.plannedId === planned)) {
        treadmill.push({
          planId,
          plannedId: planned,
          date: result.date,
          workoutId: run.workoutId,
          ...(run.effort !== undefined && { effort: run.effort }),
        });
        newTreadmill.push({ key, sessionId: result.sessionId, date: result.date });
      }
    }
    plans[key] = plan;
  }

  const treadmillIds = treadmill.flatMap((t) => (t.workoutId === undefined ? [] : [t.workoutId]));
  const workoutIds = [...fromWatch.map((f) => f.workoutId), ...treadmillIds];
  // Record-only mode changes no log
  if (workoutIds.length > 0 && !recordOnly) {
    const { efforts } = await deps.plugin.efforts({ workoutIds });
    const ratingOf = (workoutId: string | undefined) =>
      effortOf(efforts.find((e) => e.workoutId === workoutId)?.effort);
    for (const [i, item] of treadmill.entries()) {
      const rating = ratingOf(item.workoutId);
      if (rating !== undefined) treadmill[i] = { ...item, effort: rating };
    }
    fromWatch = fromWatch.flatMap((item) => {
      const key = holderOf(item.plannedId);
      if (key === undefined) return [];
      const plan = planOf(key);
      const session = runByPlannedId(plan, item.plannedId);
      const log = session && logFor(plan, session.id);
      // The runner changed or removed the log the import wrote: the Watch no longer owns it.
      // Undo of the import's move re-dates the log without changing it.
      const unchanged =
        log !== undefined &&
        deepEqual({ ...log, sessionId: item.entry.sessionId, date: item.entry.date }, item.entry);
      if (session === undefined || log === undefined || !unchanged) return [];
      const rating = ratingOf(item.workoutId);
      if (rating === undefined || rating === log.effort) return [item];
      try {
        // Undo can leave the log of a run done early on its later planned day
        plans[key] = logSession(
          plan,
          { ...log, effort: rating },
          log.date > today ? log.date : today,
        );
      } catch (e) {
        if (!(e instanceof InvalidRequestError)) throw e;
        console.warn(`Ignoring the watch effort of ${item.workoutId}: ${e.message}`);
        return [item];
      }
      logged.push(session.id);
      return [{ ...item, entry: logOf(planOf(key), session.id) }];
    });
  }

  const notices = new Map<string, Notice>();
  const notice = (sessionId: string, title: string, body: string, route: string) =>
    notices.set(sessionId, { id: `run-${sessionId}`, title, body, route });
  for (const { key, sessionId, date } of imported) {
    const plan = planOf(key);
    const session = runAt(plan, sessionId);
    if (countsForPaceCheck(session) && logFor(plan, sessionId)?.effort === undefined) {
      notice(
        sessionId,
        'How did it feel?',
        `Add the effort for ${session.name}.`,
        workoutRoute(sessionId, date),
      );
    }
  }
  for (const { key, sessionId, date } of newTreadmill) {
    notice(
      sessionId,
      'Log your treadmill run',
      `Add the speeds you ran for ${runAt(planOf(key), sessionId).name}.`,
      workoutRoute(sessionId, date),
    );
  }
  for (const { workoutId, date } of unlogged) {
    notices.set(`unlogged-${workoutId}`, {
      id: `unlogged-${workoutId}`,
      title: "Couldn't log your run",
      body: "openRun couldn't fit it into your plan. Log it by hand.",
      route: toHash({ name: 'plan' }, date),
    });
  }
  const before = paceCheck(start.current, today)?.suggestion;
  const after = paceCheck(plans.current, today)?.suggestion;
  const last = logged.at(-1);
  if (last !== undefined && after !== undefined && after.direction !== before?.direction) {
    notice(
      last,
      'New pace suggestion',
      `Your recent runs suggest ${after.direction === 'up' ? 'faster' : 'slower'} paces. Have a look.`,
      toHash({ name: 'today' }, today),
    );
  }

  return {
    plan: plans.current,
    ...(plans.next !== start.next && { next: plans.next }),
    moved,
    notices: [...notices.values()],
    handledWorkoutIds,
    handledPlanIds: [...handledPlanIds],
    records,
    waiting,
    failed,
    // Items of other plans stay, so a follower's are kept until it is current
    state: pruneImportState({ fromWatch, treadmill }, plans.current, ids.current, today),
  };
}
