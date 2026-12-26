import {
  InvalidRequestError,
  PlanInvariantError,
  checkActivityRecord,
  checkChangeNote,
  checkFitnessLog,
  checkHrSetting,
  checkPlan,
  checkRunRecord,
  isInstant,
  summarize,
  validateRequest,
} from '@plansays/engine';
import type {
  ActivityRecord,
  IsoDate,
  Plan,
  PlanRequest,
  RaceResult,
  RunRecord,
} from '@plansays/engine';
import { InvalidDocumentError, checkStartTimes } from '@plansays/training';
import type { ArchivedPlan, ChainState, HistoryEntry, TrainingDocument } from '@plansays/training';
import type { CoachData } from '../src/data.js';

// The second is in files up to app version 1.0.1
const FORMATS: readonly unknown[] = ['plansays-export', 'openrun-export'];
const FIRST_VERSION = 5; // the ones before are from test versions
const LATEST_VERSION = 7;
const SOURCES = ['timeTrial', 'tuneUp', 'training'];

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isDate = (v: unknown): v is IsoDate => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isPositive = (v: unknown): v is number => typeof v === 'number' && v > 0 && isFinite(v);

// Deep enough for the engine checks to walk the plan; they judge the rest
const isPlanShape = (v: unknown): v is Plan =>
  isRecord(v) &&
  isRecord(v.request) &&
  isRecord(v.profile) &&
  Array.isArray(v.phases) &&
  Array.isArray(v.warnings) &&
  Array.isArray(v.weeks) &&
  v.weeks.every((w) => isRecord(w) && Array.isArray(w.sessions) && w.sessions.every(isRecord));

// Names what failed, never the values: they may be health data
function describe(e: unknown): string {
  if (e instanceof InvalidRequestError) return `invalid ${e.field}`;
  if (e instanceof PlanInvariantError) return `rule ${e.rule} broken in week ${e.weekIndex}`;
  if (e instanceof TypeError || e instanceof RangeError || e instanceof InvalidDocumentError) {
    return 'malformed';
  }
  throw e;
}

function attempt<T>(read: () => T): { value: T } | { error: string } {
  try {
    return { value: read() };
  } catch (e) {
    return { error: describe(e) };
  }
}

function checkedPlan(v: unknown): Plan {
  if (!isPlanShape(v)) throw new TypeError('not a plan');
  validateRequest(v.request);
  checkPlan(v);
  return v;
}

function checkedRequest(v: unknown): PlanRequest {
  if (!isRecord(v)) throw new TypeError('not a plan request');
  const request = v as unknown as PlanRequest;
  validateRequest(request);
  return request;
}

function checkedNext(v: unknown): NonNullable<ChainState['next']> {
  if (!isRecord(v) || typeof v.id !== 'string') throw new TypeError('not a next plan');
  return { plan: checkedPlan(v.plan), lined: v.linedUp === true, id: v.id };
}

function checkedRaceResult(v: unknown): RaceResult {
  if (
    !isRecord(v) ||
    !isPositive(v.distanceM) ||
    !isPositive(v.timeS) ||
    !isDate(v.date) ||
    (v.source !== undefined && !SOURCES.includes(v.source as string))
  ) {
    throw new TypeError('not a race result');
  }
  return {
    distanceM: v.distanceM,
    timeS: v.timeS,
    date: v.date as IsoDate,
    ...(v.source !== undefined && { source: v.source as NonNullable<RaceResult['source']> }),
  };
}

type Skip = (what: string, error: string) => void;

function readHistory(items: unknown, skip: Skip): HistoryEntry[] {
  if (!Array.isArray(items)) return [];
  const kept: HistoryEntry[] = [];
  items.forEach((item, i) => {
    const id = isRecord(item) && typeof item.id === 'string' ? item.id : String(i);
    const read = attempt((): HistoryEntry => {
      if (
        !isRecord(item) ||
        typeof item.id !== 'string' ||
        typeof item.appliedAt !== 'string' ||
        !isInstant(item.appliedAt)
      ) {
        throw new TypeError('not a change');
      }
      return {
        id: item.id,
        note: checkChangeNote(item.note, 'note'),
        appliedAt: item.appliedAt,
        before: checkedPlan(item.before),
      };
    });
    if ('value' in read) kept.push(read.value);
    else skip(`history ${id}`, read.error);
  });
  return kept;
}

function readPastPlans(items: unknown, skip: Skip): ArchivedPlan[] {
  if (!Array.isArray(items)) return [];
  const kept: ArchivedPlan[] = [];
  items.forEach((item, i) => {
    const id = isRecord(item) && typeof item.id === 'string' ? item.id : String(i);
    const read = attempt((): ArchivedPlan => {
      if (
        !isRecord(item) ||
        typeof item.id !== 'string' ||
        (item.outcome !== 'completed' && item.outcome !== 'abandoned') ||
        typeof item.archivedAt !== 'string' ||
        !isInstant(item.archivedAt)
      ) {
        throw new TypeError('not a past plan');
      }
      return {
        id: item.id,
        plan: checkedPlan(item.plan),
        history: readHistory(item.history, skip),
        outcome: item.outcome,
        archivedAt: item.archivedAt,
        ...(item.raceResult !== undefined && { raceResult: checkedRaceResult(item.raceResult) }),
        ...(item.end !== undefined && { end: checkedDate(item.end) }),
      };
    });
    if ('value' in read) kept.push(read.value);
    else skip(`pastPlan ${id}`, read.error);
  });
  return kept;
}

function checkedDate(v: unknown): IsoDate {
  if (!isDate(v)) throw new TypeError('not a date');
  return v;
}

function readList<T>(items: unknown, kind: string, check: (v: unknown) => T, skip: Skip): T[] {
  if (!Array.isArray(items)) return [];
  const kept: T[] = [];
  items.forEach((item, i) => {
    const id = isRecord(item) && typeof item.id === 'string' ? item.id : String(i);
    const read = attempt(() => check(item));
    if ('value' in read) kept.push(read.value);
    else skip(`${kind} ${id}`, read.error);
  });
  return kept;
}

export function readExport(json: unknown, today: IsoDate): { data: CoachData; skipped: string[] } {
  if (!isRecord(json) || !FORMATS.includes(json.format))
    throw new Error('Not a Plan Says Run export file.');
  const { version } = json;
  if (!Number.isInteger(version) || (version as number) < 1) {
    throw new Error('Not a valid export version.');
  }
  if ((version as number) < FIRST_VERSION) {
    throw new Error(
      "This file is from an earlier test version of Plan Says Run and can't be read.",
    );
  }
  if ((version as number) > LATEST_VERSION) {
    throw new Error(
      `Export version ${String(version)} is newer than this connector reads (${LATEST_VERSION}).`,
    );
  }
  const skipped: string[] = [];
  const skip: Skip = (what, error) => skipped.push(`${what}: ${error}`);
  const once = <T>(what: string, read: () => T): T | undefined => {
    const result = attempt(read);
    if ('error' in result) {
      skip(what, result.error);
      return undefined;
    }
    return result.value;
  };

  const settings = isRecord(json.settings) ? json.settings : {};
  const unit = settings.unit === 'mi' ? 'mi' : 'km';
  if (![undefined, null, 'km', 'mi'].includes(settings.unit as string | null | undefined)) {
    skip('unit', `${String(settings.unit)} is not km or mi`);
  }
  const hr = once('heartRate', () => checkHrSetting(settings.heartRate ?? {}, today)) ?? {};

  const training = isRecord(json.training) ? json.training : undefined;
  const current =
    training &&
    once('plan', () => {
      if (typeof training.id !== 'string') throw new TypeError('no plan id');
      return { id: training.id, plan: checkedPlan(training.plan) };
    });
  let chain: ChainState | undefined;
  if (training && current) {
    const next = isRecord(training.next)
      ? once('next plan', () => checkedNext(training.next))
      : undefined;
    const lined =
      training.linedUp === undefined
        ? undefined
        : once('linedUp', () => checkedRequest(training.linedUp));
    const raceResult =
      training.raceResult === undefined
        ? undefined
        : once('raceResult', () => checkedRaceResult(training.raceResult));
    chain = {
      current: { plan: current.plan, history: readHistory(training.history, skip) },
      currentId: current.id,
      fallback: training.fallback === true,
      goalDismissed: training.goalDismissed === true,
      ...(next && { next }),
      ...(lined && { lined }),
      ...(raceResult && { raceResult }),
      ...(typeof training.racePlanId === 'string' && { raceId: training.racePlanId }),
    };
  }

  const runs = readList<RunRecord>(
    json.runs,
    'run',
    (item) => {
      // bests is derived from the track; the engine recomputes it
      const fields = { ...(item as Record<string, unknown>) };
      delete fields.bests;
      return checkRunRecord(fields);
    },
    skip,
  );
  const startTimes =
    json.startTimes === undefined
      ? undefined
      : once('startTimes', () => checkStartTimes(json.startTimes));
  const doc: TrainingDocument = {
    ...(chain && { chain }),
    pastPlans: readPastPlans(json.pastPlans, skip),
    fitness: once('fitness', () => checkFitnessLog(json.fitness ?? [])) ?? [],
    runs: runs.map(summarize),
    activities: readList<ActivityRecord>(json.activities, 'activity', checkActivityRecord, skip),
    unit,
    hr,
    ...(startTimes !== undefined && { startTimes }),
  };
  const tracks = new Map(runs.map((r) => [r.id, r.track]));
  return { data: { doc, today, waiting: [], tracks }, skipped };
}
