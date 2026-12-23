import {
  EngineError,
  EngineFaultError,
  InvalidRequestError,
  MAX_REPEAT,
  PlanInvariantError,
  RUN_NAME_IDS,
  UnknownFieldError,
  checkChangeNote,
  checkChain,
  checkPlan,
  isInstant,
  readableLog,
  validateRequest,
  withConditions,
} from '@plansays/engine';
import type { ChangeNote, Plan, PlanRequest, RaceResult, RunNameId } from '@plansays/engine';
import type { ArchivedPlan } from './archive.js';
import { MAX_HISTORY } from './plan.js';
import type { ChainState, HistoryEntry } from './plan.js';

export const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isBlock = (v: unknown) =>
  isRecord(v) &&
  Number.isInteger(v.repeat) &&
  (v.repeat as number) >= 1 &&
  (v.repeat as number) <= MAX_REPEAT;

// Each name as the plan holds it: a run's as a code, a race's only when the runner typed one
const hasName = (v: Record<string, unknown>) =>
  v.kind === 'run'
    ? RUN_NAME_IDS.includes(v.nameId as RunNameId)
    : v.name === undefined || (typeof v.name === 'string' && v.name.trim() !== '');

const isSession = (v: unknown) =>
  isRecord(v) &&
  typeof v.id === 'string' &&
  typeof v.date === 'string' &&
  typeof v.kind === 'string' &&
  hasName(v) &&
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

function isNote(v: unknown): v is ChangeNote {
  try {
    checkChangeNote(v, 'note');
    return true;
  } catch (e) {
    if (!(e instanceof InvalidRequestError)) throw e;
    return false;
  }
}

const isEntry = (v: unknown): v is HistoryEntry =>
  isRecord(v) &&
  typeof v.id === 'string' &&
  isNote(v.note) &&
  typeof v.appliedAt === 'string' &&
  isInstant(v.appliedAt) &&
  isPlan(v.before);

// A calendar day written YYYY-MM-DD
function isIsoDay(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const last = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
  return last !== undefined && d >= 1 && d <= last;
}

// What an error names, without the values its message may quote from stored data or a file
export function describeError(e: unknown): string {
  const what = failureOf(e);
  return e instanceof EngineError && e.operation !== undefined ? `${what} (${e.operation})` : what;
}

function failureOf(e: unknown): string {
  // An unknown field is named by a key of the stored data
  if (e instanceof UnknownFieldError) return 'unknown field';
  if (e instanceof InvalidRequestError) return `invalid ${e.field}`;
  if (e instanceof PlanInvariantError) return `rule ${e.rule} broken in week ${e.weekIndex}`;
  if (e instanceof EngineFaultError) return `fault ${e.fault}`;
  if (e instanceof EngineError) return e.problem?.code ?? 'engine fault';
  if (e instanceof SyntaxError) return 'not valid JSON';
  return 'malformed';
}

// The engine checks walk the plan, so a part of the wrong shape surfaces as one of these
const isWalkError = (e: unknown) => e instanceof TypeError || e instanceof RangeError;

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

// message is kept with the unreadable plan and never shown; where is logged. Plans from outside are walked by the checks;
// one of the wrong shape counts as invalid. dropped: the unreadable log entries lost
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
    const entry = { id: e.id, note: e.note, appliedAt: e.appliedAt, before: read.plan };
    return [{ entry, dropped: read.dropped }];
  });
  const kept = usable.slice(0, MAX_HISTORY);
  return {
    kept: kept.map((u) => u.entry),
    logDropped: kept.reduce((sum, u) => sum + u.dropped, 0),
    unusable: entries.length - usable.length,
  };
}

// A follower that cannot follow the current plan is dropped, with the reason; it is rebuilt
// later. logDropped: the log entries lost from a follower that was read
export function readNext(
  next: unknown,
  current: Plan,
): { next?: ChainState['next']; dropped?: string; logDropped: number } {
  if (next === undefined) return { logDropped: 0 };
  if (
    !isRecord(next) ||
    typeof next.lined !== 'boolean' ||
    typeof next.id !== 'string' ||
    !isPlan(next.plan)
  ) {
    return { dropped: 'not a plan', logDropped: 0 };
  }
  const read = readChecked(next.plan);
  if (!read.ok) return { dropped: read.where, logDropped: 0 };
  const { plan } = read;
  try {
    checkChain(current, plan);
  } catch (e) {
    if (!(e instanceof PlanInvariantError || isWalkError(e))) throw e;
    return { dropped: describeError(e), logDropped: read.dropped };
  }
  return { next: { plan, lined: next.lined, id: next.id }, logDropped: read.dropped };
}

// dropped says why the stored request was dropped; error is what the runner is told from
export function readLined(
  lined: unknown,
): PlanRequest | { dropped: string; error: InvalidRequestError } | undefined {
  if (lined === undefined) return undefined;
  try {
    return validateRequest(lined);
  } catch (e) {
    if (!(e instanceof InvalidRequestError)) throw e;
    return { dropped: describeError(e), error: e };
  }
}

// The plan whole, with its end beside it; a string says why it is unreadable. resultDropped: a
// race result was stored on a plan that is not a race plan. planLogDropped: the log entries lost
// from the plan. logDropped and unusable: what readHistory lost
export function readArchived(parsed: unknown):
  | {
      entry: ArchivedPlan;
      resultDropped: boolean;
      planLogDropped: number;
      logDropped: number;
      unusable: number;
    }
  | string {
  if (
    !isRecord(parsed) ||
    typeof parsed.id !== 'string' ||
    (parsed.outcome !== 'completed' && parsed.outcome !== 'abandoned') ||
    typeof parsed.archivedAt !== 'string' ||
    !isInstant(parsed.archivedAt) ||
    !isPlan(parsed.plan) ||
    !Array.isArray(parsed.history) ||
    (parsed.raceResult !== undefined && !isRaceResult(parsed.raceResult)) ||
    (parsed.end !== undefined && !(typeof parsed.end === 'string' && isIsoDay(parsed.end)))
  ) {
    return 'not an archived plan';
  }
  const read = readChecked(parsed.plan);
  if (!read.ok) return read.where;
  const { plan } = read;
  const planLogDropped = read.dropped;
  const { kept, logDropped, unusable } = readHistory(parsed.history);
  const end = parsed.end;
  const entry: ArchivedPlan = {
    id: parsed.id,
    plan,
    history: kept,
    outcome: parsed.outcome,
    archivedAt: parsed.archivedAt,
    ...(end !== undefined && { end }),
  };
  const counts = { planLogDropped, logDropped, unusable };
  if (parsed.raceResult === undefined) return { entry, resultDropped: false, ...counts };
  if (plan.request.kind !== 'race') return { entry, resultDropped: true, ...counts };
  return { entry: { ...entry, raceResult: parsed.raceResult }, resultDropped: false, ...counts };
}
