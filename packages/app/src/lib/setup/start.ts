import {
  EngineError,
  InvalidRequestError,
  PlanTooLongError,
  PlanTooShortError,
  generatePlan,
  withUnit,
} from '@openrun/engine';
import type { DistanceUnit, IsoDate } from '@openrun/engine';
import { addDays, nextMonday } from '../dates';
import { formatDate } from '../format';
import { draftToRequest } from './draft';
import type { SetupDraft } from './draft';
import { setupMessage } from './errors';

type StartLabel = 'Today' | 'Tomorrow' | 'Next Monday' | 'Earliest sensible start';

export type StartOption =
  | { label: StartLabel; date: IsoDate; ok: true; weeks: number }
  | { label: StartLabel; date: IsoDate; ok: false; message: string };

// Strength and style are asked after this step and do not change the plan length, so their answers are left out
function weeksFrom(d: SetupDraft, startDate: IsoDate, unit: DistanceUnit): number {
  const request = draftToRequest({
    ...d,
    startDate,
    strength: { mode: 'off' },
    style: { volume: 'steady', difficulty: 'comfortable' },
  });
  return generatePlan(withUnit(request, unit)).weeks.length;
}

function failure(e: unknown, unit: DistanceUnit): { message: string; suggested?: IsoDate } {
  if (e instanceof PlanTooShortError) {
    return {
      message: `Too close to race day: this race needs at least ${e.minimumWeeks} weeks. Pick a later race date.`,
    };
  }
  if (e instanceof PlanTooLongError) {
    const s = e.suggestedStartDate;
    return {
      message: `Race is too far away: earliest sensible start is ${formatDate(s, 'weekday')} ${formatDate(s, 'short')}.`,
      suggested: s,
    };
  }
  if (e instanceof InvalidRequestError) {
    return {
      message:
        e.field === 'race.date'
          ? 'The race is on or before this start date. Pick a later race date.'
          : setupMessage(e, unit),
    };
  }
  if (e instanceof EngineError) return { message: e.message };
  throw e;
}

export function startOptions(d: SetupDraft, today: IsoDate, unit: DistanceUnit): StartOption[] {
  let suggested: IsoDate | undefined;
  const option = (label: StartLabel, date: IsoDate): StartOption => {
    try {
      return { label, date, ok: true, weeks: weeksFrom(d, date, unit) };
    } catch (e) {
      const f = failure(e, unit);
      suggested ??= f.suggested;
      return { label, date, ok: false, message: f.message };
    }
  };
  // A plan lined up next takes over the day it starts, so starting today would leave today's run
  // on neither plan
  const earliest = d.mode === 'next' ? addDays(today, 1) : today;
  const options = [
    ...(d.mode === 'next' ? [] : [option('Today', today)]),
    option('Tomorrow', addDays(today, 1)),
    option('Next Monday', nextMonday(today)),
  ];
  return suggested === undefined || suggested < earliest
    ? options
    : [...options, option('Earliest sensible start', suggested)];
}
