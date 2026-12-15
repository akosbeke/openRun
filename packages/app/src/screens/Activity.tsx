import { useMemo } from 'react';
import type { ComponentProps, FC } from 'react';
import { averagePaceS, countedRuns } from '@openrun/engine';
import type { FitnessEntry, IsoDate, RunSummary } from '@openrun/engine';
import { FitnessSummary } from '../components/FitnessSummary';
import { HealthHistoryCard } from '../components/HealthHistoryCard';
import { formatDate, formatPace, formatRaceTime, formatRunKm } from '../lib/format';
import { toHash } from '../lib/route';

const UNREADABLE_NOTICE = "Your saved runs couldn't be read, so new runs aren't being saved.";

function Row({ run, date }: { run: RunSummary; date: IsoDate }) {
  const pace = averagePaceS(run);
  return (
    <li>
      <a className="activity-row" href={toHash({ name: 'run', id: run.id }, date)}>
        <span className="activity-main">
          <span className="activity-name">{run.planned?.sessionName ?? 'Run'}</span>
          <span className="activity-date">
            {formatDate(run.date, 'weekday')} {formatDate(run.date, 'short')}
          </span>
        </span>
        <span className="activity-stats">
          <span className="activity-num">{formatRunKm(run.distanceM)}</span>
          <span className="activity-sub">
            <span className="activity-num">{formatRaceTime(run.movingS)}</span>
            {' · '}
            <span className="activity-num">
              {pace === undefined ? '–' : `${formatPace(pace)} /km`}
            </span>
          </span>
        </span>
      </a>
    </li>
  );
}

export const Activity: FC<{
  runs: readonly RunSummary[];
  fitness: readonly FitnessEntry[];
  date: IsoDate;
  today: IsoDate;
  indexReadable: boolean;
  dropped: number;
  history: ComponentProps<typeof HealthHistoryCard> | undefined;
}> = ({ runs, fitness, date, today, indexReadable, dropped, history }) => {
  const counted = useMemo(() => countedRuns(runs), [runs]);
  return (
    <div className="activity">
      <h1 className="title">Activity</h1>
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
      <FitnessSummary log={fitness} date={date} today={today} />
      {runs.length === 0 && indexReadable && dropped === 0 && <p className="body">No runs yet.</p>}
      {runs.length > 0 && (
        <ul className="activity-list">
          {counted.map((run) => (
            <Row key={run.id} run={run} date={date} />
          ))}
        </ul>
      )}
    </div>
  );
};
