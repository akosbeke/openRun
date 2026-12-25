import { InvalidRequestError, logFor, plannedId, renamedSessions } from '@plansays/engine';
import type { IsoDate, Plan, Session } from '@plansays/engine';
import type { advance } from './chain.js';
import type { TrainingDocument } from './document.js';
import { chainOf } from './operation.js';
import type { Operation } from './operation.js';
import type { ChainState, PlanState } from './plan.js';

export type StartTime = string; // "HH:MM", 00:00 to 23:59
// By planned id, so a time stays with its session however the session moves
export type StartTimes = Readonly<Record<string, StartTime>>;

// Captures its date
export const PLANNED_ID = /^(\d{4}-\d{2}-\d{2})-(?:run|race|tuneUp|strength|activity)-\d+$/;

export const isStartTime = (v: unknown): v is StartTime =>
  typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

export const startTimeOf = (
  doc: { readonly startTimes?: StartTimes | undefined },
  session: Session,
): StartTime | undefined => {
  const { startTimes = {} } = doc;
  const id = plannedId(session);
  return Object.hasOwn(startTimes, id) ? startTimes[id] : undefined;
};

export const canSetStartTime = (plan: Plan, session: Session, today: IsoDate): boolean =>
  session.date >= today && logFor(plan, session.id) === undefined;

function withStartTimes(doc: TrainingDocument, times: StartTimes): TrainingDocument {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { startTimes, ...rest } = doc;
  return Object.keys(times).length === 0 ? rest : { ...rest, startTimes: times };
}

export function withStartTime(
  doc: TrainingDocument,
  op: Extract<Operation, { op: 'setStartTime' }>,
): TrainingDocument {
  const { planId, plannedId: id, time } = op.args;
  const { current, currentId } = chainOf(doc);
  const { plan } = current;
  const session = plan.weeks.flatMap((w) => w.sessions).find((s) => plannedId(s) === id);
  // Another plan can have a session with the same id
  if (planId !== currentId || session === undefined) {
    throw new InvalidRequestError('plannedId', 'is not a session of the plan', {
      code: 'session-not-in-plan',
    });
  }
  if (session.date < op.today) {
    throw new InvalidRequestError('plannedId', 'is in the past', { code: 'session-past' });
  }
  if (!canSetStartTime(plan, session, op.today)) {
    throw new InvalidRequestError('plannedId', 'a logged session takes no start time', {
      code: 'start-time-logged',
    });
  }
  // The same document tells the caller there is nothing to send
  if (startTimeOf(doc, session) === time) return doc;
  const others = Object.entries(doc.startTimes ?? {}).filter(([key]) => key !== id);
  return withStartTimes(
    doc,
    Object.fromEntries(time === undefined ? others : [...others, [id, time]]),
  );
}

// A planned id starts with its date
export const startTimesBefore = (times: StartTimes | undefined, date: IsoDate): StartTimes =>
  Object.fromEntries(Object.entries(times ?? {}).filter(([id]) => id.slice(0, 10) < date));

// The first day of the plans an advance moved on to, where the times of the plan before them end.
// undefined: the plan is still the same
export function followersStart(
  before: ChainState,
  after: ReturnType<typeof advance>,
): IsoDate | undefined {
  if (after.state.currentId === before.currentId) return undefined;
  const ended = after.archived.filter(({ id }) => id !== before.currentId);
  return [after.state.current, ...ended]
    .map(({ plan }) => plan.request.startDate)
    .reduce((first, date) => (date < first ? date : first));
}

// A new plan can give its own sessions the same ids
export const withTimesBefore = (doc: TrainingDocument, date: IsoDate): TrainingDocument =>
  withStartTimes(doc, startTimesBefore(doc.startTimes, date));

// The new planned ids that changes gave to moved sessions, by the old ones: a map per change, in order
export type Renames = readonly ReadonlyMap<string, string>[];

type WithChain = { readonly chain?: ChainState | undefined };

// How the current plan's planned ids changed. Undone changes are followed back one by one, as a run can
// have moved home since. Empty when another plan became current
export function renamedIn(before: WithChain, after: WithChain): Renames {
  const [was, now] = [before.chain, after.chain];
  if (was === undefined || now === undefined || was.currentId !== now.currentId) return [];
  // The plans before the changes since the newest one both know. An older one can be missing from a
  // history only because the list is full or another device's change came in between
  const missingIn = ({ history }: PlanState, other: PlanState) => {
    const ids = new Set(other.history.map((e) => e.id));
    const shared = history.findIndex((e) => ids.has(e.id));
    return history.slice(0, shared === -1 ? undefined : shared).map((e) => e.before);
  };
  const plans = [
    was.current.plan,
    ...missingIn(was.current, now.current),
    ...missingIn(now.current, was.current).reverse(),
    now.current.plan,
  ];
  return plans
    .slice(1)
    .map((plan, i) => renamedSessions(plans[i] as Plan, plan))
    .filter((renamed) => renamed.size > 0);
}

// The items with each still on its session. One whose session gave its planned day to a moved run is
// dropped, as that session left the plan. The same list when nothing changes
export function followRenames<T>(
  items: readonly T[],
  renames: Renames,
  idOf: (item: T) => string,
  withId: (item: T, plannedId: string) => T,
): readonly T[] {
  return renames.reduce((list, renamed) => {
    if (!list.some((item) => renamed.has(idOf(item)))) return list;
    const taken = new Set(list.flatMap((item) => renamed.get(idOf(item)) ?? []));
    return list.flatMap((item) => {
      const id = renamed.get(idOf(item));
      if (id !== undefined) return [withId(item, id)];
      return taken.has(idOf(item)) ? [] : [item];
    });
  }, items);
}

// `after` with each time still on its session, when a change gave that a new planned id
export function withTimesFollowing(
  before: TrainingDocument,
  after: TrainingDocument,
): TrainingDocument {
  const times = Object.entries(after.startTimes ?? {});
  if (times.length === 0) return after;
  const followed = followRenames<[string, StartTime]>(
    times,
    renamedIn(before, after),
    ([id]) => id,
    ([, time], id): [string, StartTime] => [id, time],
  );
  return followed === times ? after : withStartTimes(after, Object.fromEntries(followed));
}
