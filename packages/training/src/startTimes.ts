import { InvalidRequestError, logFor, plannedId } from '@plansays/engine';
import type { IsoDate, Plan, Session } from '@plansays/engine';
import type { TrainingDocument } from './document.js';
import { chainOf } from './operation.js';
import type { Operation } from './operation.js';

export type StartTime = string; // "HH:MM", 00:00 to 23:59
// By planned id, so a time stays with its session however the session moves
export type StartTimes = Readonly<Record<string, StartTime>>;

export const isStartTime = (v: unknown): v is StartTime =>
  typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

export const startTimeOf = (
  doc: { readonly startTimes?: StartTimes | undefined },
  session: Session,
): StartTime | undefined => doc.startTimes?.[plannedId(session)];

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
  const { sessionId, time } = op.args;
  const { plan } = chainOf(doc).current;
  const session = plan.weeks.flatMap((w) => w.sessions).find((s) => s.id === sessionId);
  if (session === undefined) {
    throw new InvalidRequestError('sessionId', 'is not a session of the plan', {
      code: 'session-not-in-plan',
    });
  }
  if (session.date < op.today) {
    throw new InvalidRequestError('sessionId', 'is in the past', { code: 'session-past' });
  }
  if (!canSetStartTime(plan, session, op.today)) {
    throw new InvalidRequestError('sessionId', 'a logged session takes no start time', {
      code: 'start-time-logged',
    });
  }
  const id = plannedId(session);
  // The same document tells the caller there is nothing to send
  if (doc.startTimes?.[id] === time) return doc;
  const others = Object.entries(doc.startTimes ?? {}).filter(([key]) => key !== id);
  return withStartTimes(
    doc,
    Object.fromEntries(time === undefined ? others : [...others, [id, time]]),
  );
}

// A planned id starts with its date
export const startTimesBefore = (times: StartTimes | undefined, date: IsoDate): StartTimes =>
  Object.fromEntries(Object.entries(times ?? {}).filter(([id]) => id.slice(0, 10) < date));

// A new plan can give its own sessions the same ids
export const withTimesBefore = (doc: TrainingDocument, date: IsoDate): TrainingDocument =>
  withStartTimes(doc, startTimesBefore(doc.startTimes, date));
