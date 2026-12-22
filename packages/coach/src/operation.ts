import { FEET_PER_METRE, InvalidRequestError, deepEqual } from '@openrun/engine';
import type {
  ActivityRecord,
  DistanceUnit,
  IsoDate,
  Plan,
  Proposal,
  Session,
} from '@openrun/engine';
import type { HistoryEntry, OperationBody, PlanChangeBody } from '@openrun/training';
import type { Category } from './data.js';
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
  text,
  timeText,
} from './text.js';

// What a coach tool asks for: a plan change, or undoing one
export type ChangeBody =
  Exclude<PlanChangeBody, { op: 'changeUnit' }> | Extract<OperationBody, { op: 'undo' }>;

function historyEntry(history: readonly HistoryEntry[], id: string): HistoryEntry {
  const entry = history.find((h) => h.id === id);
  if (!entry) throw new InvalidRequestError('entryId', 'no change with this id');
  return entry;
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
  history?: readonly HistoryEntry[];
  activities?: readonly Pick<ActivityRecord, 'id' | 'type'>[];
  // A hot day's temperature or a stay's elevation in the runner's unit, as they typed it
  typed?: number;
};

const FAHRENHEIT_OFFSET = 32;

// The words the app puts on the change it previews. The history and the activity records are
// needed only for an undo and for a change after an activity
export function operationLabel(
  op: ChangeBody,
  today: IsoDate,
  plan: Plan,
  unit: DistanceUnit,
  { history = [], activities = [], typed }: LabelLookup = {},
): string {
  const short = (date: IsoDate) => dateText(date, 'short');
  const day = (date: IsoDate) => (date === today ? 'today' : `on ${short(date)}`);
  const feet = unit === 'mi';
  switch (op.op) {
    case 'moveSession': {
      const s = sessionOf(plan, op.args.sessionId);
      const name = s.kind === 'run' ? text.runName(s.nameId) : 'strength';
      return `Move ${name} to ${dayNameText(op.args.toDate)}`;
    }
    case 'shortenSession': {
      const s = sessionOf(plan, op.args.sessionId);
      if (s.kind !== 'run') throw new InvalidRequestError('sessionId', 'is not a run');
      const { target } = op.args;
      const length =
        'metres' in target ? distanceLabel(target.metres, unit) : durationText(target.seconds);
      return `Shorten ${text.runName(s.nameId)} to ${length}`;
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
    case 'addTuneUp': {
      const { race } = op.args;
      const name = race.name === undefined ? text.tuneUpName(race, unit) : runnerText(race.name);
      return `Tune-up race: ${name}, ${short(race.date)}`;
    }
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
