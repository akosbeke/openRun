import { InvalidRequestError, logFor, plannedId, renamedSessions } from '@plansays/engine';
import type { IsoDate, Plan, Session } from '@plansays/engine';
import type { advance } from './chain.js';
import type { TrainingDocument } from './document.js';
import { chainOf } from './operation.js';
import type { Operation } from './operation.js';
import type { ChainState } from './plan.js';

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

// The new planned ids of the current plan's moved sessions, by the old ones. Empty when another plan
// became current
export function renamedIn(
  before: TrainingDocument,
  after: TrainingDocument,
): ReadonlyMap<string, string> {
  const [was, now] = [before.chain, after.chain];
  if (was === undefined || now === undefined || was.currentId !== now.currentId) return new Map();
  return renamedSessions(was.current.plan, now.current.plan);
}

// `after` with each time still on its session, when a change gave that a new planned id
export function withTimesFollowing(
  before: TrainingDocument,
  after: TrainingDocument,
): TrainingDocument {
  const times = Object.entries(after.startTimes ?? {});
  if (times.length === 0) return after;
  const renamed = renamedIn(before, after);
  if (!times.some(([id]) => renamed.has(id))) return after;
  return withStartTimes(
    after,
    Object.fromEntries(times.map(([id, time]) => [renamed.get(id) ?? id, time])),
  );
}
