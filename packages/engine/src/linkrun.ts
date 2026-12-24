import { withConditions } from './conditions.js';
import { mondayOf } from './dates.js';
import { InvalidRequestError } from './errors.js';
import { countsForPaceCheck, logFor, logSession, pruneLog, runById, unlinkRun } from './log.js';
import { inMoveRange, isoDate } from './operations.js';
import type { Problem } from './problem.js';
import { matchRecording } from './recording.js';
import { logDay, onRunDay } from './runimport.js';
import type { IsoDate, Plan, RunLink, RunSession, RunSummary, TreadmillEntry } from './types.js';

function fail(field: string, message: string, problem?: Problem): never {
  throw new InvalidRequestError(field, message, problem);
}

const sameWeek = (a: IsoDate, b: IsoDate): boolean => mondayOf(a) === mondayOf(b);

// A plan can start mid-week: a run from earlier in that week can be linked too, though no session
// can move to its day
const inLinkRange = (plan: Plan, session: RunSession, runDate: IsoDate): boolean =>
  sameWeek(session.date, runDate) || inMoveRange(plan, session, runDate);

const isLinked = (plan: Plan, runId: string): boolean =>
  plan.log?.some((l) => l.runId === runId) ?? false;

// An open session, or one logged as done without a run
function takesRun(plan: Plan, sessionId: string): boolean {
  const log = logFor(plan, sessionId);
  return !log || (log.status === 'done' && log.runId === undefined);
}

// The same day, then the same week, then the weeks around it, each by date
function nearestFirst(day: IsoDate) {
  const rank = (date: IsoDate): number => (date === day ? 0 : sameWeek(date, day) ? 1 : 2);
  return (a: { readonly date: IsoDate }, b: { readonly date: IsoDate }): number =>
    rank(a.date) - rank(b.date) || a.date.localeCompare(b.date);
}

// waiting: ids of sessions whose run still needs its treadmill speeds; until: as in moveSession
export function linkableSessions(
  plan: Plan,
  runDate: IsoDate,
  waiting: readonly string[],
  until?: IsoDate,
): RunSession[] {
  return plan.weeks
    .flatMap((w) => w.sessions)
    .filter((s): s is RunSession => s.kind === 'run')
    .filter((s) => until === undefined || s.date <= until)
    .filter((s) => inLinkRange(plan, s, runDate) && !waiting.includes(s.id) && takesRun(plan, s.id))
    .sort(nearestFirst(runDate));
}

export function linkableRuns(
  plan: Plan,
  session: RunSession,
  runs: readonly RunSummary[],
  takenRunIds: ReadonlySet<string>,
): RunSummary[] {
  if (!takesRun(plan, session.id)) return [];
  return runs
    .filter(
      (r) => inLinkRange(plan, session, r.date) && !takenRunIds.has(r.id) && !isLinked(plan, r.id),
    )
    .sort(nearestFirst(session.date));
}

// For a session without a log: one logged by hand only gets the run attached
export const needsSpeeds = (session: RunSession, run: Pick<RunSummary, 'location'>): boolean =>
  run.location === 'indoor' && countsForPaceCheck(session);

// waiting, until: as in linkableSessions
export function linkRun(
  plan: Plan,
  sessionId: string,
  run: Pick<RunSummary, 'id' | 'date' | 'location' | 'effort' | 'steps'>,
  today: IsoDate,
  treadmill?: TreadmillEntry,
  waiting: readonly string[] = [],
  until?: IsoDate,
): RunLink {
  isoDate(today, 'today');
  const session = runById(plan, sessionId);
  if (!session) fail('sessionId', 'is not a run of the plan', { code: 'link-not-a-run' });
  if (!takesRun(plan, sessionId))
    fail('sessionId', 'is skipped or already has a recorded run', { code: 'link-session-taken' });
  if (isLinked(plan, run.id))
    fail('run.id', 'is already linked to a session', { code: 'link-run-taken' });
  if (!inLinkRange(plan, session, isoDate(run.date, 'run.date', 'run')))
    fail('run.date', 'must be in the week of the session, the one before or the one after', {
      code: 'link-other-week',
    });

  const log = logFor(plan, sessionId);
  const asksSpeeds = !log && needsSpeeds(session, run);
  if (asksSpeeds && !treadmill)
    fail('treadmill', 'is required for a treadmill run with paced reps', {
      code: 'link-speeds-missing',
    });
  if (!asksSpeeds && treadmill)
    fail('treadmill', 'is only for an open session with paced reps run on a treadmill', {
      code: 'link-speeds-not-asked',
    });

  if (log) {
    const attached = { ...log, runId: run.id, runAttached: true } as const;
    return { plan: logSession(plan, attached, logDay(log.date, today)), sessionId };
  }

  const indoor = run.location === 'indoor';
  const moved = onRunDay(plan, session, run.date, waiting, until);
  // Heat or altitude can add or take away the paces with the day; the speeds typed are for the
  // session as it was shown, so it then stays on its own day
  const placed =
    indoor && countsForPaceCheck(moved.session) !== asksSpeeds ? { plan, session } : moved;
  const match =
    !indoor && run.steps && countsForPaceCheck(placed.session)
      ? matchRecording(placed.session, { steps: run.steps })
      : undefined;
  const effort = treadmill?.effort ?? run.effort;
  const repKph = treadmill?.repKph ?? (match && 'repKph' in match ? match.repKph : undefined);
  const linked = logSession(
    placed.plan,
    {
      sessionId: placed.session.id,
      date: placed.session.date,
      status: 'done',
      where: indoor ? 'treadmill' : 'outdoors',
      runId: run.id,
      ...(effort !== undefined && { effort }),
      ...(repKph !== undefined && { repKph }),
      ...(treadmill?.repUnit !== undefined && { repUnit: treadmill.repUnit }),
    },
    logDay(placed.session.date, today),
  );
  return {
    plan: linked,
    sessionId: placed.session.id,
    ...('movedFrom' in placed && { movedFrom: placed.movedFrom }),
  };
}

// Opens the session again; a log made by hand stays, without the run
export function unlinkLog(plan: Plan, runId: string): Plan {
  const entry = plan.log?.find((l) => l.runId === runId);
  if (!entry) return plan;
  if (entry.runAttached) return unlinkRun(plan, runId);
  const log = plan.log?.filter((l) => l !== entry) ?? [];
  // An open run follows the heat and altitude records of its day, also ones made since the log
  return withConditions(pruneLog({ ...plan, log }));
}
