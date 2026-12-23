import type { IsoDate, Plan, RunRecord, RunSummary } from '@plansays/engine';
import {
  ImportInvariantError,
  applyOperation,
  emptyDocument,
  makeOperation,
} from '@plansays/training';
import type { ImportState, TrainingDocument } from '@plansays/training';
import type { Notice, RunImportPlugin } from '@plansays/capacitor-watch';
import { textFor } from '@plansays/text';
import { newId } from '../lib/planStore';
import type { PlanStorage } from '../lib/planStore';
import { gatherImport, noticesOf } from '../lib/import/runImport';

type Chain = { current: Plan; next?: Plan };
type ChainIds = { current: string; next?: string };

// One import pass as the app runs it, without the store: gathers from the plugin, applies the
// import operation to a document of the chain and the stored run ids, and returns what changed
export type PassResult = {
  plan: Plan;
  // The follower, when the pass changed it
  next?: Plan;
  moved: readonly { sessionId: string }[];
  notices: Notice[];
  handledWorkoutIds: readonly string[];
  handledPlanIds: readonly string[];
  records: readonly RunRecord[];
  waiting: boolean;
  failed: number;
  state: ImportState;
};

// The follower counts as lined up so a rebuild keeps it
function documentOf(start: Chain, ids: ChainIds, storedIds: ReadonlySet<string>): TrainingDocument {
  const { current, next } = start;
  if (next !== undefined && ids.next === undefined) throw new Error('No id of the next plan');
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

export async function importPass(
  deps: {
    plugin: Pick<RunImportPlugin, 'foundRuns' | 'efforts'>;
    storage: Pick<PlanStorage, 'getItem' | 'setItem'>;
  },
  start: Chain,
  ids: ChainIds,
  today: IsoDate,
  options: { recordOnly?: boolean; storedIds?: ReadonlySet<string> } = {},
): Promise<PassResult> {
  const { input, failed } = await gatherImport(
    { ...deps, unsaved: undefined },
    today,
    options.recordOnly === true,
  );
  const before = documentOf(start, ids, options.storedIds ?? new Set());
  const now = new Date();
  const op = makeOperation(
    { op: 'importRuns', args: { ...input, moveEntryId: newId(now) } },
    { today, at: now.toISOString() },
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
    notices: noticesOf(before, after, outcome, today, textFor('en')),
    handledWorkoutIds: outcome.handledWorkoutIds,
    handledPlanIds: outcome.handledPlanIds,
    records: outcome.records,
    waiting: outcome.waiting,
    failed,
    state: outcome.state,
  };
}
