import type { ReactElement } from 'react';
import type { ActivityRecord, IsoDate, RunSummary } from '@plansays/engine';
import { ActivityRow } from './ActivityRow';
import { RunRow } from './RunRow';

export type PastRow = { date: IsoDate; end: number; row: ReactElement };

// Runs and other activities together, newest first
export function pastRows(
  counted: readonly RunSummary[],
  activities: readonly ActivityRecord[],
  date: IsoDate,
): PastRow[] {
  return [
    ...counted.map((run) => ({
      date: run.date,
      end: Date.parse(run.end),
      row: <RunRow key={run.id} run={run} date={date} />,
    })),
    ...activities.map((a) => ({
      date: a.date,
      end: Date.parse(a.end),
      row: <ActivityRow key={a.id} activity={a} />,
    })),
  ].sort((a, b) => b.end - a.end);
}
