import {
  chainPart,
  cutPlanAt,
  isOpenEndedBase,
  logFor,
  plannedId,
  withCopies,
} from '@plansays/engine';
import type { ActivityRecord, IsoDate, Plan, RunSummary, Session } from '@plansays/engine';
import type { ArchivedPlan } from './archive.js';
import { linkedRunIds } from './document.js';
import type { TrainingDocument } from './document.js';
import { startTimeOf } from './startTimes.js';
import type { StartTime } from './startTimes.js';

export type EntryTime =
  | { readonly kind: 'day'; readonly date: IsoDate }
  | {
      readonly kind: 'local';
      readonly date: IsoDate;
      readonly time: StartTime;
      readonly durationS: number;
    }
  | { readonly kind: 'exact'; readonly start: string; readonly end: string }; // ISO instants

export type CalendarEntry = {
  readonly id: string; // `${plan id}/${planned id}`; the same when the next plan becomes current
  readonly session: Session;
  readonly plan: Plan;
  readonly when: EntryTime;
  readonly done?: { readonly distanceM?: number }; // present exactly with kind 'exact'
};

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

function plannedTime(doc: TrainingDocument, session: Session): EntryTime {
  const { date } = session;
  const time = startTimeOf(doc, session);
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

// What was recorded for a session. freeRuns: the runs no session is linked to
function recordOf(
  doc: TrainingDocument,
  freeRuns: readonly RunSummary[],
  plan: Plan,
  session: Session,
): RunSummary | ActivityRecord | undefined {
  switch (session.kind) {
    case 'run': {
      const runId = logFor(plan, session.id)?.runId;
      return runId === undefined ? undefined : doc.runs.find((r) => r.id === runId);
    }
    case 'race':
    case 'tuneUp': {
      const off = (r: RunSummary) => Math.abs(r.distanceM - session.distanceM);
      const near = freeRuns.filter(
        (r) => r.date === session.date && off(r) <= session.distanceM * RACE_DISTANCE_TOLERANCE,
      );
      return lowest(near, off);
    }
    case 'activity':
      return lowest(
        doc.activities.filter((a) => a.date === session.date && a.type === session.type),
        (a) => -a.durationS,
      );
    case 'strength':
      return undefined;
  }
}

// A plan the runner left before its last day. A fallback base left for a new plan is archived as
// completed, without an end
const leftEarly = ({ outcome, plan, end }: ArchivedPlan): boolean =>
  outcome === 'abandoned' || (end === undefined && isOpenEndedBase(plan));

export function calendarEntries(doc: TrainingDocument): readonly CalendarEntry[] {
  const { chain, pastPlans, runs } = doc;
  const linked = withCopies(runs, linkedRunIds(doc));
  const freeRuns = runs.filter((r) => !linked.has(r.id));

  const entriesOf = (id: string, plan: Plan | undefined): CalendarEntry[] =>
    (plan?.weeks ?? []).flatMap((w) =>
      w.sessions.flatMap((session): CalendarEntry[] => {
        if (plan === undefined || logFor(plan, session.id)?.status === 'skipped') return [];
        const entry = { id: `${id}/${plannedId(session)}`, session, plan };
        const record = recordOf(doc, freeRuns, plan, session);
        if (record === undefined) return [{ ...entry, when: plannedTime(doc, session) }];
        const { start, end, distanceM } = record;
        const done = distanceM === undefined ? {} : { distanceM };
        return [{ ...entry, when: { kind: 'exact', start, end }, done }];
      }),
    );

  const pastEntries = (past: ArchivedPlan, laterStarts: readonly IsoDate[]): CalendarEntry[] => {
    const { id, plan, end, archivedAt } = past;
    const entries = entriesOf(id, end === undefined ? plan : cutPlanAt(plan, end));
    if (!leftEarly(past)) return entries;
    // In UTC, as the document holds no time zone: it can be a day off the runner's own
    const archiveDay = archivedAt.slice(0, 10);
    return entries.filter(({ session, done }) => {
      if (logFor(plan, session.id)?.status === 'done') return true;
      if (session.date > archiveDay) return false;
      return done !== undefined || laterStarts.every((start) => session.date < start);
    });
  };

  const live = chain
    ? [{ id: chain.currentId, plan: chain.current.plan }, ...(chain.next ? [chain.next] : [])]
    : [];
  // A plan can be archived already while the stored chain still holds it
  const past = pastPlans.filter((p) => !live.some(({ id }) => id === p.id));
  // Newest first, so the plans after one stand before it
  const older = past.map((p, i) =>
    pastEntries(
      p,
      [...past.slice(0, i), ...live].map(({ plan }) => plan.request.startDate),
    ),
  );

  return [
    ...older.reverse().flat(),
    ...(chain ? entriesOf(chain.currentId, chainPart(chain.current.plan, chain.next?.plan)) : []),
    ...(chain?.next ? entriesOf(chain.next.id, chain.next.plan) : []),
  ].sort((a, b) =>
    a.session.date < b.session.date ? -1 : a.session.date > b.session.date ? 1 : 0,
  );
}
