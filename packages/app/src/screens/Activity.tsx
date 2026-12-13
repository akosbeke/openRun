import type { FC } from 'react';
import { averagePaceS } from '@openrun/engine';
import type { IsoDate, RunRecord } from '@openrun/engine';
import { formatDate, formatPace, formatRaceTime, formatRunKm } from '../lib/format';
import { toHash } from '../lib/route';

const UNREADABLE_NOTICE = "Your saved runs couldn't be read, so new runs aren't being saved.";

function Row({ run, date }: { run: RunRecord; date: IsoDate }) {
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
  runs: readonly RunRecord[];
  date: IsoDate;
  indexReadable: boolean;
}> = ({ runs, date, indexReadable }) => (
  <div className="activity">
    <h1 className="title">Activity</h1>
    {!indexReadable && (
      <p role="status" className="setup-notice">
        {UNREADABLE_NOTICE}
      </p>
    )}
    {runs.length === 0 && indexReadable && <p className="body">No runs yet.</p>}
    {runs.length > 0 && (
      <ul className="activity-list">
        {runs.map((run) => (
          <Row key={run.id} run={run} date={date} />
        ))}
      </ul>
    )}
  </div>
);
