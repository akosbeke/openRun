import {
  InvalidRequestError,
  checkRunSummary,
  dismissActivitySuggestion,
  dismissMissedSuggestion,
  dismissPaceSuggestion,
  dismissSkipSuggestion,
  generatePlan,
  logFor,
  logSession,
  withRepKph,
} from '@openrun/engine';
import type {
  DistanceUnit,
  FitnessCause,
  IsoDate,
  Plan,
  RunSummary,
  SessionLog,
} from '@openrun/engine';
import {
  advance,
  dismissGoal,
  lineUp,
  rebuildNext,
  removeLined,
  replaceCurrent,
  setRaceResult,
  withCurrent,
} from './chain.js';
import type { TrainingDocument } from './document.js';
import { fitnessAfter } from './fitness.js';
import { chainOf, proposalOf } from './operation.js';
import type { Operation } from './operation.js';
import { applyProposal, newChainState, undoTo, updatePlan } from './plan.js';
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

export class MissingUnitError extends Error {
  override readonly name = 'MissingUnitError';
  constructor() {
    super('A document with a plan has no unit');
  }
}

function unitOf(doc: TrainingDocument): DistanceUnit {
  if (doc.unit === undefined) throw new MissingUnitError();
  return doc.unit;
}

function written(
  doc: TrainingDocument,
  after: ChainState,
  today: IsoDate,
  cause: FitnessCause = planCause(after),
  undone: readonly string[] = [],
): TrainingDocument {
  return {
    ...doc,
    chain: after,
    fitness: fitnessAfter(doc.fitness, after.current.plan, cause, today, undone),
  };
}

// The first plan, or a plan replacing the current one, which is archived
function started(
  doc: TrainingDocument,
  op: Extract<Operation, { op: 'startPlan' }>,
): TrainingDocument {
  const plan = generatePlan(op.args.request);
  const { id, unit } = op.args;
  if (doc.chain === undefined) {
    return { ...written(doc, rebuildNext(newChainState(plan, id), unit), op.today), unit };
  }
  const { state, archived } = replaceCurrent(doc.chain, plan, id, op.at, unit);
  return { ...written(doc, state, op.today), pastPlans: [archived, ...doc.pastPlans], unit };
}

type ChainOperation = Exclude<Operation, { op: 'startPlan' | 'setUnit' | 'setHr' }>;

function changed(doc: TrainingDocument, op: ChainOperation): TrainingDocument {
  const chain = chainOf(doc);
  const unit = unitOf(doc);
  const rewritten = (plan: Plan): ChainState =>
    withCurrent(chain, updatePlan(chain.current, plan), unit);

  switch (op.op) {
    case 'undo': {
      const { history } = chain.current;
      const i = history.findIndex((e) => e.id === op.args.entryId);
      if (i < 0) throw new InvalidRequestError('entryId', 'no change with this id');
      const after = withCurrent(chain, undoTo(chain.current, op.args.entryId, op.waiting), unit);
      const undone = history.slice(0, i + 1).map((e) => e.id);
      return written(doc, after, op.today, planCause(after), undone);
    }
    case 'dismissSuggestion':
      return written(doc, rewritten(dismissed(chain.current.plan, op)), op.today);
    case 'logSession': {
      const plan = logSession(chain.current.plan, op.args.entry, op.today);
      const runs = withTypedSpeeds(doc.runs, logFor(plan, op.args.entry.sessionId));
      return { ...written(doc, rewritten(plan), op.today), runs };
    }
    case 'lineUp':
      return written(doc, lineUp(chain, op.args.request, op.today, unit), op.today);
    case 'removeLined':
      return written(doc, removeLined(chain, unit), op.today);
    case 'dismissGoal':
      return written(doc, dismissGoal(chain), op.today);
    case 'setRaceResult': {
      const { result } = op.args;
      const after = setRaceResult(chain, result, op.today, op.waiting, unit);
      // During the recovery the race plan is archived already, so its entry takes the result too
      const { raceId } = chain;
      const onRace = chain.current.plan.request.kind === 'recovery' && raceId !== undefined;
      const pastPlans = onRace
        ? doc.pastPlans.map((e) =>
            e.id === raceId && e.plan.request.kind === 'race' ? { ...e, raceResult: result } : e,
          )
        : doc.pastPlans;
      return { ...written(doc, after, op.today, { kind: 'raceResult' }), pastPlans };
    }
    case 'advance': {
      const { state, archived } = advance(chain, op.today, op.at, unit);
      if (state === chain) return doc;
      return {
        ...written(doc, state, op.today),
        pastPlans: [...archived].reverse().concat(doc.pastPlans),
      };
    }
    default: {
      const proposal = proposalOf(doc, op, { today: op.today }, op.waiting);
      const current = applyProposal(chain.current, proposal, op.entry, op.at);
      const cause: FitnessCause = { kind: 'change', label: op.entry.label, changeId: op.entry.id };
      return written(doc, withCurrent(chain, current, unit), op.today, cause);
    }
  }
}

export function applyOperation(
  doc: TrainingDocument,
  op: Operation,
): { doc: TrainingDocument; outcome: Outcome } {
  switch (op.op) {
    case 'startPlan':
      return { doc: started(doc, op), outcome: NONE };
    case 'setUnit': {
      const { unit } = op.args;
      const { chain } = doc;
      if (chain === undefined) return { doc: { ...doc, unit }, outcome: NONE };
      const after = withCurrent(chain, chain.current, unit);
      return { doc: { ...written(doc, after, op.today), unit }, outcome: NONE };
    }
    case 'setHr':
      return { doc: { ...doc, hr: op.args.setting }, outcome: NONE };
    default:
      return { doc: changed(doc, op), outcome: NONE };
  }
}
