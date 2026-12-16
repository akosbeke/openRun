import { InvalidRequestError, checkHrSetting, readableLog } from '@openrun/engine';
import type {
  DistanceUnit,
  FitnessEntry,
  HrSetting,
  IsoDate,
  Plan,
  PlanRequest,
  RaceResult,
  RunSummary,
} from '@openrun/engine';
import type { Theme } from '@openrun/capacitor-watch';
import { loadWholeArchive } from '../archiveStore';
import type { ArchivedPlan } from '../archiveStore';
import { loadFitnessLog } from '../fitnessLog';
import { HR_KEY } from '../hrSetting';
import { MAX_HISTORY, PLAN_KEY, isPlan, isRecord, loadPlan } from '../planStore';
import type { ChainState, HistoryEntry, PlanStorage } from '../planStore';
import { loadRuns } from '../runStore';
import { loadTheme } from '../theme';
import { loadUnit } from '../unit';

export type Missing = {
  readonly kind:
    | 'storedFiles'
    | 'plan'
    | 'nextPlan'
    | 'linedUp'
    | 'raceResult'
    | 'history'
    | 'log'
    | 'pastPlans'
    | 'pastPlan'
    | 'fitness'
    | 'heartRate'
    | 'runs'
    | 'run'
    | 'track';
  readonly id?: string; // pastPlan, track
  readonly count?: number; // history, log, run
};

export type ExportTraining = {
  readonly id: string; // ChainState.currentId
  readonly plan: Plan;
  readonly history: readonly HistoryEntry[];
  readonly fallback: boolean;
  readonly goalDismissed: boolean;
  readonly next?: { readonly id: string; readonly plan: Plan; readonly linedUp: boolean };
  readonly linedUp?: PlanRequest;
  readonly raceResult?: RaceResult;
  readonly racePlanId?: string; // ChainState.raceId
};

export type ExportSnapshot = {
  readonly settings: {
    readonly unit: DistanceUnit | null; // null: never chosen
    readonly theme: Theme;
    readonly heartRate: HrSetting;
  };
  readonly training: ExportTraining | null;
  readonly pastPlans: readonly ArchivedPlan[];
  readonly fitness: readonly FitnessEntry[];
  readonly runs: readonly RunSummary[];
  readonly missing: readonly Missing[];
};

type Storage = { getItem(key: string): string | null; loaded(): boolean };

// The loaders repair and copy aside while loading; an export must change nothing
const readOnly = (storage: Storage): PlanStorage => ({
  getItem: (key) => storage.getItem(key),
  setItem: () => true,
  removeItem: () => undefined,
});

// The loaders only warn about what they leave out, so the stored document is compared with the
// loaded state
function trainingGaps(raw: unknown, chain: ChainState): Missing[] {
  if (!isRecord(raw)) return [];
  const missing: Missing[] = [];
  const stored = Array.isArray(raw.history) ? raw.history : [];
  const lostHistory = Math.min(stored.length, MAX_HISTORY) - chain.current.history.length;
  if (lostHistory > 0) missing.push({ kind: 'history', count: lostHistory });
  const keptIds = new Set(chain.current.history.map((e) => e.id));
  const keptBefore = stored.flatMap((e: unknown) =>
    isRecord(e) && typeof e.id === 'string' && keptIds.has(e.id) ? [e.before] : [],
  );
  const rawNext = isRecord(raw.next) ? raw.next.plan : undefined;
  const logPlans = [raw.plan, ...(chain.next ? [rawNext] : []), ...keptBefore].filter(isPlan);
  const lostLog = logPlans.reduce((sum, plan) => sum + readableLog(plan).dropped, 0);
  if (lostLog > 0) missing.push({ kind: 'log', count: lostLog });
  if (raw.next !== undefined && !chain.next) missing.push({ kind: 'nextPlan' });
  if (raw.lined !== undefined && !chain.lined) missing.push({ kind: 'linedUp' });
  if (raw.raceResult !== undefined && !chain.raceResult) missing.push({ kind: 'raceResult' });
  return missing;
}

function readHeartRate(storage: Storage, today: IsoDate): HrSetting | undefined {
  const stored = storage.getItem(HR_KEY);
  if (stored === null) return {};
  try {
    return checkHrSetting(JSON.parse(stored), today);
  } catch (e) {
    if (e instanceof InvalidRequestError || e instanceof SyntaxError) return undefined;
    throw e;
  }
}

export function collectExport(storage: Storage, today: IsoDate): ExportSnapshot {
  const missing: Missing[] = [];
  if (!storage.loaded()) missing.push({ kind: 'storedFiles' });
  const safe = readOnly(storage);

  const loaded = loadPlan(safe);
  let training: ExportTraining | null = null;
  if (loaded.status === 'invalid') missing.push({ kind: 'plan' });
  else if (loaded.status === 'ok') {
    const stored = storage.getItem(PLAN_KEY);
    if (stored !== null) missing.push(...trainingGaps(JSON.parse(stored), loaded));
    training = {
      id: loaded.currentId,
      plan: loaded.current.plan,
      history: loaded.current.history,
      fallback: loaded.fallback,
      goalDismissed: loaded.goalDismissed,
      ...(loaded.next && {
        next: { id: loaded.next.id, plan: loaded.next.plan, linedUp: loaded.next.lined },
      }),
      ...(loaded.lined && { linedUp: loaded.lined }),
      ...(loaded.raceResult && { raceResult: loaded.raceResult }),
      ...(loaded.raceId !== undefined && { racePlanId: loaded.raceId }),
    };
  }

  const archive = loadWholeArchive(safe);
  if (!archive.indexReadable) missing.push({ kind: 'pastPlans' });
  for (const id of archive.droppedIds) missing.push({ kind: 'pastPlan', id });

  const fitnessLog = loadFitnessLog(safe);
  if (fitnessLog.kind === 'rejected') missing.push({ kind: 'fitness' });

  const heartRate = readHeartRate(storage, today);
  if (heartRate === undefined) missing.push({ kind: 'heartRate' });

  const { runs, dropped, indexReadable } = loadRuns(safe);
  if (!indexReadable) missing.push({ kind: 'runs' });
  else if (dropped > 0) missing.push({ kind: 'run', count: dropped });

  return {
    settings: {
      unit: loadUnit(storage) ?? null,
      theme: loadTheme(storage),
      heartRate: heartRate ?? {},
    },
    training,
    pastPlans: archive.entries,
    fitness: fitnessLog.kind === 'ok' ? fitnessLog.log : [],
    runs,
    missing,
  };
}

// Something other than the current plan is stored
export function hasOtherData(snapshot: ExportSnapshot): boolean {
  return snapshot.runs.length > 0 || snapshot.pastPlans.length > 0 || snapshot.fitness.length > 0;
}
