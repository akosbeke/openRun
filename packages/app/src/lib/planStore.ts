import { isOpenEndedBase } from '@openrun/engine';
import type { ChangeNote, Plan, PlanRequest } from '@openrun/engine';
import {
  isPlan,
  isRaceResult,
  isRecord,
  newChainState,
  readChecked,
  readHistory,
  readLined,
  readNext,
  describeError,
} from '@openrun/training';
import type {
  ChainState,
  HistoryEntry,
  NoteExtra,
  OperationBody,
  PlanChangeBody,
  PlanState,
} from '@openrun/training';
import { generateFromJson } from './planSource';
import { invalidMessage } from './setup/errors';

export const PLAN_KEY = 'openrun.plan';
export const LEGACY_KEY = 'openrun.request';
export const REJECTED_KEY = 'openrun.plan.rejected';

// Opens the change preview, or throws the engine's refusal; afterApply runs once the change is
// applied. note: stored instead of the note the change makes itself
export type Propose = (
  body: PlanChangeBody,
  options?: NoteExtra & { readonly note?: ChangeNote; readonly afterApply?: (plan: Plan) => void },
) => void;

export type DismissArgs = Extract<OperationBody, { op: 'dismissSuggestion' }>['args'];

// setItem reports whether the value was stored
export type PlanStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): boolean;
  removeItem(key: string): void;
};

// linedDropped: why a stored lined-up request was dropped
export type LoadedPlan =
  | { status: 'none' }
  | { status: 'invalid'; message: string; request?: PlanRequest }
  | ({ status: 'ok'; linedDropped?: string } & ChainState);

// message is shown to the runner; where is logged
function invalid(message: string, request?: PlanRequest, where = message): LoadedPlan {
  console.warn(`Ignoring the saved plan: ${where}`);
  return request === undefined
    ? { status: 'invalid', message }
    : { status: 'invalid', message, request };
}

// An unreadable log entry costs only itself, not the plan that holds it
function warnLogDropped(dropped: number): void {
  if (dropped > 0) console.warn(`Dropped ${dropped} unreadable log entries`);
}

export function warnHistoryDropped(read: { logDropped: number; unusable: number }): void {
  warnLogDropped(read.logDropped);
  if (read.unusable > 0) console.warn(`Dropped ${read.unusable} unreadable history entries`);
}

function usableHistory(entries: readonly unknown[]): HistoryEntry[] {
  const read = readHistory(entries);
  warnHistoryDropped(read);
  return read.kept;
}

// A follower that cannot follow the current plan is dropped; it is rebuilt later
function loadNext(next: unknown, current: Plan): ChainState['next'] {
  const read = readNext(next, current);
  warnLogDropped(read.logDropped);
  if (read.dropped !== undefined) console.warn(`Dropping the saved next plan: ${read.dropped}`);
  return read.next;
}

// A string says why the stored request was dropped
function loadLined(lined: unknown): PlanRequest | string | undefined {
  const read = readLined(lined);
  if (read === undefined || !('dropped' in read)) return read;
  console.warn(`Dropping the saved lined-up request: ${read.dropped}`);
  return invalidMessage(read.error);
}

function parseState(json: string): LoadedPlan {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (e) {
    if (e instanceof SyntaxError)
      return invalid(`Not valid JSON: ${e.message}`, undefined, describeError(e));
    throw e;
  }
  if (
    !isRecord(parsed) ||
    (parsed.version !== 1 && parsed.version !== 2) ||
    !isPlan(parsed.plan) ||
    !Array.isArray(parsed.history)
  ) {
    return invalid('not a saved plan of version 1 or 2');
  }
  if (
    parsed.version === 2 &&
    (typeof parsed.currentId !== 'string' ||
      typeof parsed.fallback !== 'boolean' ||
      typeof parsed.goalDismissed !== 'boolean')
  ) {
    return invalid('not a saved plan of version 2');
  }
  const own = readChecked(parsed.plan);
  if (!own.ok) return invalid(own.message, own.request, own.where);
  const { plan } = own;
  warnLogDropped(own.dropped);
  const current: PlanState = { plan, history: usableHistory(parsed.history) };
  if (parsed.version === 1) {
    return { status: 'ok', ...newChainState(plan, newId(new Date())), current };
  }
  const currentId = parsed.currentId as string;
  const { kind } = plan.request;
  const read = loadNext(parsed.next, plan);
  const next = read?.id === currentId ? undefined : read;
  if (read !== next) console.warn('Dropping the saved next plan: it has the current plan id');
  const lined = loadLined(parsed.lined);
  const raceResult = readKept(
    'race result',
    parsed.raceResult,
    isRaceResult,
    kind === 'race' || kind === 'recovery',
  );
  const raceId = readKept(
    'race plan id',
    parsed.raceId,
    (v): v is string => typeof v === 'string',
    kind === 'recovery',
  );
  return {
    status: 'ok',
    current,
    currentId,
    fallback: (parsed.fallback as boolean) && isOpenEndedBase(plan),
    goalDismissed: parsed.goalDismissed as boolean,
    ...(next && { next }),
    // A follower read back was built, so a reason it could not be is stale
    ...(!next && typeof parsed.nextError === 'string' && { nextError: parsed.nextError }),
    ...(typeof parsed.extendError === 'string' && { extendError: parsed.extendError }),
    ...(typeof lined === 'string' ? { linedDropped: lined } : lined && { lined }),
    ...(raceResult !== undefined && { raceResult }),
    ...(raceId !== undefined && { raceId }),
  };
}

// A stored value that is not of its type, or does not belong with the current plan, is dropped
function readKept<T>(
  name: string,
  value: unknown,
  is: (v: unknown) => v is T,
  belongs: boolean,
): T | undefined {
  if (value === undefined) return undefined;
  if (!is(value)) console.warn(`Dropping the saved ${name}: not a ${name}`);
  else if (!belongs) console.warn(`Dropping the saved ${name}: not for the current plan`);
  else return value;
  return undefined;
}

export function loadPlan(storage: PlanStorage): LoadedPlan {
  const stored = storage.getItem(PLAN_KEY);
  if (stored !== null) {
    const loaded = parseState(stored);
    // Kept before setup can replace it, so an unreadable plan is never lost outright
    if (loaded.status === 'invalid') storage.setItem(REJECTED_KEY, stored);
    return loaded;
  }
  const legacy = storage.getItem(LEGACY_KEY);
  if (legacy === null) return { status: 'none' };
  const g = generateFromJson(legacy, 'km');
  if (!g.ok) {
    storage.removeItem(LEGACY_KEY);
    return invalid(g.message, undefined, 'not a plan request');
  }
  const state = newChainState(g.plan, newId(new Date()));
  if (saveChain(storage, state)) storage.removeItem(LEGACY_KEY);
  return { status: 'ok', ...state };
}

// The current plan and its history sit at the top of the document, beside the rest of the chain
export function saveChain(storage: Pick<PlanStorage, 'setItem'>, state: ChainState): boolean {
  const { current, ...rest } = state;
  return storage.setItem(PLAN_KEY, JSON.stringify({ version: 2, ...current, ...rest }));
}

// Not crypto.randomUUID: it is missing on a plain-HTTP address such as a self-hosted LAN server
export const newId = (now: Date) =>
  `${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
