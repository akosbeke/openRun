import { EngineError } from '@plansays/engine';
import type { RefusalReason, SyncedChange } from '@plansays/text';
import {
  MissingUnitError,
  NoGoalRaceError,
  NoPlanError,
  applyOperation,
  fingerprint,
  needsExpect,
} from '@plansays/training';
import type { Operation, TrainingDocument } from '@plansays/training';
import type { LogPage, SendAnswer } from './client';
import type { Hold, QueueEntry, SyncState } from './types';

export type Effect = 'none' | 'catchUp' | 'download' | 'choose' | 'disconnect';
// download: the controller fetches the document; same generation → replace with the queue on top;
// another generation (the account was cleared or replaced elsewhere) → the which-to-keep choice.
// choose: that choice in any case, as an older copy of the server's data was put back
export type Step = {
  readonly state: SyncState;
  readonly effect: Effect;
  readonly refused?: RefusedChange;
};

export type RefusedChange = { readonly change: SyncedChange; readonly reason: RefusalReason };

// The same test as the server's (packages/server/src/sync.ts): what the engine refuses, not a bug
export const isRefusal = (e: unknown): e is Error =>
  e instanceof EngineError ||
  e instanceof NoPlanError ||
  e instanceof NoGoalRaceError ||
  e instanceof MissingUnitError;

// A change as kept until it is shown: a plan change by its note, any other by its operation
export const changeOf = (op: Operation): SyncedChange =>
  'entry' in op ? { note: op.entry.note } : { op: op.op };

export function enqueue(
  state: SyncState,
  operation: Operation,
  seen: TrainingDocument,
  id: string,
): SyncState {
  const entry: QueueEntry = {
    id,
    base: state.confirmed.version,
    operation,
    ...(needsExpect(operation) ? { expect: fingerprint(seen) } : {}),
  };
  return { ...state, queue: [...state.queue, entry] };
}

export function rebuild(state: SyncState): {
  doc: TrainingDocument;
  state: SyncState;
  dropped: readonly QueueEntry[];
} {
  let doc = state.confirmed.doc;
  const kept: QueueEntry[] = [];
  const dropped: QueueEntry[] = [];
  for (const entry of state.queue) {
    try {
      doc = applyOperation(doc, entry.operation).doc;
      kept.push(entry);
    } catch (e) {
      if (!isRefusal(e)) throw e;
      dropped.push(entry);
    }
  }
  // A hold on a dropped change would point at nothing
  const { hold } = state;
  const orphaned = hold?.kind === 'recheck' && dropped.some((d) => d.id === hold.id);
  return {
    doc,
    state: { ...(orphaned ? released(state) : state), queue: kept },
    dropped,
  };
}

export const nextToSend = (state: SyncState): QueueEntry | undefined =>
  state.hold === undefined ? state.queue[0] : undefined;

const without = (state: SyncState, entry: QueueEntry): readonly QueueEntry[] =>
  state.queue.filter((e) => e.id !== entry.id);

const released = (state: SyncState): SyncState => {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { hold, ...rest } = state;
  return rest;
};

const held = (state: SyncState, hold: Hold): Step => ({
  state: { ...state, hold },
  effect: 'none',
});

export function onAnswer(
  state: SyncState,
  entry: QueueEntry,
  answer: SendAnswer,
  now: string,
): Step {
  switch (answer.status) {
    case 'applied': {
      if (answer.version !== state.confirmed.version + 1) return { state, effect: 'catchUp' };
      const doc = applyOperation(state.confirmed.doc, entry.operation).doc;
      const queue = without(state, entry);
      const next: SyncState = {
        ...state,
        confirmed: { version: answer.version, last: entry.id, doc },
        queue,
        ...(queue.length === 0 ? { syncedAt: now } : {}),
      };
      return {
        state: next,
        effect: fingerprint(doc) === answer.fingerprint ? 'none' : 'download',
      };
    }
    // The document is the server's plan after the change; catching up gives the plan before it
    case 'recheck':
      return {
        state: {
          ...state,
          hold: {
            kind: 'recheck',
            id: entry.id,
            version: answer.version,
            document: answer.document,
          },
        },
        effect: 'catchUp',
      };
    case 'refused':
      return {
        state: { ...state, queue: without(state, entry) },
        effect: 'none',
        refused: {
          change: changeOf(entry.operation),
          reason: answer.error.problem ?? 'notAllowed',
        },
      };
    case 'updateServer':
    case 'updateApp':
    case 'tooLarge':
      return held(state, { kind: answer.status });
    case 'idReused':
    case 'invalid':
      return held(state, { kind: 'broken', reason: answer.status });
    case 'download':
      return { state, effect: 'download' };
    case 'diverged':
      return { state, effect: 'choose' };
    case 'unauthorized':
      return { state, effect: 'disconnect' };
    case 'offline':
      return { state, effect: 'none' };
  }
}

export class LogOrderError extends Error {
  override readonly name = 'LogOrderError';
}

export function checkOrder(confirmed: number, version: number): void {
  if (version !== confirmed + 1) {
    throw new LogOrderError(
      `Log version ${version} does not follow confirmed version ${confirmed}`,
    );
  }
}

export function applyLog(state: SyncState, page: LogPage['operations']): SyncState {
  let { confirmed, queue } = state;
  for (const { version, id, operation } of page) {
    checkOrder(confirmed.version, version);
    confirmed = { version, last: id, doc: applyOperation(confirmed.doc, operation).doc };
    queue = queue.filter((e) => e.id !== id);
  }
  return { ...state, confirmed, queue };
}

export function resolveRecheck(
  state: SyncState,
  choice: 'apply' | 'drop',
  newId: string,
): SyncState {
  const { hold } = state;
  if (hold?.kind !== 'recheck') throw new Error('There is no change waiting for a recheck');
  const entry = state.queue.find((e) => e.id === hold.id);
  if (entry === undefined) throw new Error('The change waiting for a recheck is not in the queue');
  const queue =
    choice === 'drop'
      ? without(state, entry)
      : state.queue.map((e) =>
          e === entry
            ? { ...entry, id: newId, base: hold.version, expect: fingerprint(hold.document) }
            : e,
        );
  return { ...released(state), queue };
}
