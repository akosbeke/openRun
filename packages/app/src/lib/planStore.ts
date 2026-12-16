import {
  InvalidRequestError,
  PlanInvariantError,
  carryLog,
  undoPlan,
  checkChain,
  checkPlan,
  isOpenEndedBase,
  readableLog,
  validateRequest,
} from '@openrun/engine';
import type { Plan, PlanRequest, Proposal, RaceResult } from '@openrun/engine';
import { isInstant } from './dates';
import { generateFromJson } from './planSource';
import { invalidMessage } from './setup/errors';

export const PLAN_KEY = 'openrun.plan';
export const LEGACY_KEY = 'openrun.request';
export const REJECTED_KEY = 'openrun.plan.rejected';
export const MAX_HISTORY = 20;

export type HistoryEntry = {
  readonly id: string;
  readonly label: string;
  readonly appliedAt: string;
  readonly before: Plan;
};

// History is newest first
export type PlanState = { readonly plan: Plan; readonly history: readonly HistoryEntry[] };

// The plan being run, the plan that follows it once built, and what the runner lined up
export type ChainState = {
  readonly current: PlanState;
  readonly currentId: string; // the archive id the current plan gets when it is finished
  readonly fallback: boolean; // the current plan is the open-ended base started because nothing was lined up
  readonly goalDismissed: boolean;
  // id: the archive id the follower gets once it becomes current
  readonly next?: { readonly plan: Plan; readonly lined: boolean; readonly id: string };
  readonly nextError?: string;
  readonly extendError?: string; // why the open-ended current plan could not be extended
  readonly lined?: PlanRequest;
  readonly raceResult?: RaceResult;
  // The archive id of the race plan while its recovery is current, where a result given later goes
  readonly raceId?: string;
};

// Opens the change preview; afterApply runs once the change is saved
export type Propose = (
  proposal: Proposal,
  label: string,
  afterApply?: (plan: Plan) => void,
) => void;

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

export const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isSession = (v: unknown) =>
  isRecord(v) &&
  typeof v.id === 'string' &&
  typeof v.date === 'string' &&
  typeof v.kind === 'string';

// Deep enough that the engine checks can walk it; the checks judge the rest
export const isPlan = (v: unknown): v is Plan =>
  isRecord(v) &&
  isRecord(v.request) &&
  Array.isArray(v.weeks) &&
  v.weeks.every((w) => isRecord(w) && Array.isArray(w.sessions) && w.sessions.every(isSession)) &&
  isRecord(v.profile) &&
  Array.isArray(v.phases) &&
  v.phases.every(isRecord) &&
  Array.isArray(v.warnings);

export const isRaceResult = (v: unknown): v is RaceResult =>
  isRecord(v) &&
  typeof v.distanceM === 'number' &&
  typeof v.timeS === 'number' &&
  typeof v.date === 'string';

const isEntry = (v: unknown): v is HistoryEntry =>
  isRecord(v) &&
  typeof v.id === 'string' &&
  typeof v.label === 'string' &&
  typeof v.appliedAt === 'string' &&
  isInstant(v.appliedAt) &&
  isPlan(v.before);

function invalid(message: string, request?: PlanRequest): LoadedPlan {
  console.warn(`Ignoring the saved plan: ${message}`);
  return request === undefined
    ? { status: 'invalid', message }
    : { status: 'invalid', message, request };
}

type Checked = { ok: true } | { ok: false; message: string; request?: PlanRequest };

// The checks read the request, so it must be valid before they run
export function checked(plan: Plan): Checked {
  let request: PlanRequest;
  try {
    request = validateRequest(plan.request);
  } catch (e) {
    if (e instanceof InvalidRequestError) return { ok: false, message: `request: ${e.message}` };
    throw e;
  }
  try {
    checkPlan(plan);
  } catch (e) {
    if (e instanceof PlanInvariantError || e instanceof InvalidRequestError) {
      return { ok: false, message: e.message, request };
    }
    throw e;
  }
  return { ok: true };
}

// An unreadable log entry costs only itself, not the plan that holds it
function warnLogDropped(dropped: number): void {
  if (dropped > 0) console.warn(`Dropped ${dropped} unreadable log entries`);
}

// Undo installs an entry's plan, so it must pass the same checks as the current plan
export function usableHistory(entries: readonly unknown[]): HistoryEntry[] {
  let logDropped = 0;
  const usable = entries.flatMap((e): HistoryEntry[] => {
    if (!isEntry(e)) return [];
    const read = readableLog(e.before);
    if (!checked(read.plan).ok) return [];
    logDropped += read.dropped;
    return [{ id: e.id, label: e.label, appliedAt: e.appliedAt, before: read.plan }];
  });
  warnLogDropped(logDropped);
  const dropped = entries.length - usable.length;
  if (dropped > 0) console.warn(`Dropped ${dropped} unreadable history entries`);
  return usable.slice(0, MAX_HISTORY);
}

// A follower that cannot follow the current plan is dropped; it is rebuilt later
function readNext(next: unknown, current: Plan): ChainState['next'] {
  if (next === undefined) return undefined;
  if (
    !isRecord(next) ||
    typeof next.lined !== 'boolean' ||
    typeof next.id !== 'string' ||
    !isPlan(next.plan)
  ) {
    console.warn('Dropping the saved next plan: not a plan');
    return undefined;
  }
  const { plan, dropped } = readableLog(next.plan);
  const result = checked(plan);
  if (!result.ok) {
    console.warn(`Dropping the saved next plan: ${result.message}`);
    return undefined;
  }
  warnLogDropped(dropped);
  try {
    checkChain(current, plan);
  } catch (e) {
    if (!(e instanceof PlanInvariantError)) throw e;
    console.warn(`Dropping the saved next plan: ${e.message}`);
    return undefined;
  }
  return { plan, lined: next.lined, id: next.id };
}

// A string says why the stored request was dropped
function readLined(lined: unknown): PlanRequest | string | undefined {
  if (lined === undefined) return undefined;
  try {
    return validateRequest(lined);
  } catch (e) {
    if (!(e instanceof InvalidRequestError)) throw e;
    console.warn(`Dropping the saved lined-up request: ${e.message}`);
    return invalidMessage(e);
  }
}

function parseState(json: string): LoadedPlan {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (e) {
    if (e instanceof SyntaxError) return invalid(`Not valid JSON: ${e.message}`);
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
  const { plan, dropped } = readableLog(parsed.plan);
  const result = checked(plan);
  if (!result.ok) return invalid(result.message, result.request);
  warnLogDropped(dropped);
  const current: PlanState = { plan, history: usableHistory(parsed.history) };
  if (parsed.version === 1) return { status: 'ok', ...newChainState(plan), current };
  const currentId = parsed.currentId as string;
  const { kind } = plan.request;
  const read = readNext(parsed.next, plan);
  const next = read?.id === currentId ? undefined : read;
  if (read !== next) console.warn('Dropping the saved next plan: it has the current plan id');
  const lined = readLined(parsed.lined);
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
    return invalid(g.message);
  }
  const state = newChainState(g.plan);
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

export function newChainState(plan: Plan): ChainState {
  return {
    current: newPlanState(plan),
    currentId: newId(new Date()),
    fallback: false,
    goalDismissed: false,
  };
}

export function newPlanState(plan: Plan): PlanState {
  return { plan, history: [] };
}

// A change the runner can undo; the plan is kept as given, log included
export function recordChange(state: PlanState, plan: Plan, label: string, now: Date): PlanState {
  const entry: HistoryEntry = {
    id: newId(now),
    label,
    appliedAt: now.toISOString(),
    before: state.plan,
  };
  return { plan, history: [entry, ...state.history].slice(0, MAX_HISTORY) };
}

export function applyProposal(
  state: PlanState,
  proposal: Proposal,
  label: string,
  now: Date,
): PlanState {
  return recordChange(state, carryLog(proposal.proposed, state.plan), label, now);
}

// Keeps the runs done since that the undone change had altered; pendingIds: the treadmill runs
// waiting for their speeds
export function undoTo(
  state: PlanState,
  entryId: string,
  pendingIds: readonly string[],
): PlanState {
  const i = state.history.findIndex((e) => e.id === entryId);
  const entry = state.history[i];
  if (entry === undefined) throw new Error(`No history entry ${entryId}`);
  return {
    plan: undoPlan(entry.before, state.plan, pendingIds),
    history: state.history.slice(i + 1),
  };
}

export function updatePlan(state: PlanState, plan: Plan): PlanState {
  return { plan, history: state.history };
}
