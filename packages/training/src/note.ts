import { FEET_PER_METRE, InvalidRequestError, windowEnd } from '@plansays/engine';
import type {
  ActivityType,
  ChangeNote,
  DistanceUnit,
  Plan,
  RunSession,
  Session,
} from '@plansays/engine';
import type { PlanChangeBody } from './operation.js';

export type NoteExtra = {
  // The temperature or elevation as typed, in the runner's unit; without it, the engine's value
  // converted
  readonly value?: number;
  // The activity a change is made after; left out for an assistant without access to runs
  readonly activityType?: ActivityType;
};

function sessionOf(plan: Plan, id: string): Session {
  const found = plan.weeks.flatMap((w) => w.sessions).find((s) => s.id === id);
  if (!found)
    throw new InvalidRequestError('sessionId', 'is not a session of the plan', {
      code: 'session-not-in-plan',
    });
  return found;
}

function runOf(plan: Plan, id: string, action: 'shorten' | 'ease'): RunSession {
  const s = sessionOf(plan, id);
  if (s.kind !== 'run')
    throw new InvalidRequestError('sessionId', 'is not a run', {
      code: 'only-run',
      params: { action },
    });
  return s;
}

// What the history, the fitness log and the preview say about a change. unit: the runner's
export function changeNote(
  body: PlanChangeBody,
  plan: Plan,
  unit: DistanceUnit,
  { value, activityType }: NoteExtra = {},
): ChangeNote {
  switch (body.op) {
    case 'moveSession': {
      const s = sessionOf(plan, body.args.sessionId);
      const session = s.kind === 'run' ? s.nameId : 'strength';
      return { kind: 'move', session, fromDate: s.date, toDate: body.args.toDate };
    }
    case 'shortenSession': {
      const s = runOf(plan, body.args.sessionId, 'shorten');
      const { target } = body.args;
      return {
        kind: 'shorten',
        session: s.nameId,
        date: s.date,
        target: 'metres' in target ? { metres: target.metres, unit } : { seconds: target.seconds },
      };
    }
    case 'easeOff': {
      const { start, days } = body.args.window;
      return { kind: 'easeOff', start, days };
    }
    case 'goAway': {
      const { start, end, running } = body.args.trip;
      return { kind: 'goAway', start, end, running };
    }
    case 'changeDays':
      return { kind: 'days', from: body.args.change.from };
    case 'changeStyle':
      return { kind: 'style', from: body.args.change.from };
    case 'changeUnit':
      return { kind: 'unit', from: body.args.from, unit: body.args.unit };
    case 'addTuneUp': {
      const { date, distanceM, name } = body.args.race;
      return { kind: 'tuneUp', date, distanceM, ...(name !== undefined && { name: name.trim() }) };
    }
    case 'setGoalTime': {
      const { goalTimeS } = body.args;
      return { kind: 'goalTime', ...(goalTimeS !== undefined && { timeS: goalTimeS }) };
    }
    case 'easeBackIn':
      return { kind: 'easeBackIn' };
    case 'addActivity': {
      const { date, type } = body.args.activity;
      return { kind: 'addActivity', date, type };
    }
    case 'removeActivity': {
      const s = sessionOf(plan, body.args.sessionId);
      if (s.kind !== 'activity')
        throw new InvalidRequestError('sessionId', 'is not an activity', { code: 'only-activity' });
      return { kind: 'removeActivity', date: s.date, type: s.type };
    }
    case 'hotDay': {
      const { date, celsius } = body.args.day;
      return unit === 'mi'
        ? { kind: 'hotDay', date, value: value ?? Math.round((celsius * 9) / 5 + 32), unit: 'F' }
        : { kind: 'hotDay', date, value: value ?? celsius, unit: 'C' };
    }
    case 'clearHotDay':
      return { kind: 'notHot', date: body.args.date };
    case 'atAltitude': {
      const { window, metres } = body.args.stay;
      const stay = { kind: 'altitude', start: window.start, end: windowEnd(window) } as const;
      return unit === 'mi'
        ? { ...stay, value: value ?? Math.round(metres * FEET_PER_METRE), unit: 'ft' }
        : { ...stay, value: value ?? metres, unit: 'm' };
    }
    case 'recalibrate': {
      const { distanceM, timeS, source } = body.args.result;
      return { kind: 'raceTime', distanceM, timeS, ...(source !== undefined && { source }) };
    }
    case 'shortenForActivity':
    case 'easeForActivity': {
      const shortens = body.op === 'shortenForActivity';
      const s = runOf(plan, body.args.suggestion.sessionId, shortens ? 'shorten' : 'ease');
      return {
        kind: shortens ? 'shortenAfter' : 'easeAfter',
        session: s.nameId,
        date: s.date,
        ...(activityType !== undefined && { type: activityType }),
      };
    }
  }
}
