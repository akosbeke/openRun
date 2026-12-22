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
import { FitnessSummary } from '../components/FitnessSummary';
import { HealthHistoryCard } from '../components/HealthHistoryCard';
import { pastRows } from '../components/PastRows';
import { RecordsSummary } from '../components/RecordsSummary';
import { VolumeSection } from '../components/VolumeSection';
import { IconButton } from '../components/ui/Button';
import { Figures } from '../components/ui/Figures';
import { Notice } from '../components/ui/Notice';
import { Panel } from '../components/ui/Panel';
import { Row } from '../components/ui/Row';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import type { ProgressView } from '../components/VolumeSection';
import { monthLine } from '../lib/progressText';
import { toHash } from '../lib/route';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';

// The rest is on the page of all activities
const RECENT = 5;

const UNREADABLE_NOTICE = "Your saved runs couldn't be read, so new runs aren't being saved.";

function AllTime({ runs, today }: { runs: readonly RunSummary[]; today: IsoDate }) {
  const unit = useUnit();
  const text = useText();
  const total = useMemo(() => periodVolume(runs, 'all', today, today), [runs, today]);
  const first = total.start;
  return (
    <Panel title="All time" label="All time">
      <Figures
        columns={3}
        figures={[
          { label: 'Runs', value: [{ text: String(total.runs), num: true }] },
          { label: 'Distance', value: text.format.volumeParts(total.distanceM, unit) },
          { label: 'Time', value: text.format.totalTimeParts(total.movingS) },
        ]}
      />
      <p className="activity-note">
        {`Since ${text.format.date(first, 'shortYear')}, every run in Apple Health.`}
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
  const text = useText();
  const hasRuns = counted.length > 0;
  const past = useMemo(() => pastRows(counted, activities, date), [counted, activities, date]);
  return (
    <div className="activity">
      <ScreenHeader
        title={text.shared.place.activity}
        sub={monthLine(counted, today, unit, text)}
        action={
          <IconButton
            icon="profile"
            label={text.shared.place.settings}
            href={toHash({ name: 'settings' }, date)}
          />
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
      {past.length > 0 && (
        <Panel title="Recent" label="Recent">
          <ul className="past-run-list">{past.slice(0, RECENT).map((item) => item.row)}</ul>
          {past.length > RECENT && (
            <div className="see-all">
              <Row title="See all activities" href={toHash({ name: 'activities' }, date)} />
            </div>
          )}
        </Panel>
      )}
    </div>
  );
};
