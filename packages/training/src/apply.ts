import {
  InvalidRequestError,
  chainEnd,
  checkRunSummary,
  dismissActivitySuggestion,
  dismissMissedSuggestion,
  dismissPaceSuggestion,
  dismissSkipSuggestion,
  generatePlan,
  linkRun,
  logDay,
  logFor,
  logSession,
  summarize,
  unlinkLog,
  withCopies,
  withRepKph,
} from '@plansays/engine';
import type {
  ActivityRecord,
  ChangeNote,
  DistanceUnit,
  FitnessCause,
  IsoDate,
  Plan,
  RunRecord,
  RunSummary,
  SessionLog,
} from '@plansays/engine';
import {
  advance,
  dismissGoal,
  lineUp,
  rebuildNext,
  removeLined,
  replaceCurrent,
  setRaceResult,
  withCurrent,
  withNext,
} from './chain.js';
import type { ArchivedPlan } from './archive.js';
import { linkedRunIds } from './document.js';
import type { TrainingDocument } from './document.js';
import { fitnessAfter } from './fitness.js';
import { chainOf, namingOperation, proposalOf } from './operation.js';
import type { Operation } from './operation.js';
import { applyProposal, newChainState, recordChange, undoTo, updatePlan } from './plan.js';
import type { ChainState } from './plan.js';
import { applyDeletions, importRuns, runAt, snapshot } from './runImport.js';
import type { ImportOutcome } from './runImport.js';
import {
  followersStart,
  withStartTime,
  withTimesBefore,
  withTimesFollowing,
} from './startTimes.js';

export type Outcome =
  | { readonly kind: 'none' }
  // Data the log could not use, for the phone's log
  | { readonly kind: 'log'; readonly warnings: readonly string[] }
  | ImportOutcome;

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
// cannot take leave the run as it is, with a warning
function withTypedSpeeds(
  runs: readonly RunSummary[],
  log: SessionLog | undefined,
): { runs: readonly RunSummary[]; warnings: string[] } {
  const kept = { runs, warnings: [] };
  if (log?.where !== 'treadmill' || log.repKph === undefined) return kept;
  const record = runs.find((r) => r.id === log.runId);
  if (record?.planned === undefined) return kept;
  let withSpeeds: RunSummary;
  try {
    withSpeeds = checkRunSummary(withRepKph(record, log.repKph, 'treadmill', log.repUnit));
  } catch (e) {
    if (!(e instanceof InvalidRequestError)) throw e;
    return {
      runs,
      warnings: [`Keeping the run ${record.id} without the typed speeds: ${e.message}`],
    };
  }
  return { runs: runs.map((r) => (r === record ? withSpeeds : r)), warnings: [] };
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

// archivedAt is the instant on the operation, so a change made offline can archive a plan earlier
// than one archived before it arrived. Stable: a new entry stays ahead of an older one at its instant
const newestArchivedFirst = (list: ArchivedPlan[]): ArchivedPlan[] =>
  list.sort((a, b) => Date.parse(b.archivedAt) - Date.parse(a.archivedAt));

// The first plan, or a plan replacing the current one, which is archived
function started(
  doc: TrainingDocument,
  op: Extract<Operation, { op: 'startPlan' }>,
): TrainingDocument {
  const { id, unit } = op.args;
  // A plan's id keys its archive entry, so it is new
  if (id === doc.chain?.currentId || doc.pastPlans.some((e) => e.id === id)) {
    throw new InvalidRequestError('id', 'is already the id of a plan');
  }
  const plan = generatePlan(op.args.request);
  if (doc.chain === undefined) {
    return { ...written(doc, rebuildNext(newChainState(plan, id), unit), op.today), unit };
  }
  const { state, archived } = replaceCurrent(doc.chain, plan, id, op.at, unit);
  // A plan archived before, whose chain was not saved after it, is archived again
  const kept = doc.pastPlans.filter((e) => e.id !== archived.id);
  const pastPlans = newestArchivedFirst([archived, ...kept]);
  return { ...written(doc, state, op.today), pastPlans, unit };
}

const newestEndFirst = <T extends { end: string }>(list: T[]): T[] =>
  list.sort((a, b) => Date.parse(b.end) - Date.parse(a.end));

// A record replaces the summary with its id; of records with one id, the last is kept
function withRuns(runs: readonly RunSummary[], records: readonly RunRecord[]): RunSummary[] {
  const latest = new Map(records.map((r) => [r.id, r]));
  const kept = runs.filter((r) => !latest.has(r.id));
  return newestEndFirst([...kept, ...[...latest.values()].map(summarize)]);
}

// A record replaces the activity with its id in place
function withActivities(
  activities: readonly ActivityRecord[],
  records: readonly ActivityRecord[],
): ActivityRecord[] {
  const byId = new Map(activities.map((a) => [a.id, a]));
  for (const record of records) byId.set(record.id, record);
  return newestEndFirst([...byId.values()]);
}

function withoutRuns(
  doc: TrainingDocument,
  op: Extract<Operation, { op: 'deleteRuns' }>,
): TrainingDocument {
  const held = doc.runs.map((r) => r.id);
  const gone = new Set(op.args.ids);
  const runs = doc.runs.filter((r) => !gone.has(r.id));
  if (runs.length === doc.runs.length) return doc;
  const { chain } = doc;
  if (chain === undefined) return { ...doc, runs };
  const unlinked = (plan: Plan) => applyDeletions(plan, held, op.args.ids).plan;
  let after = withCurrent(
    chain,
    updatePlan(chain.current, unlinked(chain.current.plan)),
    unitOf(doc),
  );
  if (after.next !== undefined) {
    const next = unlinked(after.next.plan);
    if (next !== after.next.plan) after = withNext(after, next);
  }
  return { ...written(doc, after, op.today), runs };
}

// A history holds each id once, and the fitness log keeps a change's id after its entry has left
// the history, whether past the cap or with a replaced plan
function checkNewEntry(doc: TrainingDocument, chain: ChainState, id: string, field: string): void {
  if (chain.current.history.some((e) => e.id === id)) {
    throw new InvalidRequestError(field, 'is already in the history');
  }
  if (doc.fitness.some((e) => e.cause.kind === 'change' && e.cause.changeId === id)) {
    throw new InvalidRequestError(field, 'is already the id of a change');
  }
}

// Writes a plan with runs logged in it. A session moved to the day it was run gets an undo entry;
// moved: the session after the move, and its day before
function withRunsLogged(
  doc: TrainingDocument,
  op: Extract<Operation, { op: 'importRuns' | 'linkRun' }>,
  plan: Plan,
  moved: ImportOutcome['moved'][number] | undefined,
): { after: ChainState; cause?: FitnessCause } {
  const chain = chainOf(doc);
  const unit = unitOf(doc);
  if (moved === undefined) {
    return { after: withCurrent(chain, updatePlan(chain.current, plan), unit) };
  }
  const { nameId, date } = runAt(plan, moved.sessionId);
  const { fromDate } = moved;
  const note: ChangeNote = { kind: 'movedToRunDay', session: nameId, fromDate, toDate: date };
  const entry = { id: op.args.moveEntryId, note };
  checkNewEntry(doc, chain, entry.id, 'moveEntryId');
  return {
    after: withCurrent(chain, recordChange(chain.current, plan, entry, op.at), unit),
    cause: { kind: 'change', note, changeId: entry.id },
  };
}

// A follower the import changed is kept as it left it
function imported(
  doc: TrainingDocument,
  op: Extract<Operation, { op: 'importRuns' }>,
): { doc: TrainingDocument; outcome: ImportOutcome } {
  const chain = chainOf(doc);
  const storedIds = new Set(doc.runs.map((r) => r.id));
  const { current, next, outcome } = importRuns(chain, op.args, op.today, storedIds);
  let after = chain;
  let cause: FitnessCause | undefined;
  if (current !== chain.current.plan) {
    ({ after, cause } = withRunsLogged(doc, op, current, outcome.moved[0]));
  }
  if (next !== undefined) after = withNext(after, next);
  const base = after === chain ? doc : written(doc, after, op.today, cause);
  return { doc: { ...base, runs: withRuns(doc.runs, outcome.records) }, outcome };
}

function logged(
  doc: TrainingDocument,
  op: Extract<Operation, { op: 'logSession' }>,
): { doc: TrainingDocument; outcome: Outcome } {
  const chain = chainOf(doc);
  const { entry } = op.args;
  // The speeds of a run done on the treadmill before its planned day
  const day = op.waiting.includes(entry.sessionId) ? logDay(entry.date, op.today) : op.today;
  const plan = logSession(chain.current.plan, entry, day);
  const after = withCurrent(chain, updatePlan(chain.current, plan), unitOf(doc));
  const { runs, warnings } = withTypedSpeeds(doc.runs, logFor(plan, entry.sessionId));
  return { doc: { ...written(doc, after, op.today), runs }, outcome: { kind: 'log', warnings } };
}

// The run keeps the planned name and shape, as an imported one does
function linked(
  doc: TrainingDocument,
  op: Extract<Operation, { op: 'linkRun' }>,
): TrainingDocument {
  const { runId, sessionId, treadmill } = op.args;
  const { current, next } = chainOf(doc);
  const { plan } = current;
  const run = doc.runs.find((r) => r.id === runId);
  if (run === undefined)
    throw new InvalidRequestError('runId', 'is not a stored run', { code: 'link-no-run' });
  const linkedIds = linkedRunIds(doc);
  if (linkedIds.has(runId)) {
    throw new InvalidRequestError('runId', 'is already linked to a session', {
      code: 'link-run-taken',
    });
  }
  if (withCopies(doc.runs, linkedIds).has(runId)) {
    throw new InvalidRequestError('runId', 'is a copy of a run linked to a session', {
      code: 'link-run-copy',
    });
  }
  if (op.waiting.includes(sessionId)) {
    throw new InvalidRequestError('sessionId', 'is waiting for its treadmill speeds', {
      code: 'link-session-waiting',
    });
  }
  const until = next && chainEnd(plan, next.plan);
  const link = linkRun(plan, sessionId, run, op.today, treadmill, op.waiting, until);
  const { sessionId: linkedId, movedFrom } = link;
  const moved = movedFrom && { sessionId: linkedId, fromDate: movedFrom.date };
  const { after, cause } = withRunsLogged(doc, op, link.plan, moved);
  const planned = snapshot(link.plan, runAt(link.plan, linkedId), logFor(link.plan, linkedId));
  const withPlanned = checkRunSummary({ ...run, planned });
  const runs = doc.runs.map((r) => (r === run ? withPlanned : r));
  return { ...written(doc, after, op.today, cause), runs };
}

function withoutPlanned(run: RunSummary): RunSummary {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { planned, ...rest } = run;
  return rest;
}

function unlinked(
  doc: TrainingDocument,
  op: Extract<Operation, { op: 'unlinkRun' }>,
): TrainingDocument {
  const { runId } = op.args;
  const chain = chainOf(doc);
  const { plan } = chain.current;
  if (!plan.log?.some((l) => l.runId === runId)) {
    throw new InvalidRequestError('runId', 'is not linked to a session of the plan', {
      code: 'run-not-linked',
    });
  }
  const after = withCurrent(chain, updatePlan(chain.current, unlinkLog(plan, runId)), unitOf(doc));
  // An imported copy got the planned name too; one another log names keeps it
  const stillLinked = linkedRunIds({ ...doc, chain: after });
  const copies = withCopies(doc.runs, new Set([runId]));
  const runs = doc.runs.map((r) =>
    copies.has(r.id) && !stillLinked.has(r.id) ? withoutPlanned(r) : r,
  );
  return { ...written(doc, after, op.today), runs };
}

type ChainOperation = Exclude<
  Operation,
  {
    op:
      | 'logSession'
      | 'startPlan'
      | 'setUnit'
      | 'setHr'
      | 'setStartTime'
      | 'recordRuns'
      | 'deleteRuns'
      | 'linkRun'
      | 'unlinkRun'
      | 'recordActivities'
      | 'deleteActivities'
      | 'importRuns';
  }
>;

function changed(doc: TrainingDocument, op: ChainOperation): TrainingDocument {
  const chain = chainOf(doc);
  const unit = unitOf(doc);
  const rewritten = (plan: Plan): ChainState =>
    withCurrent(chain, updatePlan(chain.current, plan), unit);

  switch (op.op) {
    case 'undo': {
      const { history } = chain.current;
      const i = history.findIndex((e) => e.id === op.args.entryId);
      if (i < 0)
        throw new InvalidRequestError('entryId', 'no change with this id', {
          code: 'change-not-found',
        });
      const after = withCurrent(chain, undoTo(chain.current, op.args.entryId, op.waiting), unit);
      const undone = history.slice(0, i + 1).map((e) => e.id);
      return written(doc, after, op.today, planCause(after), undone);
    }
    case 'dismissSuggestion':
      return written(doc, rewritten(dismissed(chain.current.plan, op)), op.today);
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
      const advanced = advance(chain, op.today, op.at, unit);
      const { state, archived } = advanced;
      if (state === chain) return doc;
      // A plan archived before, whose chain was not saved after it, is archived again
      const ids = new Set(archived.map((e) => e.id));
      const after = {
        ...written(doc, state, op.today),
        pastPlans: newestArchivedFirst(
          [...archived].reverse().concat(doc.pastPlans.filter((e) => !ids.has(e.id))),
        ),
      };
      const start = followersStart(chain, advanced);
      return start === undefined ? after : withTimesBefore(after, start);
    }
    default: {
      checkNewEntry(doc, chain, op.entry.id, 'entry.id');
      const proposal = proposalOf(doc, op, { today: op.today }, op.waiting);
      const current = applyProposal(chain.current, proposal, op.entry, op.at);
      const cause: FitnessCause = { kind: 'change', note: op.entry.note, changeId: op.entry.id };
      return written(doc, withCurrent(chain, current, unit), op.today, cause);
    }
  }
}

export const applyOperation = (
  doc: TrainingDocument,
  op: Operation,
): { doc: TrainingDocument; outcome: Outcome } => namingOperation(op.op, () => applied(doc, op));

function applied(
  doc: TrainingDocument,
  op: Operation,
): { doc: TrainingDocument; outcome: Outcome } {
  switch (op.op) {
    case 'startPlan':
      return { doc: withTimesBefore(started(doc, op), op.today), outcome: NONE };
    case 'setUnit': {
      const { unit } = op.args;
      const { chain } = doc;
      if (chain === undefined) return { doc: { ...doc, unit }, outcome: NONE };
      const after = withCurrent(chain, chain.current, unit);
      return { doc: { ...written(doc, after, op.today), unit }, outcome: NONE };
    }
    case 'setHr':
      return { doc: { ...doc, hr: op.args.setting }, outcome: NONE };
    case 'setStartTime':
      return { doc: withStartTime(doc, op), outcome: NONE };
    case 'recordRuns':
      return { doc: { ...doc, runs: withRuns(doc.runs, op.args.records) }, outcome: NONE };
    case 'deleteRuns':
      return { doc: withoutRuns(doc, op), outcome: NONE };
    case 'linkRun':
      return { doc: linked(doc, op), outcome: NONE };
    case 'unlinkRun':
      return { doc: unlinked(doc, op), outcome: NONE };
    case 'recordActivities': {
      const activities = withActivities(doc.activities, op.args.records);
      return { doc: { ...doc, activities }, outcome: NONE };
    }
    case 'deleteActivities': {
      const gone = new Set(op.args.ids);
      const activities = doc.activities.filter((a) => !gone.has(a.id));
      return { doc: { ...doc, activities }, outcome: NONE };
    }
    case 'importRuns':
      return imported(doc, op);
    case 'logSession':
      return logged(doc, op);
    default:
      return { doc: withTimesFollowing(doc, changed(doc, op)), outcome: NONE };
  }
}
