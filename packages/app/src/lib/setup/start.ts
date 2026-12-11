import {
  EngineError,
  InvalidRequestError,
  PlanTooLongError,
  PlanTooShortError,
  generatePlan,
} from '@openrun/engine';
import type { IsoDate } from '@openrun/engine';
import { addDays, nextMonday } from '../dates';
import { formatDate } from '../format';
import { draftToRequest } from './draft';
import type { SetupDraft } from './draft';

export type StartOption =
  | {
      label: 'Today' | 'Tomorrow' | 'Next Monday' | 'Earliest sensible start';
      date: IsoDate;
      ok: true;
      weeks: number;
    }
  | { label: 'Today' | 'Tomorrow' | 'Next Monday'; date: IsoDate; ok: false; message: string };

type Candidate = Extract<StartOption, { ok: false }>['label'];

// Strength and style are asked after this step and do not change the plan length
function weeksFrom(d: SetupDraft, startDate: IsoDate): number {
  return generatePlan(
    draftToRequest({
      ...d,
      startDate,
      strength: d.strength ?? { mode: 'off' },
      style: d.style ?? { volume: 'steady', difficulty: 'comfortable' },
    }),
  ).weeks.length;
}

export function startOptions(d: SetupDraft, today: IsoDate): StartOption[] {
  const candidates: [Candidate, IsoDate][] = [
    ['Today', today],
    ['Tomorrow', addDays(today, 1)],
    ['Next Monday', nextMonday(today)],
  ];
  const options: StartOption[] = [];
  let suggested: IsoDate | undefined;
  for (const [label, date] of candidates) {
    try {
      options.push({ label, date, ok: true, weeks: weeksFrom(d, date) });
    } catch (e) {
      if (e instanceof PlanTooShortError) {
        options.push({
          label,
          date,
          ok: false,
          message: `Too close to race day: this race needs at least ${e.minimumWeeks} weeks. Pick a later race date.`,
        });
      } else if (e instanceof PlanTooLongError) {
        suggested = e.suggestedStartDate;
        options.push({
          label,
          date,
          ok: false,
          message: `Race is too far away: earliest sensible start is ${formatDate(suggested, 'weekday')} ${formatDate(suggested, 'short')}.`,
        });
      } else if (e instanceof InvalidRequestError && e.field === 'race.date') {
        options.push({
          label,
          date,
          ok: false,
          message: 'The race is on or before this start date. Pick a later race date.',
        });
      } else if (e instanceof EngineError) {
        options.push({ label, date, ok: false, message: e.message });
      } else {
        throw e;
      }
    }
  }
  if (suggested !== undefined) {
    options.push({
      label: 'Earliest sensible start',
      date: suggested,
      ok: true,
      weeks: weeksFrom(d, suggested),
    });
  }
  return options;
}
