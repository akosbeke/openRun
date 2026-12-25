import {
  ENGINE_VERSION,
  EngineError,
  InvalidRequestError,
  addActivity,
  addTuneUp,
  atAltitude,
  chainEnd,
  changeDays,
  changeStyle,
  changeUnit,
  clearHotDay,
  easeBackIn,
  easeForActivity,
  easeOff,
  goAway,
  hotDay,
  moveSession,
  recalibrate,
  removeActivity,
  setGoalTime,
  shortenForActivity,
  shortenSession,
} from '@plansays/engine';
import type {
  ActivityRecord,
  ActivitySuggestion,
  AltitudeStay,
  ChangeNote,
  DaysChange,
  DistanceUnit,
  EaseWindow,
  HotDay,
  HrSetting,
  IsoDate,
  PlanRequest,
  PlannedActivity,
  Proposal,
  RaceResult,
  RunRecord,
  SessionLog,
  ShortenTarget,
  StyleChange,
  TreadmillEntry,
  Trip,
  TuneUp,
} from '@plansays/engine';
import type { TrainingDocument } from './document.js';
import type { ChainState } from './plan.js';
import type { ImportInput } from './runImport.js';
import type { StartTime } from './startTimes.js';

// What the runner asked for, before it gets its undo entry (the preview works on this)
export type PlanChangeBody =
  | { op: 'moveSession'; args: { sessionId: string; toDate: IsoDate } }
  | { op: 'shortenSession'; args: { sessionId: string; target: ShortenTarget } }
  | { op: 'easeOff'; args: { window: EaseWindow } }
  | { op: 'goAway'; args: { trip: Trip } }
  | { op: 'changeDays'; args: { change: DaysChange } }
  | { op: 'changeStyle'; args: { change: StyleChange } }
  | { op: 'addTuneUp'; args: { race: TuneUp } }
  | { op: 'setGoalTime'; args: { goalTimeS?: number } }
  | { op: 'easeBackIn'; args: Record<string, never> }
  | { op: 'addActivity'; args: { activity: PlannedActivity } }
  | { op: 'removeActivity'; args: { sessionId: string } }
  | { op: 'hotDay'; args: { day: HotDay } }
  | { op: 'clearHotDay'; args: { date: IsoDate } }
  | { op: 'atAltitude'; args: { stay: AltitudeStay } }
  | { op: 'recalibrate'; args: { result: RaceResult } }
  | { op: 'shortenForActivity' | 'easeForActivity'; args: { suggestion: ActivitySuggestion } }
  | { op: 'changeUnit'; args: { from: IsoDate; unit: DistanceUnit } };

export type PlanChange = PlanChangeBody & { readonly entry: { id: string; note: ChangeNote } };

export type OperationBody =
  | PlanChange
  | { op: 'undo'; args: { entryId: string } }
  | {
      op: 'dismissSuggestion';
      args: { kind: 'pace' | 'skip' | 'missed' } | { kind: 'activity'; sessionId: string };
    }
  | { op: 'logSession'; args: { entry: SessionLog } }
  | { op: 'startPlan'; args: { request: PlanRequest; id: string; unit: DistanceUnit } }
  | { op: 'lineUp'; args: { request: PlanRequest } }
  | { op: 'removeLined'; args: Record<string, never> }
  | { op: 'dismissGoal'; args: Record<string, never> }
  | { op: 'setRaceResult'; args: { result: RaceResult } }
  | { op: 'advance'; args: Record<string, never> }
  | { op: 'setUnit'; args: { unit: DistanceUnit } }
  | { op: 'setHr'; args: { setting: HrSetting } }
  // For a session of the current plan, planId; no time removes it. By planned id, so it finds the
  // session when another device moved it first
  | { op: 'setStartTime'; args: { planId: string; plannedId: string; time?: StartTime } }
  // Runs recorded without the import: the backfill, and runs not logged
  | { op: 'recordRuns'; args: { records: readonly RunRecord[] } }
  // Also unlinks them in the current plan and the follower
  | { op: 'deleteRuns'; args: { ids: readonly string[] } }
  // Links a stored run to a session of the current plan. moveEntryId: the undo entry when the session
  // moves to the day of the run; treadmill: the speeds typed for an indoor run with paced reps
  | {
      op: 'linkRun';
      args: { runId: string; sessionId: string; moveEntryId: string; treadmill?: TreadmillEntry };
    }
  | { op: 'unlinkRun'; args: { runId: string } }
  | { op: 'recordActivities'; args: { records: readonly ActivityRecord[] } }
  | { op: 'deleteActivities'; args: { ids: readonly string[] } }
  | { op: 'importRuns'; args: ImportInput };

type Made = {
  readonly today: IsoDate;
  readonly at: string; // ISO instant
  readonly waiting: readonly string[]; // treadmill session ids waiting for their speeds
  readonly engineVersion: string;
};

// Plain JSON: a host stores it and replays it later, getting the same document
export type Operation = OperationBody & Made;

export class NoPlanError extends Error {
  override readonly name = 'NoPlanError';
  constructor() {
    super('There is no plan to change');
  }
}

export const makeOperation = <B extends OperationBody>(
  body: B,
  now: { today: IsoDate; at: string },
  waiting: readonly string[],
): B & Made => ({
  ...body,
  today: now.today,
  at: now.at,
  waiting,
  engineVersion: ENGINE_VERSION,
});

export function chainOf(doc: TrainingDocument): ChainState {
  if (doc.chain === undefined) throw new NoPlanError();
  return doc.chain;
}

// A log names the operation with the error
export function namingOperation<T>(op: Operation['op'], run: () => T): T {
  try {
    return run();
  } catch (e) {
    if (e instanceof EngineError) e.operation = op;
    throw e;
  }
}

// The preview, and the first step of applying
export const proposalOf = (
  doc: TrainingDocument,
  body: PlanChangeBody,
  at: { today: IsoDate },
  waiting: readonly string[],
): Proposal => namingOperation(body.op, () => proposed(doc, body, at, waiting));

function proposed(
  doc: TrainingDocument,
  body: PlanChangeBody,
  { today }: { today: IsoDate },
  waiting: readonly string[],
): Proposal {
  const chain = chainOf(doc);
  const { plan } = chain.current;
  const next = chain.next?.plan;
  switch (body.op) {
    case 'moveSession':
      return moveSession(plan, body.args.sessionId, body.args.toDate, chainEnd(plan, next), {
        waiting,
      });
    case 'shortenSession':
      return shortenSession(plan, body.args.sessionId, body.args.target, today, waiting);
    case 'easeOff':
      return easeOff(plan, body.args.window, today, waiting);
    case 'goAway':
      return goAway(plan, body.args.trip, today, waiting);
    case 'changeDays':
      return changeDays(plan, body.args.change, today, waiting);
    case 'changeStyle':
      return changeStyle(plan, body.args.change, today, waiting);
    case 'addTuneUp':
      return addTuneUp(plan, body.args.race, today, waiting);
    case 'setGoalTime':
      return setGoalTime(plan, body.args.goalTimeS);
    case 'easeBackIn':
      return easeBackIn(plan, today, waiting);
    case 'addActivity':
      if (body.args.activity.date > chainEnd(plan, next)) {
        throw new InvalidRequestError('activity.date', 'is after this plan ends', {
          code: 'activity-after-plan',
        });
      }
      return addActivity(plan, body.args.activity, today, waiting);
    case 'removeActivity':
      return removeActivity(plan, body.args.sessionId, today);
    case 'hotDay':
      return hotDay(plan, body.args.day, today, waiting);
    case 'clearHotDay':
      return clearHotDay(plan, body.args.date, today, waiting);
    case 'atAltitude':
      return atAltitude(plan, body.args.stay, today);
    case 'recalibrate':
      if (plan.request.kind === 'race' && body.args.result.date === plan.request.race.date) {
        throw new InvalidRequestError('result', 'is the goal race; enter it in the app', {
          code: 'result-is-goal-race',
        });
      }
      return recalibrate(plan, body.args.result, today, waiting);
    case 'shortenForActivity':
      return shortenForActivity(plan, body.args.suggestion, today, waiting);
    case 'easeForActivity':
      return easeForActivity(plan, body.args.suggestion, today, waiting);
    case 'changeUnit':
      return changeUnit(plan, { from: body.args.from, unit: body.args.unit }, today, waiting);
  }
}
