import {
  InvalidRequestError,
  PlanInvariantError,
  carryLog,
  checkPlan,
  logFor,
  logSession,
  readableLog,
  validateRequest,
} from '@openrun/engine';
import type { IsoDate, Plan, PlanRequest, Proposal, SessionLog } from '@openrun/engine';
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
  // Logs that undo puts back on their planned day, as a moved session's id changes
  readonly restoreLogs?: readonly SessionLog[];
  // Ids the moved sessions took; undo drops their logs, as another session may own the id before
  readonly dropLogIds?: readonly string[];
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

const isLogRecord = (v: unknown) =>
  isRecord(v) && typeof v.sessionId === 'string' && typeof v.date === 'string';

const isEntry = (v: unknown): v is HistoryEntry =>
  isRecord(v) &&
  typeof v.id === 'string' &&
  typeof v.label === 'string' &&
  typeof v.appliedAt === 'string' &&
  isPlan(v.before) &&
  (v.restoreLogs === undefined ||
    (Array.isArray(v.restoreLogs) && v.restoreLogs.every(isLogRecord))) &&
  (v.dropLogIds === undefined ||
    (Array.isArray(v.dropLogIds) && v.dropLogIds.every((id) => typeof id === 'string')));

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
    return [{ ...e, before: read.plan }];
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
export function recordChange(
  state: PlanState,
  plan: Plan,
  label: string,
  now: Date,
  restoreLogs: readonly SessionLog[] = [],
  dropLogIds: readonly string[] = [],
): PlanState {
  const entry: HistoryEntry = {
    // Not crypto.randomUUID: it is missing on a plain-HTTP address such as a self-hosted LAN server
    id: `${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    label,
    appliedAt: now.toISOString(),
    before: state.plan,
    ...(restoreLogs.length > 0 && { restoreLogs }),
    ...(dropLogIds.length > 0 && { dropLogIds }),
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

export function undoTo(state: PlanState, entryId: string, today: IsoDate): PlanState {
  const i = state.history.findIndex((e) => e.id === entryId);
  const entry = state.history[i];
  if (entry === undefined) throw new Error(`No history entry ${entryId}`);
  const undoneEntries = state.history.slice(0, i + 1);
  const dropped = new Set(undoneEntries.flatMap((e) => e.dropLogIds ?? []));
  const kept = (state.plan.log ?? []).filter((l) => !dropped.has(l.sessionId));
  let plan = carryLog(entry.before, { ...state.plan, log: kept });
  // Oldest first; the logs of the skipped newer entries come back too
  for (const undone of [...undoneEntries].reverse()) {
    for (const log of undone.restoreLogs ?? []) {
      if (logFor(plan, log.sessionId) !== undefined) continue;
      try {
        // A log may be dated after today when the run was done before its planned day
        plan = logSession(plan, log, log.date > today ? log.date : today);
      } catch (e) {
        if (!(e instanceof InvalidRequestError)) throw e;
        console.warn(`Could not restore the log of ${log.sessionId}: ${e.message}`);
      }
    }
  }
  return { plan, history: state.history.slice(i + 1) };
}

export function updatePlan(state: PlanState, plan: Plan): PlanState {
  return { plan, history: state.history };
}
