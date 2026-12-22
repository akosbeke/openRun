import { EngineError } from '@openrun/engine';
import type { ChangeNote, DistanceUnit, Problem } from '@openrun/engine';
import type { ChangeContext, Text } from '@openrun/text';
import {
  MissingUnitError,
  NoGoalRaceError,
  NoPlanError,
  applyOperation,
  fingerprint,
  needsExpect,
} from '@openrun/training';
import type { Operation, PlanChange, TrainingDocument } from '@openrun/training';
import type { LogPage, SendAnswer } from './client';
import type { Hold, QueueEntry, SyncState } from './types';

export type Effect = 'none' | 'catchUp' | 'download' | 'disconnect';
// download: the controller fetches the document; same generation → replace with the queue on top;
// another generation (the account was cleared or replaced elsewhere) → the which-to-keep choice
export type Step = {
  readonly state: SyncState;
  readonly effect: Effect;
  readonly refused?: RefusedChange;
};

// A change as kept until it is shown: a plan change by its note, any other by its operation
export type SyncedChange =
  { readonly note: ChangeNote } | { readonly op: Exclude<Operation['op'], PlanChange['op']> };

// notAllowed: the server refused it without a problem to name; noLongerFits: dropped while
// rebuilding on a newer plan, before it was sent
type RefusalReason = Problem | 'notAllowed' | 'noLongerFits';

export type RefusedChange = { readonly change: SyncedChange; readonly reason: RefusalReason };

export function refusalText(reason: RefusalReason, text: Text, unit: DistanceUnit): string {
  if (reason === 'notAllowed') return "Your server's plan doesn't allow it.";
  if (reason === 'noLongerFits') return 'It no longer fits your plan as it is now.';
  // The sentence of the text says that the plan is unchanged, but this change was made here
  if (reason.code === 'general') return 'Something went wrong, so it was undone on this phone.';
  return text.problem(reason, unit);
}

// The same test as the server's (packages/server/src/sync.ts): what the engine refuses, not a bug
export const isRefusal = (e: unknown): e is Error =>
  e instanceof EngineError ||
  e instanceof NoPlanError ||
  e instanceof NoGoalRaceError ||
  e instanceof MissingUnitError;

const LABELS: Record<Extract<SyncedChange, { op: unknown }>['op'], string> = {
  undo: 'Undo',
  dismissSuggestion: 'Dismissed suggestion',
  logSession: 'Logged session',
  startPlan: 'New plan',
  lineUp: 'Next plan',
  removeLined: 'Removed next plan',
  dismissGoal: 'Dismissed goal',
  setRaceResult: 'Race result',
  advance: 'Next plan started',
  setUnit: 'Distance unit',
  setHr: 'Heart rate setting',
  recordRuns: 'Logged run',
  deleteRuns: 'Deleted runs',
  linkRun: 'Linked run',
  unlinkRun: 'Unlinked run',
  recordActivities: 'Logged activity',
  deleteActivities: 'Deleted activities',
  importRuns: 'Imported runs',
};

export const changeOf = (op: Operation): SyncedChange =>
  'entry' in op ? { note: op.entry.note } : { op: op.op };

// A plan change reads as in the change preview and Plan › History
export const changeLabel = (change: SyncedChange, text: Text, context: ChangeContext): string =>
  'note' in change ? text.change(change.note, context) : LABELS[change.op];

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
        confirmed: { version: answer.version, doc },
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
    case 'unauthorized':
      return { state, effect: 'disconnect' };
    case 'offline':
      return { state, effect: 'none' };
  }
}

export class LogOrderError extends Error {
  override readonly name = 'LogOrderError';
}

export function applyLog(state: SyncState, page: LogPage['operations']): SyncState {
  let { confirmed, queue } = state;
  for (const { version, id, operation } of page) {
    if (version !== confirmed.version + 1) {
      throw new LogOrderError(
        `Log version ${version} does not follow confirmed version ${confirmed.version}`,
      );
    }
    confirmed = { version, doc: applyOperation(confirmed.doc, operation).doc };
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
