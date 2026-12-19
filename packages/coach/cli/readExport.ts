import {
  InvalidRequestError,
  PlanInvariantError,
  checkActivityRecord,
  checkFitnessLog,
  checkHrSetting,
  checkPlan,
  checkRunRecord,
  isInstant,
  validateRequest,
} from '@openrun/engine';
import type { ActivityRecord, IsoDate, Plan, RaceResult, RunRecord } from '@openrun/engine';
import type { CoachData, HistoryItem, PastPlan } from '../src/data.js';

const FORMAT = 'openrun-export';
const LATEST_VERSION = 4;
const LABEL_MAX = 200;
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
  if (e instanceof TypeError || e instanceof RangeError) return 'malformed';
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

function readHistory(items: unknown, skip: Skip): HistoryItem[] {
  if (!Array.isArray(items)) return [];
  const kept: HistoryItem[] = [];
  items.forEach((item, i) => {
    const id = isRecord(item) && typeof item.id === 'string' ? item.id : String(i);
    const read = attempt((): HistoryItem => {
      if (
        !isRecord(item) ||
        typeof item.id !== 'string' ||
        typeof item.label !== 'string' ||
        typeof item.appliedAt !== 'string' ||
        !isInstant(item.appliedAt)
      ) {
        throw new TypeError('not a change');
      }
      if (item.label.length > LABEL_MAX) {
        throw new InvalidRequestError('label', `is over ${LABEL_MAX} characters`);
      }
      return {
        id: item.id,
        label: item.label,
        appliedAt: item.appliedAt,
        before: checkedPlan(item.before),
      };
    });
    if ('value' in read) kept.push(read.value);
    else skip(`history ${id}`, read.error);
  });
  return kept;
}

function readPastPlans(items: unknown, skip: Skip): PastPlan[] {
  if (!Array.isArray(items)) return [];
  const kept: PastPlan[] = [];
  items.forEach((item, i) => {
    const id = isRecord(item) && typeof item.id === 'string' ? item.id : String(i);
    const read = attempt((): PastPlan => {
      if (
        !isRecord(item) ||
        typeof item.id !== 'string' ||
        (item.outcome !== 'completed' && item.outcome !== 'abandoned')
      ) {
        throw new TypeError('not a past plan');
      }
      return {
        id: item.id,
        plan: checkedPlan(item.plan),
        outcome: item.outcome,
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
  if (!isRecord(json) || json.format !== FORMAT) throw new Error('Not an openRun export file.');
  const { version } = json;
  if (!Number.isInteger(version) || (version as number) < 1) {
    throw new Error('Not a valid export version.');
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
  const hr = once('heartRate', () => checkHrSetting(settings.heartRate ?? {}, today)) ?? {};

  const training = isRecord(json.training) ? json.training : undefined;
  const plan = training && once('plan', () => checkedPlan(training.plan));
  const next = isRecord(training?.next)
    ? once('next plan', () => checkedPlan((training.next as Record<string, unknown>).plan))
    : undefined;
  const raceResult =
    training?.raceResult === undefined
      ? undefined
      : once('raceResult', () => checkedRaceResult(training.raceResult));

  const data: CoachData = {
    today,
    unit,
    history: plan ? readHistory(training?.history, skip) : [],
    waiting: [],
    pastPlans: readPastPlans(json.pastPlans, skip),
    runs: readList<RunRecord>(
      json.runs,
      'run',
      (item) => {
        // bests is derived from the track; the engine recomputes it
        const fields = { ...(item as Record<string, unknown>) };
        delete fields.bests;
        return checkRunRecord(fields);
      },
      skip,
    ),
    activities: readList<ActivityRecord>(json.activities, 'activity', checkActivityRecord, skip),
    fitness: once('fitness', () => checkFitnessLog(json.fitness ?? [])) ?? [],
    hr,
    ...(plan && { plan }),
    ...(next && { next }),
    ...(raceResult && { raceResult }),
  };
  return { data, skipped };
}
