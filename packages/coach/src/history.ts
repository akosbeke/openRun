import { chainEnd } from '@plansays/engine';
import type { IsoDate } from '@plansays/engine';
import type { ArchivedPlan } from '@plansays/training';
import { unitOf } from './data.js';
import { goalText } from './plantools.js';
import { READ_ONLY } from './tool.js';
import type { CoachContext, Tool, ToolResult } from './tool.js';

// An abandoned plan stopped the day it was archived; an open-ended base where its follower took over
const endOf = (e: ArchivedPlan): IsoDate =>
  e.outcome === 'abandoned' ? e.archivedAt.slice(0, 10) : (e.end ?? chainEnd(e.plan));

function pastPlans({ data, text }: CoachContext): ToolResult {
  const unit = unitOf(data);
  const { format } = text;
  const yearDate = (iso: IsoDate) => format.date(iso, 'shortYear');
  const entries = [...data.doc.pastPlans].sort(
    (a, b) => Date.parse(b.archivedAt) - Date.parse(a.archivedAt),
  );
  if (entries.length === 0)
    return { text: 'No past plans in Plan Says Run yet.', data: { plans: [] } };
  const rows = entries.map((e) => ({
    e,
    goal: goalText(text, e.plan, unit),
    start: e.plan.request.startDate,
    end: endOf(e),
  }));
  return {
    text: rows
      .map(({ e, goal, start, end }) => {
        const result = e.raceResult;
        return [
          goal.text,
          `${yearDate(start)} to ${yearDate(end)}`,
          e.outcome,
          ...(result
            ? [
                `race result ${format.raceDistance(result.distanceM, unit)} in ${format.raceTime(result.timeS)} on ${yearDate(result.date)}`,
              ]
            : []),
        ].join(' · ');
      })
      .join('\n'),
    data: {
      plans: rows.map(({ e, goal, start, end }) => ({
        id: e.id,
        kind: e.plan.request.kind,
        goal: goal.data,
        start,
        end,
        outcome: e.outcome,
        raceResult: e.raceResult ?? null,
      })),
    },
  };
}

export const PAST_PLANS_TOOL: Tool = {
  name: 'past_plans',
  title: 'Past plans',
  description:
    "Lists the runner's earlier plans, newest first: the goal, start and end dates, whether the plan was completed or abandoned, and the race result when one was recorded. Use it to compare with earlier training blocks and races.",
  category: 'fitness',
  access: 'see',
  annotations: READ_ONLY,
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  run: pastPlans,
};
