import {
  InvalidRequestError,
  PlanInvariantError,
  carryLog,
  carryLogByPlan,
  checkPlan,
  readableLog,
  validateRequest,
} from '@openrun/engine';
import type { Plan, PlanRequest, Proposal } from '@openrun/engine';
import { generateFromJson } from './planSource';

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

export type LoadedPlan =
  | { status: 'none' }
  | { status: 'invalid'; message: string; request?: PlanRequest }
  | ({ status: 'ok' } & PlanState);

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isSession = (v: unknown) =>
  isRecord(v) &&
  typeof v.id === 'string' &&
  typeof v.date === 'string' &&
  typeof v.kind === 'string';

// Deep enough that the engine checks can walk it; the checks judge the rest
const isPlan = (v: unknown): v is Plan =>
  isRecord(v) &&
  isRecord(v.request) &&
  Array.isArray(v.weeks) &&
  v.weeks.every((w) => isRecord(w) && Array.isArray(w.sessions) && w.sessions.every(isSession)) &&
  Array.isArray(v.phases) &&
  Array.isArray(v.warnings);

const isEntry = (v: unknown): v is HistoryEntry =>
  isRecord(v) &&
  typeof v.id === 'string' &&
  typeof v.label === 'string' &&
  typeof v.appliedAt === 'string' &&
  isPlan(v.before);

function invalid(message: string, request?: PlanRequest): LoadedPlan {
  console.warn(`Ignoring the saved plan: ${message}`);
  return request === undefined
    ? { status: 'invalid', message }
    : { status: 'invalid', message, request };
}

type Checked = { ok: true } | { ok: false; message: string; request?: PlanRequest };

// The checks read the request, so it must be valid before they run
function checked(plan: Plan): Checked {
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
function usableHistory(entries: readonly unknown[]): HistoryEntry[] {
  let logDropped = 0;
  const usable = entries.flatMap((e): HistoryEntry[] => {
    if (!isEntry(e)) return [];
    const read = readableLog(e.before);
    if (!checked(read.plan).ok) return [];
    logDropped += read.dropped;
    // Fields of older versions, such as restoreLogs, are left behind
    return [{ id: e.id, label: e.label, appliedAt: e.appliedAt, before: read.plan }];
  });
  warnLogDropped(logDropped);
  const dropped = entries.length - usable.length;
  if (dropped > 0) console.warn(`Dropped ${dropped} unreadable history entries`);
  return usable.slice(0, MAX_HISTORY);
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
    parsed.version !== 1 ||
    !isPlan(parsed.plan) ||
    !Array.isArray(parsed.history)
  ) {
    return invalid('not a saved plan of version 1');
  }
  const { plan, dropped } = readableLog(parsed.plan);
  const result = checked(plan);
  if (!result.ok) return invalid(result.message, result.request);
  warnLogDropped(dropped);
  return { status: 'ok', plan, history: usableHistory(parsed.history) };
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
  const g = generateFromJson(legacy);
  if (!g.ok) {
    storage.removeItem(LEGACY_KEY);
    return invalid(g.message);
  }
  const state = newPlanState(g.plan);
  if (savePlan(storage, state)) storage.removeItem(LEGACY_KEY);
  return { status: 'ok', ...state };
}

export function savePlan(storage: Pick<PlanStorage, 'setItem'>, state: PlanState): boolean {
  return storage.setItem(PLAN_KEY, JSON.stringify({ version: 1, ...state }));
}

export function newPlanState(plan: Plan): PlanState {
  return { plan, history: [] };
}

// A change the runner can undo; the plan is kept as given, log included
export function recordChange(state: PlanState, plan: Plan, label: string, now: Date): PlanState {
  const entry: HistoryEntry = {
    // Not crypto.randomUUID: it is missing on a plain-HTTP address such as a self-hosted LAN server
    id: `${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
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

// The logs follow their sessions by planned identity, as a move hands a session's id to the run
// it swaps with
export function undoTo(state: PlanState, entryId: string): PlanState {
  const i = state.history.findIndex((e) => e.id === entryId);
  const entry = state.history[i];
  if (entry === undefined) throw new Error(`No history entry ${entryId}`);
  return { plan: carryLogByPlan(entry.before, state.plan), history: state.history.slice(i + 1) };
}

export function updatePlan(state: PlanState, plan: Plan): PlanState {
  return { plan, history: state.history };
}
