import {
  InvalidRequestError,
  MAX_REPEAT,
  PlanInvariantError,
  carryLog,
  undoPlan,
  checkChain,
  checkPlan,
  isInstant,
  isOpenEndedBase,
  readableLog,
  withConditions,
  validateRequest,
} from '@openrun/engine';
import type { Plan, PlanRequest, Proposal, RaceResult } from '@openrun/engine';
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

const isBlock = (v: unknown) =>
  isRecord(v) &&
  Number.isInteger(v.repeat) &&
  (v.repeat as number) >= 1 &&
  (v.repeat as number) <= MAX_REPEAT;

const isSession = (v: unknown) =>
  isRecord(v) &&
  typeof v.id === 'string' &&
  typeof v.date === 'string' &&
  typeof v.kind === 'string' &&
  (v.blocks === undefined || (Array.isArray(v.blocks) && v.blocks.every(isBlock)));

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

// What an error names, without the values its message may quote from stored data or a file
export function describeError(e: unknown): string {
  // An unknown field is named by a key of the stored data
  if (e instanceof InvalidRequestError) {
    return /^(is not a known field|unknown field)/.test(e.message)
      ? 'unknown field'
      : `invalid ${e.field}`;
  }
  if (e instanceof PlanInvariantError) return `rule ${e.rule} broken in week ${e.weekIndex}`;
  if (e instanceof SyntaxError) return 'not valid JSON';
  return 'malformed';
}

// The engine checks walk the plan, so a part of the wrong shape surfaces as one of these
const isWalkError = (e: unknown) => e instanceof TypeError || e instanceof RangeError;

// message is shown to the runner; where is logged
function invalid(message: string, request?: PlanRequest, where = message): LoadedPlan {
  console.warn(`Ignoring the saved plan: ${where}`);
  return request === undefined
    ? { status: 'invalid', message }
    : { status: 'invalid', message, request };
}

const isEffort = (v: unknown) => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 5;

// The engine checks take efforts as they are, and the screens put them in their styles
function hasEfforts(plan: Plan): boolean {
  return plan.weeks
    .flatMap((w) => w.sessions)
    .every((s) => {
      if (s.kind === 'strength') return true;
      // A planned activity's effort is optional
      if (s.kind === 'activity' && s.effort === undefined) return true;
      if (!isEffort(s.effort)) return false;
      if (s.kind !== 'run') return true;
      const steps = [s.warmup, ...s.blocks.flatMap((b) => b.steps), s.cooldown];
      return steps.every((step) => step === undefined || isEffort(step.target.effort));
    });
}

type Checked = { ok: true } | { ok: false; message: string; where: string; request?: PlanRequest };

// The checks read the request, so it must be valid before they run
function checked(plan: Plan): Checked {
  let request: PlanRequest;
  try {
    request = validateRequest(plan.request);
  } catch (e) {
    if (e instanceof InvalidRequestError) {
      return { ok: false, message: `request: ${e.message}`, where: describeError(e) };
    }
    throw e;
  }
  try {
    checkPlan(plan);
  } catch (e) {
    if (e instanceof PlanInvariantError || e instanceof InvalidRequestError) {
      return { ok: false, message: e.message, where: describeError(e), request };
    }
    throw e;
  }
  if (!hasEfforts(plan)) {
    const message = 'an effort is not a whole number from 1 to 5';
    return { ok: false, message, where: message, request };
  }
  // The request the follower is built from
  if (plan.nextPlan !== undefined) {
    try {
      validateRequest(plan.nextPlan);
    } catch (e) {
      if (!(e instanceof InvalidRequestError)) throw e;
      const where = `next request: ${describeError(e)}`;
      return { ok: false, message: `next request: ${e.message}`, where, request };
    }
  }
  return { ok: true };
}

// Plans from outside are walked by the checks; one of the wrong shape counts as invalid
export function readChecked(
  plan: Plan,
): { ok: true; plan: Plan; dropped: number } | Extract<Checked, { ok: false }> {
  try {
    const read = readableLog(plan);
    // A dropped entry unlogs its run, which goes back to the paces of the records of its day
    const readPlan = withConditions(read.plan);
    const result = checked(readPlan);
    return result.ok ? { ok: true, plan: readPlan, dropped: read.dropped } : result;
  } catch (e) {
    if (!isWalkError(e)) throw e;
    return { ok: false, message: 'malformed plan', where: 'malformed plan' };
  }
}

// An unreadable log entry costs only itself, not the plan that holds it
function warnLogDropped(dropped: number): void {
  if (dropped > 0) console.warn(`Dropped ${dropped} unreadable log entries`);
}

// Undo installs an entry's plan, so it must pass the same checks as the current plan. Newest
// first, at most MAX_HISTORY; logDropped: the log entries lost from the entries kept
export function readHistory(entries: readonly unknown[]): {
  kept: HistoryEntry[];
  logDropped: number;
  unusable: number;
} {
  const usable = entries.flatMap((e): { entry: HistoryEntry; dropped: number }[] => {
    if (!isEntry(e)) return [];
    const read = readChecked(e.before);
    if (!read.ok) return [];
    const entry = { id: e.id, label: e.label, appliedAt: e.appliedAt, before: read.plan };
    return [{ entry, dropped: read.dropped }];
  });
  const kept = usable.slice(0, MAX_HISTORY);
  return {
    kept: kept.map((u) => u.entry),
    logDropped: kept.reduce((sum, u) => sum + u.dropped, 0),
    unusable: entries.length - usable.length,
  };
}

export function usableHistory(entries: readonly unknown[]): HistoryEntry[] {
  const { kept, logDropped, unusable } = readHistory(entries);
  warnLogDropped(logDropped);
  if (unusable > 0) console.warn(`Dropped ${unusable} unreadable history entries`);
  return kept;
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
  const read = readChecked(next.plan);
  if (!read.ok) {
    console.warn(`Dropping the saved next plan: ${read.where}`);
    return undefined;
  }
  const { plan } = read;
  warnLogDropped(read.dropped);
  try {
    checkChain(current, plan);
  } catch (e) {
    if (!(e instanceof PlanInvariantError || isWalkError(e))) throw e;
    console.warn(`Dropping the saved next plan: ${describeError(e)}`);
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
    console.warn(`Dropping the saved lined-up request: ${describeError(e)}`);
    return invalidMessage(e);
  }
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
    return invalid(g.message, undefined, 'not a plan request');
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
