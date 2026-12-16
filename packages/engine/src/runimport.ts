import { InvalidRequestError } from './errors.js';
import { countsForPaceCheck, logFor, logSession, runById, runByPlannedId } from './log.js';
import { deepEqual, moveSession, relocated } from './operations.js';
import { matchRecording } from './recording.js';
import type { FoundRun, IsoDate, Plan, RunImport, SentWorkout, SessionLog } from './types.js';
import { watchWorkout } from './watch.js';

// Decides what to log for a finished run of the workout sent to the watch
export function importRun(plan: Plan, sent: SentWorkout, run: FoundRun, today: IsoDate): RunImport {
  const session = runByPlannedId(plan, sent.plannedId);
  if (!session) return { kind: 'skipped', reason: 'gone' };
  if (logFor(plan, session.id)) return { kind: 'skipped', reason: 'alreadyLogged' };
  if (sent.workout.location === 'indoor')
    return { kind: 'treadmill', sessionId: session.id, date: run.date };

  // Neither a move (the id and date) nor the unit it was sent in changes what the runner ran
  const { sessionId: sentId, date: sentDate } = sent.workout;
  const changed = !(['km', 'mi'] as const).some((unit) =>
    deepEqual(
      { ...watchWorkout(session, 'outdoor', unit), sessionId: sentId, date: sentDate },
      sent.workout,
    ),
  );
  let target = plan;
  let id = session.id;
  let movedFrom: { sessionId: string; date: IsoDate } | undefined;
  let date = run.date;
  if (run.date !== session.date) {
    try {
      target = moveSession(plan, session.id, run.date).proposed;
      id = relocated(session, run.date).id;
      movedFrom = { sessionId: session.id, date: session.date };
    } catch (e) {
      if (!(e instanceof InvalidRequestError)) throw e;
      // The day cannot take the session (another week, a race): the run still counts, on its day
      date = session.date;
    }
  }

  const moved = runById(target, id);
  const match =
    !changed && moved && countsForPaceCheck(moved)
      ? matchRecording(moved, { steps: run.steps })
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
    // A run done before its planned day is logged on that day, even when it is after today
    plan: logSession(target, entry, date > today ? date : today),
    sessionId: id,
    ...(movedFrom !== undefined && { movedFrom }),
  };
}
