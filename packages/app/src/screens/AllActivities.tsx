import { useMemo } from 'react';
import type { FC } from 'react';
import type { ActivityRecord, IsoDate, RunSummary } from '@plansays/engine';
import { BackToActivity } from '../components/BackToActivity';
import { pastRows } from '../components/PastRows';
import type { PastRow } from '../components/PastRows';
import { PageHeader } from '../components/ui/PageHeader';
import { Panel } from '../components/ui/Panel';
import { useText } from '../lib/text';

type Month = { month: string; rows: PastRow[] };

// Newest month first; the rows come newest first already
function byMonth(rows: readonly PastRow[]): Month[] {
  const months: Month[] = [];
  for (const row of rows) {
    const month = row.date.slice(0, 7);
    const last = months.at(-1);
    if (last?.month === month) last.rows.push(row);
    else months.push({ month, rows: [row] });
  }
  return months;
}

export const AllActivities: FC<{
  counted: readonly RunSummary[];
  activities: readonly ActivityRecord[];
  date: IsoDate;
}> = ({ counted, activities, date }) => {
  const { format, progress, shared } = useText();
  const months = useMemo(
    () => byMonth(pastRows(counted, activities, date)),
    [counted, activities, date],
  );
  return (
    <div className="activity all-activities">
      <PageHeader back={<BackToActivity date={date} />} title={shared.place.allActivities} />
      {months.length === 0 ? (
        <Panel>
          <p className="activity-text">{progress.noRuns}</p>
        </Panel>
      ) : (
        months.map(({ month, rows }) => {
          const title = format.date(month, 'monthYear');
          return (
            <Panel key={month} title={title} label={title}>
              <ul className="past-run-list">{rows.map((item) => item.row)}</ul>
            </Panel>
          );
        })
      )}
    </div>
  );
};
