import type { FC } from 'react';
import type { IsoDate, PersonalRecords, RunSummary } from '@openrun/engine';
import { BackLink } from '../components/BackLink';
import { formatRaceTime } from '../lib/format';
import { longestText, recordDate, recordName, runName } from '../lib/progressText';
import { toHash } from '../lib/route';
import { useUnit } from '../lib/unit';

const NONE = '–';

function RunCell({
  run,
  none,
  date,
  today,
}: {
  run: RunSummary | undefined;
  none: string;
  date: IsoDate;
  today: IsoDate;
}) {
  if (!run) return <td className="records-none">{none}</td>;
  return (
    <td>
      <a className="records-run" href={toHash({ name: 'run', id: run.id }, date)}>
        <span>{runName(run)}</span>
        <span className="records-date">{recordDate(run.date, today)}</span>
      </a>
    </td>
  );
}

export const Records: FC<{
  records: PersonalRecords<RunSummary>;
  pending: boolean;
  date: IsoDate;
  today: IsoDate;
}> = ({ records, pending, date, today }) => {
  const unit = useUnit();
  const rows = [
    ...records.distances.map(({ distanceM, best }) => ({
      name: recordName(distanceM),
      none: 'No run this long yet',
      value: best ? formatRaceTime(best.timeS) : NONE,
      run: best?.run,
    })),
    {
      name: 'Longest run',
      none: 'No runs yet',
      value: records.longest ? longestText(records.longest.distanceM, unit) : NONE,
      run: records.longest,
    },
  ];
  return (
    <div className="records-page">
      <header className="workout-header">
        <BackLink href={toHash({ name: 'activity' }, date)} label="Activity" />
      </header>
      <h1 className="title">Records</h1>
      <p className="fitness-note">
        Your fastest time over each distance, found inside any outdoor run, from openRun or another
        app.
      </p>
      {pending ? (
        <p className="fitness-note">Records show once every run has been read.</p>
      ) : (
        <>
          <table className="records">
            <thead>
              <tr>
                <th scope="col">Distance</th>
                <th scope="col">Time</th>
                <th scope="col">Run</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.name}>
                  <th scope="row">{r.name}</th>
                  <td className={r.run ? 'records-time' : 'records-time records-none'}>
                    {r.value}
                  </td>
                  <RunCell run={r.run} none={r.none} date={date} today={today} />
                </tr>
              ))}
            </tbody>
          </table>
          <p className="fitness-note">
            Treadmill runs don&apos;t count: their distance comes from your wrist.
          </p>
        </>
      )}
    </div>
  );
};
