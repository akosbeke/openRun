import { useMemo } from 'react';
import type { ComponentProps, FC } from 'react';
import { periodVolume } from '@openrun/engine';
import type {
  ActivityRecord,
  FitnessEntry,
  IsoDate,
  PersonalRecords,
  RunSummary,
} from '@openrun/engine';
import { ActivityRow } from '../components/ActivityRow';
import { FitnessSummary } from '../components/FitnessSummary';
import { HealthHistoryCard } from '../components/HealthHistoryCard';
import { RecordsSummary } from '../components/RecordsSummary';
import { RunRow } from '../components/RunRow';
import { VolumeSection } from '../components/VolumeSection';
import { IconButton } from '../components/ui/Button';
import { Figures } from '../components/ui/Figures';
import { Notice } from '../components/ui/Notice';
import { Panel } from '../components/ui/Panel';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import type { ProgressView } from '../components/VolumeSection';
import { formatDate } from '../lib/format';
import { formatHours, formatVolume, monthLine } from '../lib/progressText';
import { toHash } from '../lib/route';
import { useUnit } from '../lib/unit';

const UNREADABLE_NOTICE = "Your saved runs couldn't be read, so new runs aren't being saved.";

function AllTime({ runs, today }: { runs: readonly RunSummary[]; today: IsoDate }) {
  const unit = useUnit();
  const total = useMemo(() => periodVolume(runs, 'all', today, today), [runs, today]);
  const first = total.start;
  return (
    <Panel title="All time" label="All time">
      <Figures
        columns={3}
        figures={[
          { label: 'Runs', value: String(total.runs) },
          { label: 'Distance', value: `${formatVolume(total.distanceM, unit)} ${unit}` },
          { label: 'Time', value: `${formatHours(total.movingS)} h` },
        ]}
      />
      <p className="activity-note">
        {`Since ${formatDate(first, 'short')} ${first.slice(0, 4)}, every run in Apple Health.`}
      </p>
    </Panel>
  );
}

export const Activity: FC<{
  runs: readonly RunSummary[];
  counted: readonly RunSummary[];
  records: PersonalRecords<RunSummary>;
  fitness: readonly FitnessEntry[];
  activities: readonly ActivityRecord[];
  date: IsoDate;
  today: IsoDate;
  indexReadable: boolean;
  dropped: number;
  history: ComponentProps<typeof HealthHistoryCard> | undefined;
  view: ProgressView;
  onView: (view: ProgressView) => void;
  recordsPending: boolean;
}> = ({
  runs,
  counted,
  records,
  fitness,
  activities,
  date,
  today,
  indexReadable,
  dropped,
  history,
  view,
  onView,
  recordsPending,
}) => {
  const unit = useUnit();
  const hasRuns = counted.length > 0;
  const recent = useMemo(
    () =>
      [
        ...counted.map((run) => ({
          end: run.end,
          row: <RunRow key={run.id} run={run} date={date} />,
        })),
        ...activities.map((a) => ({ end: a.end, row: <ActivityRow key={a.id} activity={a} /> })),
      ].sort((a, b) => Date.parse(b.end) - Date.parse(a.end)),
    [counted, activities, date],
  );
  return (
    <div className="activity">
      <ScreenHeader
        title="Activity"
        sub={monthLine(counted, today, unit)}
        action={
          <IconButton icon="profile" label="Settings" href={toHash({ name: 'settings' }, date)} />
        }
      />
      {!indexReadable && <Notice role="status" text={UNREADABLE_NOTICE} />}
      {dropped > 0 && (
        <Notice
          role="status"
          text={
            dropped === 1
              ? "1 saved run couldn't be read."
              : `${dropped} saved runs couldn't be read.`
          }
        />
      )}
      {history && <HealthHistoryCard {...history} />}
      {hasRuns && <VolumeSection runs={counted} view={view} today={today} onView={onView} />}
      {hasRuns && (
        <RecordsSummary records={records} pending={recordsPending} date={date} today={today} />
      )}
      <FitnessSummary log={fitness} date={date} today={today} />
      {hasRuns && <AllTime runs={counted} today={today} />}
      {runs.length === 0 && indexReadable && dropped === 0 && (
        <Panel>
          <p className="activity-text">No runs yet.</p>
        </Panel>
      )}
      {recent.length > 0 && (
        <Panel title="Recent" label="Recent">
          <ul className="past-run-list">{recent.map((item) => item.row)}</ul>
        </Panel>
      )}
    </div>
  );
};
