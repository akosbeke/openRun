import type { DistanceUnit, IsoDate, PlanRequest } from '@plansays/engine';
import type { Format } from './format.js';

// end: none for a plan with an open end
export type PlanLine = { readonly request: PlanRequest; readonly end?: IsoDate };

// A plan on the page of a restore: its name, and the day it ends
export const planLine =
  (f: Format, planName: (request: PlanRequest, unit: DistanceUnit) => string) =>
  ({ request, end }: PlanLine, unit: DistanceUnit): string => {
    const name = planName(request, unit);
    return end === undefined ? name : `${name} · ${f.date(end, 'long')}`;
  };
