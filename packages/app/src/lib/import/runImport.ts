import { countsForPaceCheck, isInstant, logFor, paceCheck } from '@openrun/engine';
import type { IsoDate, Plan, RunRecord, RunSummary } from '@openrun/engine';
import {
  ImportInvariantError,
  applyOperation,
  emptyDocument,
  makeOperation,
  runAt,
} from '@openrun/training';
import type { ImportInput, ImportOutcome, ImportState, TrainingDocument } from '@openrun/training';
import type { Notice, RunImportPlugin } from '@openrun/capacitor-watch';
import { localToday } from '../dates';
import { newId } from '../planStore';
import type { PlanStorage } from '../planStore';
import { toHash } from '../route';
import { readSent } from '../watch/sync';
import { loadImportState } from './importState';

export type Chain = { current: Plan; next?: Plan };

// The archive ids of the plans of a chain
export type ChainIds = { current: string; next?: string };

export type PassResult = {
  plan: Plan;
  // The follower, when the pass changed it
  next?: Plan;
  // Moves in the current plan; a move in the follower has no undo, as the follower has no history
  moved: readonly { sessionId: string }[];
  notices: Notice[];
  handledWorkoutIds: readonly string[];
  handledPlanIds: readonly string[];
  // At most one per acknowledged run; none when the core fields are invalid.
  records: readonly RunRecord[];
  // The sent record is unreadable and found runs were held back for it
  waiting: boolean;
  // Workouts the watch could not read; they come back on a later pass
  failed: number;
  state: ImportState;
};
type Deps = {
  plugin: Pick<RunImportPlugin, 'foundRuns' | 'efforts'>;
  storage: Pick<PlanStorage, 'getItem' | 'setItem'>;
};

// What an import needs from Health and the phone: the found runs with the day each ended, the sent
// record, the import state and the Watch ratings. The ratings are read for every found run and
// every workout the state names, except in record-only mode, which changes no log.
export async function gatherImport(
  deps: Deps,
  today: IsoDate,
  recordOnly: boolean,
): Promise<{ input: ImportInput; failed: number }> {
  const { sent, readable } = readSent(deps.storage);
  if (!readable) {
    console.warn(
      'The record of workouts sent to the watch is unreadable; runs wait for a later pass',
    );
  }
  const { fromWatch, treadmill } = loadImportState(deps.storage);
  const { runs, failed, unreadable } = await deps.plugin.foundRuns();
  const workoutIds = [
    ...new Set([
      ...runs.map((r) => r.workoutId),
      ...fromWatch.map((f) => f.workoutId),
      ...treadmill.flatMap((t) => (t.workoutId === undefined ? [] : [t.workoutId])),
    ]),
  ];
  const { efforts } =
    recordOnly || workoutIds.length === 0
      ? { efforts: [] }
      : await deps.plugin.efforts({ workoutIds });
  return {
    input: {
      runs: runs.map((run) => ({
        ...run,
        date: isInstant(run.end) ? localToday(new Date(run.end)) : today,
      })),
      unreadable: unreadable.map((run) => {
        const ended = Date.parse(run.end);
        return { ...run, date: Number.isNaN(ended) ? today : localToday(new Date(ended)) };
      }),
      sent: readable ? sent : 'unreadable',
      recordOnly,
      fromWatch,
      treadmill,
      efforts,
      moveEntryId: newId(new Date()),
    },
    failed,
  };
}

const workoutRoute = (sessionId: string, date: IsoDate) =>
  toHash({ name: 'workout', id: sessionId }, date);

// A notice per session: the effort question, the treadmill speeds, a run that couldn't be logged,
// and a pace suggestion the import brought or turned
export function noticesOf(
  before: TrainingDocument,
  after: TrainingDocument,
  outcome: ImportOutcome,
  today: IsoDate,
): Notice[] {
  const chain = after.chain;
  if (before.chain === undefined || chain === undefined) {
    throw new ImportInvariantError('No plan around the import');
  }
  const planOf = (key: 'current' | 'next'): Plan => {
    const plan = key === 'current' ? chain.current.plan : chain.next?.plan;
    if (plan === undefined) throw new ImportInvariantError(`No ${key} plan after the import`);
    return plan;
  };
  const notices = new Map<string, Notice>();
  const notice = (sessionId: string, title: string, body: string, route: string) =>
    notices.set(sessionId, { id: `run-${sessionId}`, title, body, route });
  for (const { key, sessionId, date } of outcome.imported) {
    const plan = planOf(key);
    const session = runAt(plan, sessionId);
    if (countsForPaceCheck(session) && logFor(plan, sessionId)?.effort === undefined) {
      notice(
        sessionId,
        'How did it feel?',
        `Add the effort for ${session.name}.`,
        workoutRoute(sessionId, date),
      );
    }
  }
  for (const { key, sessionId, date } of outcome.newTreadmill) {
    notice(
      sessionId,
      'Log your treadmill run',
      `Add the speeds you ran for ${runAt(planOf(key), sessionId).name}.`,
      workoutRoute(sessionId, date),
    );
  }
  for (const { workoutId, date } of outcome.unlogged) {
    notices.set(`unlogged-${workoutId}`, {
      id: `unlogged-${workoutId}`,
      title: "Couldn't log your run",
      body: "openRun couldn't fit it into your plan. Log it by hand.",
      route: toHash({ name: 'plan' }, date),
    });
  }
  const was = paceCheck(before.chain.current.plan, today)?.suggestion;
  const now = paceCheck(chain.current.plan, today)?.suggestion;
  const last = outcome.logged.at(-1);
  if (last !== undefined && now !== undefined && now.direction !== was?.direction) {
    notice(
      last,
      'New pace suggestion',
      `Your recent runs suggest ${now.direction === 'up' ? 'faster' : 'slower'} paces. Have a look.`,
      toHash({ name: 'today' }, today),
    );
  }
  return [...notices.values()];
}

// A document built from the chain and the stored run ids, so the pass runs through the training
// operation. The follower counts as lined up so a rebuild keeps it.
function documentOf(start: Chain, ids: ChainIds, storedIds: ReadonlySet<string>): TrainingDocument {
  const { current, next } = start;
  if (next !== undefined && ids.next === undefined) {
    throw new ImportInvariantError('No id of the next plan');
  }
  return {
    ...emptyDocument,
    chain: {
      current: { plan: current, history: [] },
      currentId: ids.current,
      fallback: false,
      goalDismissed: false,
      ...(next !== undefined &&
        ids.next !== undefined && {
          next: { plan: next, lined: true, id: ids.next },
          lined: next.request,
        }),
    },
    unit: current.request.unit ?? 'km',
    runs: [...storedIds].map((id) => ({ id }) as RunSummary),
  };
}

// Logs the finished runs the watch found, refreshes Watch efforts and picks a notice per session.
// Saves nothing: the caller saves the result before it acknowledges the handled runs.
export async function importPass(
  deps: Deps,
  start: Chain,
  ids: ChainIds,
  today: IsoDate,
  options: { recordOnly?: boolean; storedIds?: ReadonlySet<string> } = {},
): Promise<PassResult> {
  const { input, failed } = await gatherImport(deps, today, options.recordOnly === true);
  const before = documentOf(start, ids, options.storedIds ?? new Set());
  const op = makeOperation(
    { op: 'importRuns', args: input },
    { today, at: new Date().toISOString() },
    [],
  );
  const { doc: after, outcome } = applyOperation(before, op);
  if (outcome.kind !== 'import' || after.chain === undefined) {
    throw new ImportInvariantError('The import gave no import outcome');
  }
  for (const warning of outcome.warnings) console.warn(warning);
  const { chain } = after;
  return {
    plan: chain.current.plan,
    ...(outcome.followerChanged && chain.next && { next: chain.next.plan }),
    moved: outcome.moved,
    notices: noticesOf(before, after, outcome, today),
    handledWorkoutIds: outcome.handledWorkoutIds,
    handledPlanIds: outcome.handledPlanIds,
    records: outcome.records,
    waiting: outcome.waiting,
    failed,
    state: outcome.state,
  };
}
