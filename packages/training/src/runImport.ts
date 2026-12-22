import {
  EFFORT_RANGE,
  HR_SAMPLE_RANGE,
  InvalidRequestError,
  MAX_SOURCE_LENGTH,
  chainEnd,
  checkRunRecord,
  daysBetween,
  deepEqual,
  importRun,
  isInstant,
  logFor,
  logSession,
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
  SentWorkout,
  SessionLog,
} from '@openrun/engine';
import type { ChainState } from './plan.js';
import { shapeBars } from './shape.js';

// How long a sent workout stays recorded, so a run started early can still be imported
export const IMPORT_KEEP_DAYS = 14;

// Plain copies of the shapes the phone reads from Health, so this package never needs the plugin
// t: moving seconds; d: metres so far; hr: average bpm over the 5 s before t
export type FoundTrackPoint = { t: number; d: number; hr?: number };
// name is the source's name, which for Apple sources is the device's name
export type FoundSource = { bundleId: string; name: string };
export type FoundRun = {
  readonly workoutId: string;
  // Absent for a run started in the Workout app
  readonly planId?: string;
  readonly start: string;
  readonly end: string;
  readonly indoor: boolean;
  readonly distanceM: number;
  readonly movingS: number;
  readonly elapsedS: number;
  readonly steps: readonly { durationS: number; distanceM: number }[];
  readonly effort?: number;
  readonly track: readonly FoundTrackPoint[];
  readonly source: FoundSource;
  readonly ascentM?: number;
  readonly descentM?: number;
};
export type HistoryRun = Omit<FoundRun, 'planId' | 'steps'>;

// A workout sent to the watch, keyed in the sent record by the plan id the watch knows
export type SentEntry = SentWorkout;

// Items name their session by planned id: a move or an undo hands a session's id to another run
export type ImportState = {
  // Imported logs whose effort the Watch rating still sets, while the log equals `entry`,
  // the entry the import last wrote, apart from its session id and date
  readonly fromWatch: readonly {
    plannedId: string;
    workoutId: string;
    date: IsoDate;
    entry: SessionLog;
  }[];
  // Treadmill runs waiting for the speeds the runner typed. planId is the archive id of the plan the
  // run is in, as the plan after it can have a session with the same planned id
  readonly treadmill: readonly {
    planId: string;
    plannedId: string;
    date: IsoDate;
    workoutId?: string;
    effort?: number;
  }[];
};

// What the phone reads before an import. date: the local day the run ended, or today when its end
// is not an instant
export type ImportInput = {
  readonly runs: readonly (FoundRun & { date: IsoDate })[];
  // Workouts whose plan stayed unreadable, recorded without a plan
  readonly unreadable: readonly (HistoryRun & { date: IsoDate })[];
  readonly sent: Readonly<Record<string, SentEntry>> | 'unreadable';
  // Records the runs without logging them in the plan
  readonly recordOnly: boolean;
  readonly fromWatch: ImportState['fromWatch'];
  readonly treadmill: ImportState['treadmill'];
  // Health's ratings of the found runs and of the fromWatch and treadmill workouts; empty when
  // recordOnly
  readonly efforts: readonly { workoutId: string; effort?: number }[];
  // The undo entry of a move the import makes in the current plan
  readonly moveEntryId: string;
};

type Key = 'current' | 'next';

export type ImportOutcome = {
  readonly kind: 'import';
  // Moves in the current plan; a move in the follower has no undo, as the follower has no history
  readonly moved: readonly { sessionId: string }[];
  readonly imported: readonly { key: Key; sessionId: string; date: IsoDate }[];
  readonly newTreadmill: readonly { key: Key; sessionId: string; date: IsoDate }[];
  // Runs the import could not log, by workout id, with the day they were run
  readonly unlogged: readonly { workoutId: string; date: IsoDate }[];
  // Sessions logged or re-logged, in order
  readonly logged: readonly string[];
  readonly handledWorkoutIds: readonly string[];
  readonly handledPlanIds: readonly string[];
  // At most one per acknowledged run, with its track; none when the core fields are invalid
  readonly records: readonly RunRecord[];
  // The sent record is unreadable and found runs were held back for it
  readonly waiting: boolean;
  // The import changed the follower in place
  readonly followerChanged: boolean;
  readonly state: ImportState;
  // Data the import dropped or could not use, for the phone's log
  readonly warnings: readonly string[];
};

// The import logged these sessions itself, so a missing one means its contract broke
export class ImportInvariantError extends Error {
  override readonly name = 'ImportInvariantError';
}

export function runAt(plan: Plan, id: string): RunSession {
  const session = plan.weeks.flatMap((w) => w.sessions).find((s) => s.id === id);
  if (session?.kind !== 'run') throw new ImportInvariantError(`No run ${id} after the import`);
  return session;
}

function logOf(plan: Plan, sessionId: string): SessionLog {
  const log = logFor(plan, sessionId);
  if (log === undefined) throw new ImportInvariantError(`No log for ${sessionId} after the import`);
  return log;
}

// The snapshot keeps the shape, so the run's row still shows it after the plan changes
export const snapshot = (
  plan: Plan,
  session: RunSession,
  log: SessionLog | undefined,
): RunPlanned => ({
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

type Warn = (message: string) => void;

// Fixes values the engine would reject so one bad field does not lose the run: the effort is
// rounded (half up) or dropped, and a heart rate outside the plausible range keeps the point
// without its heart rate.
function normalised<T extends HistoryRun>(run: T, warn: Warn): T {
  const { effort: rating, ...rest } = run;
  const effort = effortOf(rating);
  if (rating !== undefined && effort === undefined) {
    warn(`Dropping the effort ${rating} of the run ${run.workoutId}`);
  }
  const implausible = (p: FoundTrackPoint) => p.hr !== undefined && !inRange(p.hr, HR_SAMPLE_RANGE);
  const dropped = run.track.filter(implausible).length;
  if (dropped > 0) warn(`Dropping ${dropped} heart rates of the run ${run.workoutId}`);
  const track: readonly FoundTrackPoint[] = run.track.map((p) =>
    implausible(p) ? { t: p.t, d: p.d } : p,
  );
  return { ...rest, ...(effort !== undefined && { effort }), track } as T;
}

const isIn = (field: string, key: string) =>
  field === key || field.startsWith(`${key}[`) || field.startsWith(`${key}.`);

// The record with as much of the watch's data as the engine accepts: a record rejected for its
// track is kept without it, one rejected for its steps or snapshot without both, one rejected
// for its climbing without that. undefined, with a warning, when the core (id, times, distance)
// fails. The source keeps the app's label, never the Apple source name, which is the device's name.
export function recordOf(
  run: FoundRun | HistoryRun,
  date: IsoDate,
  warn: Warn,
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
        warn(`Keeping the run ${run.workoutId} without its track: ${e.message}`);
        track = [];
      } else if (isIn(e.field, 'run.steps') || isIn(e.field, 'run.planned')) {
        warn(`Keeping the run ${run.workoutId} without its steps: ${e.message}`);
        extras = {};
      } else if (isIn(e.field, 'run.ascentM') || isIn(e.field, 'run.descentM')) {
        warn(`Keeping the run ${run.workoutId} without its climbing: ${e.message}`);
        climb = {};
      } else {
        warn(`Keeping no record of the run ${run.workoutId}: ${e.message}`);
        return undefined;
      }
    }
  }
  throw new ImportInvariantError(`The record of ${run.workoutId} stayed invalid`);
}

// planId: the archive id of `plan`
export function pruneImportState(
  state: ImportState,
  plan: Plan,
  planId: string,
  today: IsoDate,
): ImportState {
  const recent = (item: { date: IsoDate }) => daysBetween(item.date, today) <= IMPORT_KEEP_DAYS;
  return {
    fromWatch: state.fromWatch.filter(recent),
    // An item whose session is gone stays: an undo can bring the session back
    treadmill: state.treadmill.filter((t) => {
      if (!recent(t)) return false;
      const session = t.planId === planId ? runByPlannedId(plan, t.plannedId) : undefined;
      return !(session && logFor(plan, session.id));
    }),
  };
}

// Only runs openRun holds a record for are acted on; their logs stay done without the link
export function applyDeletions(
  plan: Plan,
  runIds: readonly string[],
  deletedIds: readonly string[],
): { plan: Plan; removed: string[] } {
  const held = new Set(runIds);
  const removed = [...new Set(deletedIds)].filter((id) => held.has(id));
  return { plan: removed.reduce((p, id) => unlinkRun(p, id), plan), removed };
}

// The plan side of a run import: logs the finished runs the watch found and refreshes Watch
// efforts. A run is logged in the plan of the chain that holds its planned session. In record-only
// mode every run is recorded and none is logged. A found run whose record is already stored (a
// restore on a new phone) is acknowledged without a record unless the import logs it from a sent
// workout. Returns the plans as the import left them.
export function importRuns(
  chain: ChainState,
  input: ImportInput,
  today: IsoDate,
  storedIds: ReadonlySet<string>,
): { current: Plan; next?: Plan; outcome: ImportOutcome } {
  const readable = input.sent !== 'unreadable';
  const sent = input.sent === 'unreadable' ? {} : input.sent;
  const { recordOnly } = input;
  const ids = { current: chain.currentId, next: chain.next?.id };
  const start = { current: chain.current.plan, next: chain.next?.plan };
  // The plan ids the watch knows for each planned session
  const planIdsOf = new Map<string, string[]>();
  for (const [planId, { plannedId }] of Object.entries(sent)) {
    const held = planIdsOf.get(plannedId);
    if (held === undefined) planIdsOf.set(plannedId, [planId]);
    else held.push(planId);
  }
  let fromWatch = [...input.fromWatch];
  const treadmill = [...input.treadmill];
  const treadmillKey = (planId: string, plannedId: string) => JSON.stringify([planId, plannedId]);
  const waitingTreadmill = new Set(treadmill.map((t) => treadmillKey(t.planId, t.plannedId)));
  const plans = { ...start };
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
  const warnings: string[] = [];
  const warn: Warn = (message) => warnings.push(message);
  const moved: ImportOutcome['moved'][number][] = [];
  const handledWorkoutIds: string[] = [];
  const handledPlanIds = new Set<string>();
  const records: RunRecord[] = [];
  // Reports whether a record was made
  const record = (run: FoundRun | HistoryRun, date: IsoDate, planned?: RunPlanned) => {
    const made = recordOf(run, date, warn, planned);
    if (made !== undefined) records.push(made);
    return made !== undefined;
  };
  const imported: ImportOutcome['imported'][number][] = [];
  const newTreadmill: ImportOutcome['newTreadmill'][number][] = [];
  const unlogged: ImportOutcome['unlogged'][number][] = [];
  const logged: string[] = [];
  let waiting = false;

  // Recorded without a plan, so the run is not lost; only logging it is given up
  for (const found of input.unreadable) {
    const { date, ...run } = normalised(found, warn);
    handledWorkoutIds.push(run.workoutId);
    if (storedIds.has(run.workoutId)) continue;
    warn(`Not logging the workout ${run.workoutId}: its plan stayed unreadable`);
    if (!Number.isNaN(Date.parse(run.end))) record(run, date);
    if (!recordOnly) unlogged.push({ workoutId: run.workoutId, date });
  }
  for (const found of input.runs) {
    const { date, ...run } = normalised(found, warn);
    const hasEnd = isInstant(run.end);
    const entry = run.planId === undefined ? undefined : sent[run.planId];
    // Logged from a sent workout, or held until the sent record can be read
    const logs = run.planId !== undefined && !recordOnly && (entry !== undefined || !readable);
    if (storedIds.has(run.workoutId) && (!logs || !hasEnd)) {
      handledWorkoutIds.push(run.workoutId);
      continue;
    }
    if (!hasEnd) {
      warn(`Skipping the run ${run.workoutId}: its end is not a date`);
      handledWorkoutIds.push(run.workoutId);
      if (run.planId !== undefined && !recordOnly) {
        unlogged.push({ workoutId: run.workoutId, date });
      }
      continue;
    }
    // A run started in the Workout app has no planned session to log
    if (run.planId === undefined || recordOnly) {
      handledWorkoutIds.push(run.workoutId);
      record(run, date);
      continue;
    }
    if (entry === undefined) {
      // Without the record the run may still match a sent workout: keep it for a later import
      if (!readable) {
        waiting = true;
        continue;
      }
      warn(`No sent workout for the run ${run.workoutId} (plan id ${run.planId})`);
      handledWorkoutIds.push(run.workoutId);
      unlogged.push({ workoutId: run.workoutId, date });
      record(run, date);
      continue;
    }
    handledWorkoutIds.push(run.workoutId);
    for (const planId of planIdsOf.get(entry.plannedId) ?? []) handledPlanIds.add(planId);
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
      // Acked anyway, so data the engine rejects cannot stop every later import
      warn(`Skipping the run ${run.workoutId}: ${e.message}`);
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
            { ...log, runId: run.workoutId, runAttached: true },
            log.date > today ? log.date : today,
          );
        } catch (e) {
          if (!(e instanceof InvalidRequestError)) throw e;
          warn(`Leaving the log of ${session.id} unlinked from ${run.workoutId}: ${e.message}`);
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
      if (!waitingTreadmill.has(treadmillKey(planId, planned))) {
        waitingTreadmill.add(treadmillKey(planId, planned));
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
    // The first rating Health has for each workout
    const ratings = new Map<string, number | undefined>();
    for (const { workoutId, effort } of input.efforts) {
      if (!ratings.has(workoutId)) ratings.set(workoutId, effort);
    }
    const ratingOf = (workoutId: string | undefined) =>
      workoutId === undefined ? undefined : effortOf(ratings.get(workoutId));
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
        warn(`Ignoring the watch effort of ${item.workoutId}: ${e.message}`);
        return [item];
      }
      logged.push(session.id);
      return [{ ...item, entry: logOf(planOf(key), session.id) }];
    });
  }

  const followerChanged = plans.next !== start.next;
  return {
    current: plans.current,
    ...(followerChanged && plans.next && { next: plans.next }),
    outcome: {
      kind: 'import',
      moved,
      imported,
      newTreadmill,
      unlogged,
      logged,
      handledWorkoutIds,
      handledPlanIds: [...handledPlanIds],
      records,
      waiting,
      followerChanged,
      // Items of other plans stay, so a follower's are kept until it is current
      state: pruneImportState({ fromWatch, treadmill }, plans.current, ids.current, today),
      warnings,
    },
  };
}
