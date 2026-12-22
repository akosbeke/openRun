import type { FC } from 'react';
import type { ActivityRecord, IsoDate, RunSummary } from '@openrun/engine';
import { ActivityRow } from '../components/ActivityRow';
import { ImportFailedNotice } from '../components/ImportFailedNotice';
import { RunRow } from '../components/RunRow';
import { Button, IconButton } from '../components/ui/Button';
import { Group } from '../components/ui/Group';
import { Icon } from '../components/ui/Icon';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import { toHash } from '../lib/route';
import { useText } from '../lib/text';

// What Today shows without a plan. date is the day in the address; the runs shown are always
// those of today
export const TodayNoPlan: FC<{
  date: IsoDate;
  today: IsoDate;
  runs: readonly RunSummary[];
  activities: readonly ActivityRecord[];
  importFailedAt?: string;
  // The runs were imported; only the activities were not
  importFailedActivitiesOnly?: boolean;
  onStart: (() => void) | undefined; // none: whether there is a plan could not be read
}> = ({ date, today, runs, activities, importFailedAt, importFailedActivitiesOnly, onStart }) => {
  const { format, shared } = useText();
  const done = [
    ...runs
      .filter((run) => run.date === today)
      .map((run) => ({ end: run.end, row: <RunRow key={run.id} run={run} date={date} /> })),
    ...activities
      .filter((a) => a.date === today)
      .map((a) => ({ end: a.end, row: <ActivityRow key={a.id} activity={a} /> })),
  ].sort((a, b) => Date.parse(b.end) - Date.parse(a.end));
  return (
    <div className="today">
      <ScreenHeader
        title={shared.nearDayTitle.today}
        sub={format.date(today, 'full')}
        action={
          <IconButton
            icon="profile"
            label={shared.place.settings}
            href={toHash({ name: 'settings' }, date)}
          />
        }
      />
      {importFailedAt !== undefined && (
        <ImportFailedNotice at={importFailedAt} activitiesOnly={importFailedActivitiesOnly} />
      )}
      {onStart && (
        <section className="effort-panel" aria-label="No plan yet">
          <div className="hero-kicker">
            No plan yet
            <Icon name="plan" />
          </div>
          <div className="hero-text">
            <h2 className="hero-title hero-title-small">What’s next?</h2>
            <p className="hero-sub">
              A race, a base, or getting back into it. openRun builds the weeks around your days.
            </p>
          </div>
          <Button onClick={onStart}>Start a plan</Button>
        </section>
      )}
      {done.length > 0 && (
        <Group label="Done today">
          <ul className="past-run-list">{done.map((item) => item.row)}</ul>
        </Group>
      )}
    </div>
  );
};
