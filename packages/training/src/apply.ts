import {
  InvalidRequestError,
  checkRunSummary,
  dismissActivitySuggestion,
  dismissMissedSuggestion,
  dismissPaceSuggestion,
  dismissSkipSuggestion,
  logFor,
  logSession,
  withRepKph,
} from '@openrun/engine';
import type { FitnessCause, Plan, RunSummary, SessionLog } from '@openrun/engine';
import { withCurrent } from './chain.js';
import type { TrainingDocument } from './document.js';
import { fitnessAfter } from './fitness.js';
import { chainOf, proposalOf } from './operation.js';
import type { Operation } from './operation.js';
import { applyProposal, undoTo, updatePlan } from './plan.js';
import type { ChainState } from './plan.js';

export type Outcome = { readonly kind: 'none' };

const NONE: Outcome = { kind: 'none' };

type Dismissal = Extract<Operation, { op: 'dismissSuggestion' }>;

function dismissed(plan: Plan, op: Dismissal): Plan {
  const { args, today, waiting } = op;
  switch (args.kind) {
    case 'pace':
      return dismissPaceSuggestion(plan, today);
    case 'skip':
      return dismissSkipSuggestion(plan, today);
    case 'missed':
      return dismissMissedSuggestion(plan, today, waiting);
    case 'activity':
      return dismissActivitySuggestion(plan, args.sessionId);
  }
}

// Treadmill speeds typed for a recorded run also go into that run's snapshot; speeds the snapshot
// cannot take leave the run as it is
function withTypedSpeeds(
  runs: readonly RunSummary[],
  log: SessionLog | undefined,
): readonly RunSummary[] {
  if (log?.where !== 'treadmill' || log.repKph === undefined) return runs;
  const record = runs.find((r) => r.id === log.runId);
  if (record?.planned === undefined) return runs;
  let withSpeeds: RunSummary;
  try {
    withSpeeds = checkRunSummary(withRepKph(record, log.repKph, 'treadmill', log.repUnit));
  } catch (e) {
    if (!(e instanceof InvalidRequestError)) throw e;
    return runs;
  }
  return runs.map((r) => (r === record ? withSpeeds : r));
}

const planCause = (chain: ChainState): FitnessCause => ({
  kind: 'plan',
  planKind: chain.current.plan.request.kind,
});

export function applyOperation(
  doc: TrainingDocument,
  op: Operation,
): { doc: TrainingDocument; outcome: Outcome } {
  const chain = chainOf(doc);
  const { unit } = doc;
  if (unit === undefined) throw new Error('A document with a plan has no unit');
  const written = (
    after: ChainState,
    cause: FitnessCause,
    undone: readonly string[] = [],
  ): TrainingDocument => ({
    ...doc,
    chain: after,
    fitness: fitnessAfter(doc.fitness, after.current.plan, cause, op.today, undone),
  });
  const rewritten = (plan: Plan): ChainState =>
    withCurrent(chain, updatePlan(chain.current, plan), unit);

  switch (op.op) {
    case 'undo': {
      const { history } = chain.current;
      const i = history.findIndex((e) => e.id === op.args.entryId);
      if (i < 0) throw new InvalidRequestError('entryId', 'no change with this id');
      const after = withCurrent(chain, undoTo(chain.current, op.args.entryId, op.waiting), unit);
      const undone = history.slice(0, i + 1).map((e) => e.id);
      return { doc: written(after, planCause(after), undone), outcome: NONE };
    }
    case 'dismissSuggestion': {
      const after = rewritten(dismissed(chain.current.plan, op));
      return { doc: written(after, planCause(after)), outcome: NONE };
    }
    case 'logSession': {
      const plan = logSession(chain.current.plan, op.args.entry, op.today);
      const after = rewritten(plan);
      const runs = withTypedSpeeds(doc.runs, logFor(plan, op.args.entry.sessionId));
      return { doc: { ...written(after, planCause(after)), runs }, outcome: NONE };
    }
    default: {
      const proposal = proposalOf(doc, op, op, op.waiting);
      const current = applyProposal(chain.current, proposal, op.entry, op.at);
      const after = withCurrent(chain, current, unit);
      const cause: FitnessCause = { kind: 'change', label: op.entry.label, changeId: op.entry.id };
      return { doc: written(after, cause), outcome: NONE };
    }
  }
}
