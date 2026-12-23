import { useMemo } from 'react';
import { Capacitor } from '@capacitor/core';
import type { ComponentProps, FC } from 'react';
import { periodVolume } from '@plansays/engine';
import type {
  ActivityRecord,
  FitnessEntry,
  IsoDate,
  PersonalRecords,
  RunSummary,
} from '@plansays/engine';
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

function AllTime({ runs, today }: { runs: readonly RunSummary[]; today: IsoDate }) {
  const unit = useUnit();
  const { format, progress } = useText();
  const total = useMemo(() => periodVolume(runs, 'all', today, today), [runs, today]);
  return (
    <Panel title={progress.allTime} label={progress.allTime}>
      <Figures
        columns={3}
        figures={[
          { label: progress.figure.runs, value: [{ text: String(total.runs), num: true }] },
          { label: progress.figure.distance, value: format.volumeParts(total.distanceM, unit) },
          { label: progress.figure.time, value: format.totalTimeParts(total.movingS) },
        ]}
      />
      <p className="activity-note">
        {progress.since(total.start, Capacitor.getPlatform() === 'ios')}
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
  const { progress } = text;
  const hasRuns = counted.length > 0;
  const past = useMemo(() => pastRows(counted, activities, date), [counted, activities, date]);
  return (
    <div className="activity columns">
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
      {!indexReadable && <Notice role="status" text={progress.unreadable} />}
      {dropped > 0 && <Notice role="status" text={progress.dropped(dropped)} />}
      {history && <HealthHistoryCard {...history} />}
      <div className="column">
        {hasRuns && <VolumeSection runs={counted} view={view} today={today} onView={onView} />}
        {hasRuns && (
          <RecordsSummary records={records} pending={recordsPending} date={date} today={today} />
        )}
      </div>
      <div className="column">
        <FitnessSummary log={fitness} date={date} today={today} />
        {hasRuns && <AllTime runs={counted} today={today} />}
        {runs.length === 0 && indexReadable && dropped === 0 && (
          <Panel>
            <p className="activity-text">{progress.noRuns}</p>
          </Panel>
        )}
        {past.length > 0 && (
          <Panel title={progress.recent} label={progress.recent}>
            <ul className="past-run-list">{past.slice(0, RECENT).map((item) => item.row)}</ul>
            {past.length > RECENT && (
              <div className="see-all">
                <Row title={progress.seeAll} href={toHash({ name: 'activities' }, date)} />
              </div>
            )}
          </Panel>
        )}
      </div>
    </div>
  );
};
