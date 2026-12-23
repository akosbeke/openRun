import { PlanTooLongError, generatePlan, withUnit } from '@plansays/engine';
import type { DistanceUnit, IsoDate } from '@plansays/engine';
import type { StartChoice, Text } from '@plansays/text';
import { addDays, nextMonday } from '../dates';
import { faultOf } from '../problemMessage';
import { draftToRequest } from './draft';
import type { SetupDraft } from './draft';
import { setupMessage } from './errors';

// fault: what to log for an error the runner can't fix
export type StartOption =
  | { choice: StartChoice; date: IsoDate; ok: true; weeks: number }
  | { choice: StartChoice; date: IsoDate; ok: false; message: string; fault?: string };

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

export function startOptions(
  d: SetupDraft,
  today: IsoDate,
  unit: DistanceUnit,
  text: Text,
): StartOption[] {
  let suggested: IsoDate | undefined;
  const option = (choice: StartChoice, date: IsoDate): StartOption => {
    try {
      return { choice, date, ok: true, weeks: weeksFrom(d, date, unit) };
    } catch (e) {
      if (e instanceof PlanTooLongError) suggested ??= e.suggestedStartDate;
      const fault = faultOf(e);
      const message = setupMessage(e, text, unit, text.setup.startProblem);
      return { choice, date, ok: false, message, ...(fault !== undefined && { fault }) };
    }
  };
  // A plan lined up next takes over the day it starts, so starting today would leave today's run
  // on neither plan
  const earliest = d.mode === 'next' ? addDays(today, 1) : today;
  const options = [
    ...(d.mode === 'next' ? [] : [option('today', today)]),
    option('tomorrow', addDays(today, 1)),
    option('nextMonday', nextMonday(today)),
  ];
  return suggested === undefined || suggested < earliest
    ? options
    : [...options, option('earliest', suggested)];
}
