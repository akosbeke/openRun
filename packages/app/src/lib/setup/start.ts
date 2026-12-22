import { PlanTooLongError, generatePlan, withUnit } from '@openrun/engine';
import type { DistanceUnit, IsoDate } from '@openrun/engine';
import type { Text } from '@openrun/text';
import { addDays, nextMonday } from '../dates';
import { formatDate } from '../format';
import { faultOf } from '../problemMessage';
import type { OwnMessages } from '../problemMessage';
import { draftToRequest } from './draft';
import type { SetupDraft } from './draft';
import { setupMessage } from './errors';

type StartLabel = 'Today' | 'Tomorrow' | 'Next Monday' | 'Earliest sensible start';

// fault: what to log for an error the runner can't fix
export type StartOption =
  | { label: StartLabel; date: IsoDate; ok: true; weeks: number }
  | { label: StartLabel; date: IsoDate; ok: false; message: string; fault?: string };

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

const OWN: OwnMessages = {
  'plan-too-short': ({ params }) =>
    `Too close to race day: this race needs at least ${params.minWeeks} weeks. Pick a later race date.`,
  'plan-too-long': ({ params: { start } }) =>
    `Race is too far away: earliest sensible start is ${formatDate(start, 'weekday')} ${formatDate(start, 'short')}.`,
  'race-before-start': 'The race is on or before this start date. Pick a later race date.',
};

export function startOptions(
  d: SetupDraft,
  today: IsoDate,
  unit: DistanceUnit,
  text: Text,
): StartOption[] {
  let suggested: IsoDate | undefined;
  const option = (label: StartLabel, date: IsoDate): StartOption => {
    try {
      return { label, date, ok: true, weeks: weeksFrom(d, date, unit) };
    } catch (e) {
      if (e instanceof PlanTooLongError) suggested ??= e.suggestedStartDate;
      const fault = faultOf(e);
      const message = setupMessage(e, text, unit, OWN);
      return { label, date, ok: false, message, ...(fault !== undefined && { fault }) };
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
