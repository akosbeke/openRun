import { InvalidRequestError, checkHrSetting, readableLog } from '@plansays/engine';
import type {
  ActivityRecord,
  DistanceUnit,
  FitnessEntry,
  HrSetting,
  IsoDate,
  Plan,
  PlanRequest,
  RaceResult,
  RunSummary,
} from '@plansays/engine';
import type { Theme } from '@plansays/capacitor-watch';
import type { Language } from '@plansays/text';
import { loadActivities } from '../activityStore';
import { archiveKey, loadWholeArchive } from '../archiveStore';
import { MAX_HISTORY } from '@plansays/training';
import type { ArchivedPlan, ChainState, HistoryEntry, StartTimes } from '@plansays/training';
import { loadFitnessLog } from '../fitnessLog';
import { HR_KEY } from '../hrSetting';
import { LANGUAGE_KEY, loadLanguage } from '../language';
import { isPlan, isRecord, readHistory } from '@plansays/training';
import { PLAN_KEY, loadPlan } from '../planStore';
import type { PlanStorage } from '../planStore';
import { loadRuns } from '../runStore';
import { loadStartTimes } from '../startTimeStore';
import { THEME_KEY, loadTheme } from '../theme';
import { UNIT_KEY, loadUnit } from '../unit';

export type Missing = {
  readonly kind:
    | 'storedFiles'
    | 'plan'
    | 'nextPlan'
    | 'linedUp'
    | 'raceResult'
    | 'racePlanId'
    | 'history'
    | 'log'
    | 'pastPlans'
    | 'pastPlan'
    | 'fitness'
    | 'startTimes'
    | 'unit'
    | 'theme'
    | 'language'
    | 'heartRate'
    | 'runs'
    | 'run'
    | 'activities'
    | 'activity'
    | 'track';
  // pastPlan, track; history, log and raceResult: the past plan they belong to, none for the
  // current or next plan
  readonly id?: string;
  readonly count?: number; // history, log, run, activity: how many entries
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
    readonly language?: Language | null; // null: that of the device; left out: not known
    readonly heartRate: HrSetting;
  };
  readonly training: ExportTraining | null;
  readonly pastPlans: readonly ArchivedPlan[];
  readonly fitness: readonly FitnessEntry[];
  readonly startTimes?: StartTimes; // of the sessions in training and pastPlans
  readonly runs: readonly RunSummary[];
  readonly activities: readonly ActivityRecord[];
  readonly missing: readonly Missing[];
};

type Storage = { getItem(key: string): string | null; loaded(): boolean };

// The loaders repair and copy aside while loading; an export must change nothing
const readOnly = (storage: Storage): PlanStorage => ({
  getItem: (key) => storage.getItem(key),
  setItem: () => true,
  removeItem: () => undefined,
});

// What a plan document lost in loading: history entries, and log entries in the plan, in a plan
// that follows it (nextPlan) and in the history entries kept. id names a past plan
function documentGaps(
  raw: Record<string, unknown>,
  history: readonly HistoryEntry[],
  nextPlan: unknown,
  id?: string,
): Missing[] {
  const missing: Missing[] = [];
  const named = id === undefined ? {} : { id };
  const stored = Array.isArray(raw.history) ? raw.history : [];
  const lostHistory = Math.min(stored.length, MAX_HISTORY) - history.length;
  if (lostHistory > 0) missing.push({ kind: 'history', ...named, count: lostHistory });
  const lostLog =
    [raw.plan, nextPlan].filter(isPlan).reduce((sum, plan) => sum + readableLog(plan).dropped, 0) +
    readHistory(stored).logDropped;
  if (lostLog > 0) missing.push({ kind: 'log', ...named, count: lostLog });
  return missing;
}

// The loaders only warn about what they leave out, so the stored document is compared with the
// loaded state
function trainingGaps(raw: unknown, chain: ChainState): Missing[] {
  if (!isRecord(raw)) return [];
  const rawNext = isRecord(raw.next) && chain.next ? raw.next.plan : undefined;
  const missing = documentGaps(raw, chain.current.history, rawNext);
  if (raw.next !== undefined && !chain.next) missing.push({ kind: 'nextPlan' });
  if (raw.lined !== undefined && !chain.lined) missing.push({ kind: 'linedUp' });
  if (raw.raceResult !== undefined && !chain.raceResult) missing.push({ kind: 'raceResult' });
  if (raw.raceId !== undefined && chain.raceId === undefined) missing.push({ kind: 'racePlanId' });
  return missing;
}

function pastPlanGaps(storage: Storage, entry: ArchivedPlan): Missing[] {
  const raw: unknown = JSON.parse(storage.getItem(archiveKey(entry.id)) ?? 'null');
  if (!isRecord(raw)) return [];
  const missing = documentGaps(raw, entry.history, undefined, entry.id);
  if (raw.raceResult !== undefined && !entry.raceResult) {
    missing.push({ kind: 'raceResult', id: entry.id });
  }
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

function trainingOf(chain: ChainState): ExportTraining {
  const {
    current,
    currentId,
    fallback,
    goalDismissed,
    next,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    nextError, // the errors are left out: the app works them out again
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    extendError,
    lined,
    raceResult,
    raceId,
    ...unhandled
  } = chain;
  // A type error here: export the new field, or name it above and in docs/DATA_FORMAT.md
  unhandled satisfies Record<string, never>;
  return {
    id: currentId,
    plan: current.plan,
    history: current.history,
    fallback,
    goalDismissed,
    ...(next && { next: { id: next.id, plan: next.plan, linedUp: next.lined } }),
    ...(lined && { linedUp: lined }),
    ...(raceResult && { raceResult }),
    ...(raceId !== undefined && { racePlanId: raceId }),
  };
}

export function chainOf(training: ExportTraining): ChainState {
  return {
    current: { plan: training.plan, history: training.history },
    currentId: training.id,
    fallback: training.fallback,
    goalDismissed: training.goalDismissed,
    ...(training.next !== undefined && {
      next: { plan: training.next.plan, lined: training.next.linedUp, id: training.next.id },
    }),
    ...(training.linedUp !== undefined && { lined: training.linedUp }),
    ...(training.raceResult !== undefined && { raceResult: training.raceResult }),
    ...(training.racePlanId !== undefined && { raceId: training.racePlanId }),
  };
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
    training = trainingOf(loaded);
  }

  const archive = loadWholeArchive(safe);
  if (!archive.indexReadable) missing.push({ kind: 'pastPlans' });
  for (const id of archive.droppedIds) missing.push({ kind: 'pastPlan', id });
  for (const entry of archive.entries) missing.push(...pastPlanGaps(storage, entry));

  const fitnessLog = loadFitnessLog(safe);
  if (fitnessLog.kind === 'rejected') missing.push({ kind: 'fitness' });

  const startTimes = loadStartTimes(storage);
  if (startTimes === 'unreadable') missing.push({ kind: 'startTimes' });

  const unit = loadUnit(storage) ?? null;
  const storedUnit = storage.getItem(UNIT_KEY);
  if (storedUnit !== null && storedUnit !== unit) missing.push({ kind: 'unit' });
  const theme = loadTheme(storage);
  const storedTheme = storage.getItem(THEME_KEY);
  if (storedTheme !== null && storedTheme !== theme) missing.push({ kind: 'theme' });
  const language = loadLanguage(storage);
  const rawLanguage = storage.getItem(LANGUAGE_KEY);
  const languageLost = rawLanguage !== null && rawLanguage !== language;
  if (languageLost) missing.push({ kind: 'language' });
  const heartRate = readHeartRate(storage, today);
  if (heartRate === undefined) missing.push({ kind: 'heartRate' });

  const { runs, dropped, indexReadable } = loadRuns(safe);
  if (!indexReadable) missing.push({ kind: 'runs' });
  else if (dropped > 0) missing.push({ kind: 'run', count: dropped });

  const stored = loadActivities(safe);
  if (!stored.readable) missing.push({ kind: 'activities' });
  else if (stored.dropped > 0) missing.push({ kind: 'activity', count: stored.dropped });

  return {
    settings: {
      unit,
      theme,
      ...(!languageLost && { language: language === 'device' ? null : language }),
      heartRate: heartRate ?? {},
    },
    training,
    pastPlans: archive.entries,
    fitness: fitnessLog.kind === 'ok' ? fitnessLog.log : [],
    ...(startTimes !== undefined && startTimes !== 'unreadable' && { startTimes }),
    runs,
    activities: stored.activities,
    missing,
  };
}

// Something other than the current plan is stored
export function hasOtherData(snapshot: ExportSnapshot): boolean {
  return (
    snapshot.runs.length > 0 ||
    snapshot.activities.length > 0 ||
    snapshot.pastPlans.length > 0 ||
    snapshot.fitness.length > 0
  );
}

// For data that doesn't say which language was chosen
export function withoutLanguage(snapshot: ExportSnapshot): ExportSnapshot {
  const { unit, theme, heartRate } = snapshot.settings;
  return { ...snapshot, settings: { unit, theme, heartRate } };
}
