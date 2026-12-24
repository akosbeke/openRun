import { chainPart, cutPlanAt, isOpenEndedBase, plannedId, withCopies } from '@plansays/engine';
import type {
  ActivityRecord,
  IsoDate,
  Plan,
  RunSummary,
  Session,
  SessionLog,
} from '@plansays/engine';
import type { ArchivedPlan } from './archive.js';
import { linkedRunIds } from './document.js';
import type { TrainingDocument } from './document.js';
import { startTimeOf } from './startTimes.js';
import type { StartTime, StartTimes } from './startTimes.js';

export type PlannedTime =
  | { readonly kind: 'day'; readonly date: IsoDate }
  | {
      readonly kind: 'local';
      readonly date: IsoDate;
      readonly time: StartTime;
      readonly durationS: number;
    };

// ISO instants
export type ExactTime = { readonly kind: 'exact'; readonly start: string; readonly end: string };

export type CalendarEntry = {
  readonly id: string; // `${plan id}/${planned id}`; the same when the next plan becomes current
  readonly session: Session;
  readonly plan: Plan;
} & (
  | { readonly when: PlannedTime; readonly done?: never }
  | { readonly when: ExactTime; readonly done: { readonly distanceM?: number } }
);

// A recorded run is a race's when its distance is within this fraction of the race's
const RACE_DISTANCE_TOLERANCE = 0.1;

function durationS(session: Session): number {
  switch (session.kind) {
    case 'run':
      return session.estimatedDurationS;
    case 'race':
      return session.goalTimeS ?? session.targetTimeS;
    case 'tuneUp':
      return session.targetTimeS;
    case 'strength':
    case 'activity':
      return session.minutes * 60;
  }
}

function plannedTime(startTimes: StartTimes | undefined, session: Session): PlannedTime {
  const { date } = session;
  const time = startTimeOf({ startTimes }, session);
  return time === undefined
    ? { kind: 'day', date }
    : { kind: 'local', date, time, durationS: durationS(session) };
}

// The first item with the lowest value
const lowest = <T>(items: readonly T[], value: (item: T) => number): T | undefined =>
  items.reduce<T | undefined>(
    (best, item) => (best === undefined || value(item) < value(best) ? item : best),
    undefined,
  );

type RecordedItem = RunSummary | ActivityRecord;

// The first item of each key
function firstBy<K, T>(items: readonly T[], keyOf: (item: T) => K): ReadonlyMap<K, T> {
  const found = new Map<K, T>();
  for (const item of items) {
    const key = keyOf(item);
    if (!found.has(key)) found.set(key, item);
  }
  return found;
}

const activityKey = ({ date, type }: Pick<ActivityRecord, 'date' | 'type'>) => `${date} ${type}`;

// Looked up for every session of every plan, so not searched each time
type Records = {
  readonly runs: ReadonlyMap<string, RunSummary>; // by id
  readonly freeRuns: ReadonlyMap<IsoDate, readonly RunSummary[]>; // those no session is linked to
  readonly activities: ReadonlyMap<string, ActivityRecord>; // the longest, by activityKey
};

function recordsOf(doc: TrainingDocument): Records {
  const linked = withCopies(doc.runs, linkedRunIds(doc));
  const freeRuns = new Map<IsoDate, RunSummary[]>();
  for (const run of doc.runs) {
    if (linked.has(run.id)) continue;
    const sameDay = freeRuns.get(run.date);
    if (sameDay) sameDay.push(run);
    else freeRuns.set(run.date, [run]);
  }
  const longestFirst = [...doc.activities].sort((a, b) => b.durationS - a.durationS);
  return {
    runs: firstBy(doc.runs, (r) => r.id),
    freeRuns,
    activities: firstBy(longestFirst, activityKey),
  };
}

// What was recorded for a session
function recordOf(
  { runs, freeRuns, activities }: Records,
  session: Session,
  log: SessionLog | undefined,
): RecordedItem | undefined {
  switch (session.kind) {
    case 'run':
      return log?.runId === undefined ? undefined : runs.get(log.runId);
    case 'race':
    case 'tuneUp': {
      const off = (r: RunSummary) => Math.abs(r.distanceM - session.distanceM);
      const near = (freeRuns.get(session.date) ?? []).filter(
        (r) => off(r) <= session.distanceM * RACE_DISTANCE_TOLERANCE,
      );
      return lowest(near, off);
    }
    case 'activity':
      return activities.get(activityKey(session));
    case 'strength':
      return undefined;
  }
}

// A plan the runner left before its last day. A fallback base left for a new plan is archived as
// completed, without an end
const leftEarly = ({ outcome, plan, end }: ArchivedPlan): boolean =>
  outcome === 'abandoned' || (end === undefined && isOpenEndedBase(plan));

type Found = { readonly entry: CalendarEntry; readonly record?: RecordedItem };

// Plans archived together, as a restore does, can be listed in any order
const newestFirst = (a: ArchivedPlan, b: ArchivedPlan): number =>
  Date.parse(b.archivedAt) - Date.parse(a.archivedAt) ||
  Date.parse(b.plan.request.startDate) - Date.parse(a.plan.request.startDate);

export function calendarEntries(doc: TrainingDocument): readonly CalendarEntry[] {
  const { chain, pastPlans } = doc;
  const records = recordsOf(doc);
  const logs = new Map<Plan, ReadonlyMap<string, SessionLog>>();
  // As the engine's logFor, which searches the log each time
  const logOf = (plan: Plan, session: Session): SessionLog | undefined => {
    let bySession = logs.get(plan);
    if (bySession === undefined) {
      bySession = firstBy(plan.log ?? [], (l) => l.sessionId);
      logs.set(plan, bySession);
    }
    return bySession.get(session.id);
  };
  const statusOf = (plan: Plan, session: Session) => logOf(plan, session)?.status;

  // times: those of its sessions
  const foundIn = (id: string, plan: Plan | undefined, times = doc.startTimes): Found[] => {
    if (plan === undefined) return [];
    return plan.weeks.flatMap((w) =>
      w.sessions.flatMap((session): Found[] => {
        if (statusOf(plan, session) === 'skipped') return [];
        const entry = { id: `${id}/${plannedId(session)}`, session, plan };
        const record = recordOf(records, session, logOf(plan, session));
        if (record === undefined) {
          return [{ entry: { ...entry, when: plannedTime(times, session) } }];
        }
        const { start, end, distanceM } = record;
        const done = distanceM === undefined ? {} : { distanceM };
        return [{ entry: { ...entry, when: { kind: 'exact', start, end }, done }, record }];
      }),
    );
  };

  // Filled plan by plan, newest first: a restored backup can leave two versions of one plan, and
  // the newer one shows what both hold
  const claimed = new Set<RecordedItem>();
  const doneIds = new Set<string>();
  let firstStart: IsoDate | undefined; // of the plans filled so far
  const byPlan: CalendarEntry[][] = [];
  const isDone = ({ entry, record }: Found): boolean =>
    record !== undefined || statusOf(entry.plan, entry.session) === 'done';

  const add = (plan: Plan, found: readonly Found[], keep: (f: Found) => boolean): void => {
    const kept = found.filter((f) => (f.record === undefined || !claimed.has(f.record)) && keep(f));
    byPlan.push(kept.map((f) => f.entry));
    for (const { record } of kept) if (record !== undefined) claimed.add(record);
    for (const f of found.filter(isDone)) doneIds.add(plannedId(f.entry.session));
    const { startDate } = plan.request;
    if (firstStart === undefined || startDate < firstStart) firstStart = startDate;
  };

  const addPast = (past: ArchivedPlan): void => {
    const { id, plan, end, archivedAt } = past;
    const early = leftEarly(past);
    // In UTC, as the document holds no time zone: it can be a day off the runner's own
    const archiveDay = archivedAt.slice(0, 10);
    add(plan, foundIn(id, end === undefined ? plan : cutPlanAt(plan, end)), ({ entry, record }) => {
      const { session } = entry;
      if (statusOf(plan, session) === 'done') {
        return record !== undefined || !doneIds.has(plannedId(session));
      }
      // A race or an activity from before the runner left the plan
      if (record && (!early || Date.parse(record.start) <= Date.parse(archivedAt))) return true;
      if (early && session.date > archiveDay) return false;
      return firstStart === undefined || session.date < firstStart;
    });
  };

  if (chain) {
    const { current, currentId, next } = chain;
    // Its sessions can have the ids of current ones, and get no times before it is current
    if (next) add(next.plan, foundIn(next.id, next.plan, {}), () => true);
    add(current.plan, foundIn(currentId, chainPart(current.plan, next?.plan)), () => true);
  }
  // A plan can be archived already while the stored chain still holds it
  const live = [chain?.currentId, chain?.next?.id];
  const past = pastPlans.filter((p) => !live.includes(p.id));
  for (const p of past.sort(newestFirst)) addPast(p);

  const entries = byPlan.reverse().flat();
  // A recorded run wins over a log by hand of the same session, also a newer plan's
  const recorded = new Set(
    entries.filter((e) => e.done !== undefined).map((e) => plannedId(e.session)),
  );
  return entries
    .filter(
      ({ plan, session, done }) =>
        done !== undefined ||
        statusOf(plan, session) !== 'done' ||
        !recorded.has(plannedId(session)),
    )
    .sort((a, b) => a.session.date.localeCompare(b.session.date));
}

// The iPhone refuses a longer entry, and with it the whole list
const LONGEST_S = 48 * 60 * 60;
const clamp = (n: number, min: number, max: number): number => Math.min(Math.max(n, min), max);

// The time as a calendar takes it. The iPhone also refuses a fraction of a second, an end before the
// start, and some forms of an instant that a run can have, such as T24:00:00Z
export function boundedTime(when: CalendarEntry['when']): CalendarEntry['when'] {
  switch (when.kind) {
    case 'day':
      return when;
    case 'local':
      return { ...when, durationS: clamp(Math.round(when.durationS), 1, LONGEST_S) };
    case 'exact': {
      const start = Date.parse(when.start);
      const end = clamp(Date.parse(when.end), start, start + LONGEST_S * 1000);
      return {
        kind: 'exact',
        start: new Date(start).toISOString(),
        end: new Date(end).toISOString(),
      };
    }
  }
}
