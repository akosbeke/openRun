import {
  InvalidRequestError,
  PlanInvariantError,
  checkPlan,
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
    !Array.isArray(parsed.history) ||
    !parsed.history.every(isEntry)
  ) {
    return invalid('not a saved plan of version 1');
  }
  const plan = parsed.plan;
  // The checks read the request, so it must be valid before they run
  let request: PlanRequest;
  try {
    request = validateRequest(plan.request);
  } catch (e) {
    if (e instanceof InvalidRequestError) return invalid(`request: ${e.message}`);
    throw e;
  }
  try {
    checkPlan(plan);
  } catch (e) {
    if (e instanceof PlanInvariantError || e instanceof InvalidRequestError) {
      return invalid(e.message, request);
    }
    throw e;
  }
  return { status: 'ok', plan, history: parsed.history };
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

export function applyProposal(
  state: PlanState,
  proposal: Proposal,
  label: string,
  now: Date,
): PlanState {
  const entry: HistoryEntry = {
    // Not crypto.randomUUID: it is missing on a plain-HTTP address such as a self-hosted LAN server
    id: `${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    label,
    appliedAt: now.toISOString(),
    before: state.plan,
  };
  return { plan: proposal.proposed, history: [entry, ...state.history].slice(0, MAX_HISTORY) };
}

export function undoTo(state: PlanState, entryId: string): PlanState {
  const i = state.history.findIndex((e) => e.id === entryId);
  const entry = state.history[i];
  if (entry === undefined) throw new Error(`No history entry ${entryId}`);
  return { plan: entry.before, history: state.history.slice(i + 1) };
}
