import { useMemo } from 'react';
import type { ComponentProps, FC } from 'react';
import { averagePaceS, isAppleSource, periodVolume } from '@openrun/engine';
import type { FitnessEntry, IsoDate, PersonalRecords, RunSummary } from '@openrun/engine';
import { FitnessSummary } from '../components/FitnessSummary';
import { HealthHistoryCard } from '../components/HealthHistoryCard';
import { RecordsSummary } from '../components/RecordsSummary';
import { VolumeSection } from '../components/VolumeSection';
import { WorkoutShape } from '../components/WorkoutShape';
import { IconButton } from '../components/ui/Button';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import type { ProgressView } from '../components/VolumeSection';
import { formatDate, formatPaceWithUnit, formatRaceTime, formatRunDistance } from '../lib/format';
import { formatHours, formatVolume, monthLine } from '../lib/progressText';
import { toHash } from '../lib/route';
import { useUnit } from '../lib/unit';

const UNREADABLE_NOTICE = "Your saved runs couldn't be read, so new runs aren't being saved.";

function Row({ run, date }: { run: RunSummary; date: IsoDate }) {
  const unit = useUnit();
  const pace = averagePaceS(run, unit);
  return (
    <li>
      <a className="activity-row" href={toHash({ name: 'run', id: run.id }, date)}>
        <WorkoutShape bars={run.planned?.shape ?? 'unplanned'} size="row" />
        <span className="activity-main">
          <span className="activity-name">{run.planned?.sessionName ?? 'Run'}</span>
          <span className="activity-date">
            {`${formatDate(run.date, 'weekday')} ${formatDate(run.date, 'short')}`}
            {isAppleSource(run.source.bundleId) ? '' : ` · ${run.source.app}`}
          </span>
        </span>
        <span className="activity-stats">
          <span className="activity-num">{formatRunDistance(run.distanceM, unit)}</span>
          <span className="activity-sub">
            <span className="activity-num">{formatRaceTime(run.movingS)}</span>
            {' · '}
            <span className="activity-num">
              {pace === undefined ? '–' : formatPaceWithUnit(pace, unit)}
            </span>
          </span>
        </span>
      </a>
    </li>
  );
}

function AllTime({ runs, today }: { runs: readonly RunSummary[]; today: IsoDate }) {
  const unit = useUnit();
  const total = useMemo(() => periodVolume(runs, 'all', today, today), [runs, today]);
  const first = total.start;
  return (
    <section className="all-time">
      <h2 className="fitness-heading">All time</h2>
      <dl className="fitness-times all-time-stats">
        <div className="fitness-time">
          <dt className="fitness-time-label">Runs</dt>
          <dd className="fitness-time-value">{total.runs}</dd>
        </div>
        <div className="fitness-time">
          <dt className="fitness-time-label">Distance</dt>
          <dd className="fitness-time-value">{`${formatVolume(total.distanceM, unit)} ${unit}`}</dd>
        </div>
        <div className="fitness-time">
          <dt className="fitness-time-label">Time</dt>
          <dd className="fitness-time-value">{`${formatHours(total.movingS)} h`}</dd>
        </div>
      </dl>
      <p className="fitness-note">
        {`Since ${formatDate(first, 'short')} ${first.slice(0, 4)}, every run in Apple Health.`}
      </p>
    </section>
  );
}

export const Activity: FC<{
  runs: readonly RunSummary[];
  counted: readonly RunSummary[];
  records: PersonalRecords<RunSummary>;
  fitness: readonly FitnessEntry[];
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
  return (
    <div className="activity">
      <ScreenHeader
        title="Activity"
        sub={monthLine(counted, today, unit)}
        action={
          <IconButton icon="profile" label="Settings" href={toHash({ name: 'settings' }, date)} />
        }
      />
      {!indexReadable && (
        <p role="status" className="setup-notice">
          {UNREADABLE_NOTICE}
        </p>
      )}
      {dropped > 0 && (
        <p role="status" className="setup-notice">
          {dropped === 1
            ? "1 saved run couldn't be read."
            : `${dropped} saved runs couldn't be read.`}
        </p>
      )}
      {history && <HealthHistoryCard {...history} />}
      {hasRuns && <VolumeSection runs={counted} view={view} today={today} onView={onView} />}
      {hasRuns && (
        <RecordsSummary records={records} pending={recordsPending} date={date} today={today} />
      )}
      <FitnessSummary log={fitness} date={date} today={today} />
      {hasRuns && <AllTime runs={counted} today={today} />}
      {runs.length === 0 && indexReadable && dropped === 0 && <p className="body">No runs yet.</p>}
      {hasRuns && (
        <section className="activity-runs">
          <h2 className="fitness-heading">Runs</h2>
          <ul className="activity-list">
            {counted.map((run) => (
              <Row key={run.id} run={run} date={date} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};
