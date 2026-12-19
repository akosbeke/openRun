import {
  ENGINE_VERSION,
  FEET_PER_METRE,
  InvalidRequestError,
  addActivity,
  addTuneUp,
  atAltitude,
  changeDays,
  changeStyle,
  chainEnd,
  clearHotDay,
  deepEqual,
  diffPlans,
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
  undoPlan,
} from '@openrun/engine';
import type {
  ActivityRecord,
  ActivitySuggestion,
  AltitudeStay,
  DaysChange,
  DistanceUnit,
  EaseWindow,
  HotDay,
  IsoDate,
  Plan,
  PlannedActivity,
  Proposal,
  RaceResult,
  Session,
  ShortenTarget,
  StyleChange,
  TuneUp,
  Trip,
} from '@openrun/engine';
import type { Category, HistoryItem } from './data.js';
import {
  activityNoun,
  dateRangeText,
  dateText,
  dayNameText,
  distanceLabel,
  durationText,
  groupedText,
  raceDistanceLabel,
  runnerText,
  timeText,
} from './text.js';

export type OperationBody =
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
  | { op: 'undo'; args: { entryId: string } };

// Plain JSON: a host stores it and replays it later, getting the same proposal
export type Operation = OperationBody & { today: IsoDate; engineVersion: string };

export type OperationContext = {
  plan: Plan;
  next?: Plan;
  history: readonly HistoryItem[];
  waiting: readonly string[];
};

export const makeOperation = (body: OperationBody, today: IsoDate): Operation => ({
  ...body,
  today,
  engineVersion: ENGINE_VERSION,
});

function historyEntry(history: readonly HistoryItem[], id: string): HistoryItem {
  const entry = history.find((h) => h.id === id);
  if (!entry) throw new InvalidRequestError('entryId', 'no change with this id');
  return entry;
}

export function runOperation(
  { plan, next, history, waiting }: OperationContext,
  op: Operation,
): Proposal {
  const { today } = op;
  switch (op.op) {
    case 'moveSession':
      return moveSession(plan, op.args.sessionId, op.args.toDate, chainEnd(plan, next));
    case 'shortenSession':
      return shortenSession(plan, op.args.sessionId, op.args.target, today);
    case 'easeOff':
      return easeOff(plan, op.args.window, today, waiting);
    case 'goAway':
      return goAway(plan, op.args.trip, today, waiting);
    case 'changeDays':
      return changeDays(plan, op.args.change, today, waiting);
    case 'changeStyle':
      return changeStyle(plan, op.args.change, today, waiting);
    case 'addTuneUp':
      return addTuneUp(plan, op.args.race, today, waiting);
    case 'setGoalTime':
      return setGoalTime(plan, op.args.goalTimeS);
    case 'easeBackIn':
      return easeBackIn(plan, today, waiting);
    case 'addActivity':
      if (op.args.activity.date > chainEnd(plan, next)) {
        throw new InvalidRequestError('activity.date', 'is after this plan ends');
      }
      return addActivity(plan, op.args.activity, today, waiting);
    case 'removeActivity':
      return removeActivity(plan, op.args.sessionId, today);
    case 'hotDay':
      return hotDay(plan, op.args.day, today);
    case 'clearHotDay':
      return clearHotDay(plan, op.args.date, today);
    case 'atAltitude':
      return atAltitude(plan, op.args.stay, today);
    case 'recalibrate':
      if (plan.request.kind === 'race' && op.args.result.date === plan.request.race.date) {
        throw new InvalidRequestError(
          'result',
          'is the goal race; enter it in the app, where it starts your recovery',
        );
      }
      return recalibrate(plan, op.args.result, today, waiting);
    case 'shortenForActivity':
      return shortenForActivity(plan, op.args.suggestion, today);
    case 'easeForActivity':
      return easeForActivity(plan, op.args.suggestion, today);
    case 'undo': {
      const proposed = undoPlan(historyEntry(history, op.args.entryId).before, plan, waiting);
      return { proposed, diff: diffPlans(plan, proposed), warnings: [] };
    }
  }
}

function sessionOf(plan: Plan, id: string): Session {
  const found = plan.weeks.flatMap((w) => w.sessions).find((s) => s.id === id);
  if (!found) throw new InvalidRequestError('sessionId', 'is not a session of the plan');
  return found;
}

// What the proposal changes decides the grants it needs: a run move can carry its day's
// strength session along, and a strength swap can leave the run in place
export function changedCategories(proposal: Proposal): Category[] {
  const changed = proposal.diff.days.flatMap(({ before, after }) => [
    ...before.filter((s) => !after.some((t) => t.id === s.id && deepEqual(s, t))),
    ...after.filter((s) => !before.some((t) => t.id === s.id && deepEqual(s, t))),
  ]);
  return [...new Set(changed.map((s): Category => (s.kind === 'strength' ? 'strength' : 'plan')))];
}

type LabelLookup = {
  history?: readonly HistoryItem[];
  activities?: readonly Pick<ActivityRecord, 'id' | 'type'>[];
  // A hot day's temperature or a stay's elevation in the runner's unit, as they typed it
  typed?: number;
};

const FAHRENHEIT_OFFSET = 32;

// The words the app puts on the change it previews. The history and the activity records are
// needed only for an undo and for a change after an activity
export function operationLabel(
  op: Operation,
  plan: Plan,
  unit: DistanceUnit,
  { history = [], activities = [], typed }: LabelLookup = {},
): string {
  const short = (date: IsoDate) => dateText(date, 'short');
  const day = (date: IsoDate) => (date === op.today ? 'today' : `on ${short(date)}`);
  const feet = unit === 'mi';
  switch (op.op) {
    case 'moveSession': {
      const s = sessionOf(plan, op.args.sessionId);
      const name = s.kind === 'run' ? s.name : 'strength';
      return `Move ${name} to ${dayNameText(op.args.toDate)}`;
    }
    case 'shortenSession': {
      const s = sessionOf(plan, op.args.sessionId);
      if (s.kind !== 'run') throw new InvalidRequestError('sessionId', 'is not a run');
      const { target } = op.args;
      const length =
        'metres' in target ? distanceLabel(target.metres, unit) : durationText(target.seconds);
      return `Shorten ${s.name} to ${length}`;
    }
    case 'easeOff':
      return `Not feeling 100% · ${op.args.window.days} days from ${short(op.args.window.start)}`;
    case 'goAway': {
      const { start, end, running } = op.args.trip;
      return `Going away ${dateRangeText(start, end)}${running === 'easy' ? ' · easy runs' : ''}`;
    }
    case 'changeDays':
      return `Change running days: from ${short(op.args.change.from)}`;
    case 'changeStyle':
      return `Volume and difficulty: from ${short(op.args.change.from)}`;
    case 'addTuneUp':
      return `Tune-up race: ${runnerText(op.args.race.name)}, ${short(op.args.race.date)}`;
    case 'setGoalTime':
      return op.args.goalTimeS === undefined
        ? 'Goal time cleared'
        : `Goal time: ${timeText(op.args.goalTimeS)}`;
    case 'easeBackIn':
      return 'Ease back in';
    case 'addActivity':
      return `Add ${activityNoun(op.args.activity.type)}`;
    case 'removeActivity': {
      const s = sessionOf(plan, op.args.sessionId);
      if (s.kind !== 'activity') throw new InvalidRequestError('sessionId', 'is not an activity');
      return `Remove ${activityNoun(s.type)}`;
    }
    case 'hotDay': {
      const { date, celsius } = op.args.day;
      const shown = typed ?? (feet ? Math.round((celsius * 9) / 5 + FAHRENHEIT_OFFSET) : celsius);
      return `Hot ${day(date)}: ${shown} ${feet ? '°F' : '°C'}`;
    }
    case 'clearHotDay':
      return `Not hot ${day(op.args.date)}`;
    case 'atAltitude': {
      const { window, metres } = op.args.stay;
      const end = new Date(`${window.start}T00:00:00Z`);
      end.setUTCDate(end.getUTCDate() + window.days - 1);
      const elevation = typed ?? (feet ? Math.round(metres * FEET_PER_METRE) : metres);
      const range = dateRangeText(window.start, end.toISOString().slice(0, 10));
      return `At ${groupedText(elevation)} ${feet ? 'ft' : 'm'} ${range}`;
    }
    case 'recalibrate': {
      const { distanceM, timeS } = op.args.result;
      return `Update race time: ${raceDistanceLabel(distanceM, unit)} in ${timeText(timeS)}`;
    }
    case 'shortenForActivity':
    case 'easeForActivity': {
      const { activityId } = op.args.suggestion;
      const activity = activities.find((a) => a.id === activityId);
      if (!activity) throw new InvalidRequestError('activityId', 'is not a recorded activity');
      const verb = op.op === 'shortenForActivity' ? 'Shorten' : 'Ease';
      return `${verb} after your ${activityNoun(activity.type)}`;
    }
    case 'undo':
      return `Undo: ${runnerText(historyEntry(history, op.args.entryId).label)}`;
  }
}
