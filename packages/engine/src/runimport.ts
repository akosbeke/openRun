import { weekOn } from './acrossweeks.js';
import { seaLevel } from './conditions.js';
import { InvalidRequestError } from './errors.js';
import {
  countsForPaceCheck,
  doneDays,
  logFor,
  logSession,
  runById,
  runByPlannedId,
} from './log.js';
import { deepEqual, moveSession, relocated, sameWorkout } from './operations.js';
import { matchRecording } from './recording.js';
import type {
  FoundRun,
  IsoDate,
  MovedFrom,
  Plan,
  RunImport,
  RunSession,
  SentWorkout,
  SessionLog,
} from './types.js';
import { watchWorkout } from './watch.js';

// Moves the session to the day it was run. waiting: ids of sessions done on a treadmill whose speeds
// are still to be typed; they stay on their day, as a logged session does. until: as in moveSession
export function onRunDay(
  plan: Plan,
  session: RunSession,
  runDate: IsoDate,
  waiting: readonly string[],
  until?: IsoDate,
): { readonly plan: Plan; readonly session: RunSession; readonly movedFrom?: MovedFrom } {
  if (runDate === session.date || doneDays(plan, waiting).has(runDate)) return { plan, session };
  // Runs swap within a week only: across weeks the runner has to ask for it
  const week = weekOn(plan, runDate);
  const hasRun = week?.sessions.some((s) => s.kind === 'run' && s.date === runDate);
  if (hasRun && week !== weekOn(plan, session.date)) return { plan, session };
  let target: Plan;
  try {
    target = moveSession(plan, session.id, runDate, until, { recorded: true }).proposed;
  } catch (e) {
    if (!(e instanceof InvalidRequestError)) throw e;
    // The day cannot take the session (a race, a tune-up, out of range): the run still counts, on
    // the session's day
    return { plan, session };
  }
  const moved = runById(target, relocated(session, runDate).id);
  if (!moved) throw new Error(`run ${session.id} is gone from its own move`);
  // Its week can plan another workout for that day by now, which is not the one that was run
  if (!sameWorkout(seaLevel(moved), seaLevel(session))) return { plan, session };
  return { plan: target, session: moved, movedFrom: { sessionId: session.id, date: session.date } };
}

// A run done before its planned day is logged on that day, even when it is after today
export const logDay = (date: IsoDate, today: IsoDate): IsoDate => (date > today ? date : today);

// Decides what to log for a finished run of the workout sent to the watch. waiting, until: as in
// onRunDay
export function importRun(
  plan: Plan,
  sent: SentWorkout,
  run: FoundRun,
  today: IsoDate,
  waiting: readonly string[] = [],
  until?: IsoDate,
): RunImport {
  const session = runByPlannedId(plan, sent.plannedId);
  if (!session) return { kind: 'skipped', reason: 'gone' };
  if (logFor(plan, session.id)) return { kind: 'skipped', reason: 'alreadyLogged' };
  if (sent.workout.location === 'indoor')
    return { kind: 'treadmill', sessionId: session.id, date: run.date };

  // Neither a move (the id and date) nor the unit it was sent in changes what the runner ran. A field
  // added to WatchWorkout later must be left out here when the sent workout lacks it, or every run
  // sent before the update counts as changed
  const { sessionId: sentId, date: sentDate } = sent.workout;
  const changed = !(['km', 'mi'] as const).some((unit) =>
    deepEqual(
      { ...watchWorkout(session, 'outdoor', unit), sessionId: sentId, date: sentDate },
      sent.workout,
    ),
  );
  const placed = onRunDay(plan, session, run.date, waiting, until);
  const { id, date } = placed.session;
  const match =
    !changed && countsForPaceCheck(placed.session)
      ? matchRecording(placed.session, { steps: run.steps })
      : undefined;
  const entry: SessionLog = {
    sessionId: id,
    date,
    status: 'done',
    where: 'outdoors',
    runId: run.runId,
    ...(run.effort !== undefined && { effort: run.effort }),
    ...(match && 'repKph' in match && { repKph: match.repKph }),
  };
  return {
    kind: 'logged',
    plan: logSession(placed.plan, entry, logDay(date, today)),
    sessionId: id,
    ...(placed.movedFrom && { movedFrom: placed.movedFrom }),
  };
}
