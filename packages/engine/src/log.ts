import { InvalidRequestError } from './errors.js';
import { getTemplate } from './library.js';
import { checkedInput, isoDate, plannedId } from './operations.js';
import type { Problem } from './problem.js';
import { EFFORT_RANGE, MAX_RUN_ID_LENGTH, PACE_CHECK_EXCLUDED } from './tables.js';
import type {
  ActivityDismissal,
  DistanceUnit,
  IsoDate,
  MissedDismissal,
  PaceDismissal,
  PacedRep,
  Plan,
  RunSession,
  SessionLog,
  SkipDismissal,
  SkipReason,
  Step,
} from './types.js';
import { kphPer, REP_KPH_RANGE } from './units.js';
import { array, date, int, num, object, oneOf } from './validate.js';

const ENTRY_FIELDS = [
  'sessionId',
  'date',
  'status',
  'skipReason',
  'where',
  'effort',
  'repKph',
  'repUnit',
  'runId',
  'runAttached',
];
const SKIP_REASONS: readonly SkipReason[] = ['ill', 'injured', 'noTime', 'tiredOrSore', 'other'];

function fail(field: string, message: string, problem?: Problem): never {
  throw new InvalidRequestError(field, message, problem);
}

const kph = (paceS: number): number => 3600 / paceS;

export function plannedSteps(session: RunSession): Step[] {
  const steps = [
    session.warmup,
    ...session.blocks.flatMap((b) => Array.from({ length: b.repeat }, () => b.steps).flat()),
    session.cooldown,
  ];
  return steps.filter((step) => step !== undefined);
}

export const stepPace = (step: Step): { fast: number; slow: number } | undefined =>
  step.kind === 'run' ? step.target.pace : undefined;

// The middle of the pace band, rounded to 0.1 km/h or mph
export function plannedKph(pace: { fast: number; slow: number }, unit: DistanceUnit): number {
  const sum = (kph(pace.slow) + kph(pace.fast)) / kphPer(unit);
  return (Math.round(sum * 5) / 10) * kphPer(unit);
}

const bandOf = (pace: { fast: number; slow: number }): PacedRep['band'] => ({
  minKph: kph(pace.slow),
  maxKph: kph(pace.fast),
});

export function pacedBands(session: RunSession): PacedRep['band'][] {
  return plannedSteps(session).flatMap((step) => {
    const pace = stepPace(step);
    return pace ? [bandOf(pace)] : [];
  });
}

export function pacedReps(session: RunSession, unit: DistanceUnit): PacedRep[] {
  return plannedSteps(session).flatMap((step): PacedRep[] => {
    const pace = stepPace(step);
    if (!pace) return [];
    return [{ goal: step.goal, band: bandOf(pace), plannedKph: plannedKph(pace, unit) }];
  });
}

export function countsForPaceCheck(session: RunSession): boolean {
  const { role } = getTemplate(session.templateId);
  return (
    (role === 'quality' || role === 'long') &&
    !PACE_CHECK_EXCLUDED.includes(session.templateId) &&
    pacedBands(session).length > 0
  );
}

// What a log of `session` must carry beyond its own fields. Outdoors, effort and rep speeds are
// optional. Otherwise effort is required, and rep speeds are required once `where` is set (the
// treadmill).
function needs(session: RunSession, entry: Pick<SessionLog, 'status' | 'where'>) {
  const counted = entry.status === 'done' && countsForPaceCheck(session);
  const reps = counted && entry.where !== undefined ? pacedBands(session).length : 0;
  const repsOptional = entry.where === 'outdoors';
  return {
    effort: counted && !repsOptional,
    reps,
    repsOptional,
  };
}

const fits = (session: RunSession, entry: SessionLog): boolean => {
  const given = entry.repKph?.length ?? 0;
  const need = needs(session, entry);
  return (
    (entry.effort !== undefined || !need.effort) &&
    (given === need.reps || (need.repsOptional && given === 0))
  );
};

const runsOf = (plan: Plan): RunSession[] =>
  plan.weeks.flatMap((w) => w.sessions.filter((s): s is RunSession => s.kind === 'run'));

// A move hands a session's id to the run it swaps with; the planned id stays with the run
export function runByPlannedId(plan: Plan, id: string): RunSession | undefined {
  return plan.weeks
    .flatMap((w) => w.sessions)
    .find((s): s is RunSession => s.kind === 'run' && plannedId(s) === id);
}

export function runById(plan: Plan, id: string): RunSession | undefined {
  for (const w of plan.weeks) {
    const s = w.sessions.find((x) => x.id === id);
    if (s) return s.kind === 'run' ? s : undefined;
  }
  return undefined;
}

function repKph(v: unknown, path: string, count: number, unit: DistanceUnit): number[] {
  if (Array.isArray(v) && v.length > count) {
    fail(path, `must have at most ${count} items`, {
      code: 'rep-speeds-too-many',
      params: { count },
    });
  }
  const values = array(v, path, count);
  if (values.length !== count)
    fail(path, `must have ${count} values, one per paced rep`, {
      code: 'rep-speeds-count',
      params: { count },
    });
  return values.map((x, i) => {
    const p = `${path}[${i}]`;
    const value = num(x, p, REP_KPH_RANGE.min, REP_KPH_RANGE.max, false, {
      code: 'rep-speed-range',
      params: { minKph: REP_KPH_RANGE.min, maxKph: REP_KPH_RANGE.max },
    });
    const tenths = (value / kphPer(unit)) * 10;
    if (Math.abs(tenths - Math.round(tenths)) > 1e-9) {
      fail(p, `must be a multiple of 0.1${unit === 'mi' ? ' mph' : ''}`, {
        code: 'rep-speed-step',
        params: { step: 0.1, unit },
      });
    }
    return value;
  });
}

// Every rule of an entry except the one about today
function validEntry(plan: Plan, v: unknown, path: string): SessionLog {
  const e = object(v, path, ENTRY_FIELDS);
  if (typeof e.sessionId !== 'string') fail(`${path}.sessionId`, 'must be a string');
  const sessionId = e.sessionId;
  const exists = plan.weeks.some((w) => w.sessions.some((s) => s.id === sessionId));
  if (!exists)
    fail(`${path}.sessionId`, 'is not a session of the plan', { code: 'log-session-gone' });
  const session = runById(plan, sessionId);
  if (!session) fail(`${path}.sessionId`, 'only a run can be logged');
  date(e.date, `${path}.date`, 'run');
  if (e.date !== session.date)
    fail(`${path}.date`, 'must be the date of the session', { code: 'log-other-date' });
  const status = oneOf(e.status, `${path}.status`, ['done', 'skipped'] as const);
  let skipReason: SkipReason | undefined;
  let where: SessionLog['where'];
  if (status === 'skipped') {
    if (e.skipReason === undefined) {
      const allowed = SKIP_REASONS.join(', ');
      fail(`${path}.skipReason`, `must be one of ${allowed}`, { code: 'skip-reason-missing' });
    }
    skipReason = oneOf(e.skipReason, `${path}.skipReason`, SKIP_REASONS);
    if (e.where !== undefined) fail(`${path}.where`, 'only a finished run has a place');
  } else {
    if (e.skipReason !== undefined) fail(`${path}.skipReason`, 'only a skipped run has a reason');
    if (e.where !== undefined)
      where = oneOf(e.where, `${path}.where`, ['treadmill', 'outdoors'] as const);
  }
  let runId: string | undefined;
  if (e.runId !== undefined) {
    if (status === 'skipped') fail(`${path}.runId`, 'only a finished run has a recorded run');
    if (typeof e.runId !== 'string' || e.runId.length < 1 || e.runId.length > MAX_RUN_ID_LENGTH)
      fail(`${path}.runId`, `must be a string of 1 to ${MAX_RUN_ID_LENGTH} characters`);
    runId = e.runId;
  }
  if (e.runAttached !== undefined && (e.runAttached !== true || runId === undefined))
    fail(`${path}.runAttached`, 'must be true, and only with a recorded run');
  if (
    status === 'done' &&
    e.repKph !== undefined &&
    where === undefined &&
    countsForPaceCheck(session)
  )
    fail(`${path}.where`, 'is required with rep speeds');
  const need = needs(session, { status, ...(where !== undefined && { where }) });
  if (e.effort === undefined && need.effort)
    fail(`${path}.effort`, 'is required for this run', { code: 'effort-missing' });
  const effort =
    e.effort === undefined
      ? undefined
      : int(e.effort, `${path}.effort`, EFFORT_RANGE.min, EFFORT_RANGE.max, {
          code: 'effort-range',
          params: EFFORT_RANGE,
        });
  if (e.repKph !== undefined && need.reps === 0) {
    fail(`${path}.repKph`, 'only a log of a pace-checked run has rep speeds', {
      code: 'rep-speeds-not-asked',
    });
  }
  if (e.repKph === undefined && need.reps > 0 && !need.repsOptional)
    fail(`${path}.repKph`, 'is required for this run', { code: 'rep-speeds-missing' });
  const repUnit =
    e.repUnit === undefined ? undefined : oneOf(e.repUnit, `${path}.repUnit`, ['mi'] as const);
  if (repUnit !== undefined && (e.repKph === undefined || where !== 'treadmill'))
    fail(`${path}.repUnit`, 'is only for speeds typed on a treadmill');
  const reps =
    e.repKph !== undefined
      ? repKph(e.repKph, `${path}.repKph`, need.reps, repUnit ?? 'km')
      : undefined;
  return {
    sessionId,
    date: session.date,
    status,
    ...(skipReason !== undefined && { skipReason }),
    ...(where !== undefined && { where }),
    ...(effort !== undefined && { effort }),
    ...(reps !== undefined && { repKph: reps }),
    ...(repUnit !== undefined && { repUnit }),
    ...(runId !== undefined && { runId }),
    ...(e.runAttached === true && { runAttached: true }),
  };
}

export const byDate = (a: SessionLog, b: SessionLog): number =>
  a.date.localeCompare(b.date) || a.sessionId.localeCompare(b.sessionId);

const DISMISSALS = [
  'paceDismissed',
  'skipDismissed',
  'missedDismissed',
  'activityDismissed',
] as const;
type Dismissals = (typeof DISMISSALS)[number];

// Sets the log and the dismissals, leaving out each one that is empty
function withLog(
  plan: Plan,
  log: readonly SessionLog[],
  {
    paceDismissed,
    skipDismissed,
    missedDismissed,
    activityDismissed,
  }: { [K in Dismissals]?: Plan[K] | undefined },
): Plan {
  const rest = Object.fromEntries(
    Object.entries(plan).filter(
      ([k]) => k !== 'log' && !(DISMISSALS as readonly string[]).includes(k),
    ),
  ) as Plan;
  return {
    ...rest,
    ...(log.length > 0 && { log }),
    ...(paceDismissed !== undefined && { paceDismissed }),
    ...(skipDismissed !== undefined && { skipDismissed }),
    ...(missedDismissed !== undefined && { missedDismissed }),
    ...(activityDismissed !== undefined && { activityDismissed }),
  };
}

export function logSession(plan: Plan, entry: SessionLog, today: IsoDate): Plan {
  checkedInput(plan);
  const day = isoDate(today, 'today');
  const logged = validEntry(plan, entry, 'entry');
  if (logged.date > day)
    fail('entry.date', 'must be today or earlier', { code: 'log-after-today' });
  const log = [...(plan.log ?? []).filter((l) => l.sessionId !== logged.sessionId), logged];
  return withLog(plan, log.sort(byDate), plan);
}

// Forgets which recorded run a log came from; the log stays
export function unlinkRun(plan: Plan, runId: string): Plan {
  if (!plan.log?.some((l) => l.runId === runId)) return plan;
  const log = plan.log.map((l) =>
    l.runId === runId
      ? (Object.fromEntries(
          Object.entries(l).filter(([k]) => k !== 'runId' && k !== 'runAttached'),
        ) as SessionLog)
      : l,
  );
  return { ...plan, log };
}

// The days with a logged run, or with a run of `waiting`: ids of runs that are done but not logged
// yet. A plan change leaves them as they are, as a log belongs to the run that was planned
export function doneDays(plan: Plan, waiting: readonly string[] = []): ReadonlySet<IsoDate> {
  return new Set([
    ...(plan.log ?? []).map((l) => l.date),
    ...waiting.flatMap((id) => runById(plan, id)?.date ?? []),
  ]);
}

export function logFor(plan: Plan, sessionId: string): SessionLog | undefined {
  return plan.log?.find((l) => l.sessionId === sessionId);
}

// Logged, or done on a treadmill and waiting for its speeds
export const isDone = (plan: Plan, id: string, waiting: readonly string[]): boolean =>
  waiting.includes(id) || logFor(plan, id) !== undefined;

// Drops the entries the plan's sessions no longer match, and a dismissal of a dropped entry;
// a missed-run dismissal is keyed by date and stays
export function pruneLog(plan: Plan): Plan {
  const log = (plan.log ?? []).filter((entry) => {
    const session = runById(plan, entry.sessionId);
    return session !== undefined && entry.date === session.date && fits(session, entry);
  });
  const logged = (d: { sessionId: string } | undefined) =>
    log.some((l) => l.sessionId === d?.sessionId);
  return withLog(plan, log, {
    ...(logged(plan.paceDismissed) && { paceDismissed: plan.paceDismissed }),
    ...(logged(plan.skipDismissed) && { skipDismissed: plan.skipDismissed }),
    missedDismissed: plan.missedDismissed,
    activityDismissed: plan.activityDismissed,
  });
}

export function carryLog(target: Plan, from: Plan): Plan {
  // A change made from the activity card dismisses it, over what the old plan had
  return pruneLog(
    withLog(target, from.log ?? [], {
      ...from,
      activityDismissed: target.activityDismissed ?? from.activityDismissed,
    }),
  );
}

// Carries each log of `from` to the session of `target` with the same planned id, on its date,
// as a move hands a session's id to the run it swaps with; drops the entries `target` rejects
export function carryLogByPlan(target: Plan, from: Plan): Plan {
  const byPlanned = new Map(runsOf(target).map((s) => [plannedId(s), s]));
  const fromRuns = new Map(runsOf(from).map((s) => [s.id, s]));
  const newIds = new Map<string, string>();
  const log = (from.log ?? []).flatMap((entry): SessionLog[] => {
    const source = fromRuns.get(entry.sessionId);
    const session = source && byPlanned.get(plannedId(source));
    if (!session) return [];
    try {
      // Every rule but today's: a run done before its planned day is logged on that day
      const carried = validEntry(
        target,
        { ...entry, sessionId: session.id, date: session.date },
        'entry',
      );
      newIds.set(entry.sessionId, session.id);
      return [carried];
    } catch (e) {
      if (!(e instanceof InvalidRequestError)) throw e;
      return [];
    }
  });
  const carried = <D extends { sessionId: string }>(d: D | undefined): D | undefined => {
    const sessionId = d && newIds.get(d.sessionId);
    return d && sessionId !== undefined ? { ...d, sessionId } : undefined;
  };
  return withLog(target, log.sort(byDate), {
    paceDismissed: carried(from.paceDismissed),
    skipDismissed: carried(from.skipDismissed),
    missedDismissed: from.missedDismissed,
    activityDismissed: from.activityDismissed,
  });
}

// Keeps the entries checkLog would accept, the first one per session; a log that is not an array
// counts as one unreadable entry
export function readableLog(plan: Plan): { plan: Plan; dropped: number } {
  const raw: unknown = plan.log;
  const entries: unknown[] = Array.isArray(raw) ? raw : [];
  const log: SessionLog[] = [];
  entries.forEach((entry, i) => {
    try {
      const read = validEntry(plan, entry, `log[${i}]`);
      if (!log.some((l) => l.sessionId === read.sessionId)) log.push(read);
    } catch (e) {
      if (!(e instanceof InvalidRequestError)) throw e;
    }
  });
  const ids = new Set(log.map((l) => l.sessionId));
  const readable = <D>(
    valid: (raw: unknown, ids: ReadonlySet<string>) => D | undefined,
    raw: unknown,
  ) => {
    try {
      return valid(raw, ids);
    } catch (e) {
      if (!(e instanceof InvalidRequestError)) throw e;
      return undefined;
    }
  };
  const dropped = Array.isArray(raw) ? entries.length - log.length : Number(raw !== undefined);
  const dismissals = {
    paceDismissed: readable(validDismissal, plan.paceDismissed),
    skipDismissed: readable(validSkipDismissal, plan.skipDismissed),
    missedDismissed: readable(validMissedDismissal, plan.missedDismissed),
    activityDismissed: readable(validActivityDismissal, plan.activityDismissed),
  };
  return { plan: withLog(plan, log, dismissals), dropped };
}

function validDismissal(raw: unknown, ids: ReadonlySet<string>): PaceDismissal | undefined {
  if (raw === undefined) return undefined;
  const d = object(raw, 'paceDismissed', ['sessionId', 'direction']);
  const sessionId = d.sessionId;
  if (typeof sessionId !== 'string' || !ids.has(sessionId)) {
    fail('paceDismissed.sessionId', 'must name a logged session');
  }
  return { sessionId, direction: oneOf(d.direction, 'paceDismissed.direction', ['up', 'down']) };
}

function validSkipDismissal(raw: unknown, ids: ReadonlySet<string>): SkipDismissal | undefined {
  if (raw === undefined) return undefined;
  const d = object(raw, 'skipDismissed', ['sessionId', 'reason']);
  const sessionId = d.sessionId;
  if (typeof sessionId !== 'string' || !ids.has(sessionId)) {
    fail('skipDismissed.sessionId', 'must name a logged session');
  }
  return { sessionId, reason: oneOf(d.reason, 'skipDismissed.reason', SKIP_REASONS) };
}

function validMissedDismissal(raw: unknown): MissedDismissal | undefined {
  if (raw === undefined) return undefined;
  const d = object(raw, 'missedDismissed', ['date']);
  date(d.date, 'missedDismissed.date');
  return { date: d.date as IsoDate };
}

// Names a run that may no longer exist or be unlogged, so only the shape is checked
function validActivityDismissal(raw: unknown): ActivityDismissal | undefined {
  if (raw === undefined) return undefined;
  const d = object(raw, 'activityDismissed', ['plannedId']);
  const id = d.plannedId;
  if (typeof id !== 'string' || id === '' || id.length > MAX_RUN_ID_LENGTH) {
    fail('activityDismissed.plannedId', `must be a text of 1-${MAX_RUN_ID_LENGTH} characters`);
  }
  return { plannedId: id };
}

export function checkLog(plan: Plan): void {
  const ids = new Set<string>();
  (plan.log ?? []).forEach((entry, i) => {
    validEntry(plan, entry, `log[${i}]`);
    if (ids.has(entry.sessionId)) fail(`log[${i}].sessionId`, 'is logged twice');
    ids.add(entry.sessionId);
  });
  validDismissal(plan.paceDismissed, ids);
  validSkipDismissal(plan.skipDismissed, ids);
  validMissedDismissal(plan.missedDismissed);
  validActivityDismissal(plan.activityDismissed);
}
