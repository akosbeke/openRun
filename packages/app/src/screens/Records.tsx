import type { FC } from 'react';
import type { IsoDate, PersonalRecords, RunSummary } from '@openrun/engine';
import { BackLink } from '../components/BackLink';
import { Icon } from '../components/ui/Icon';
import { PageHeader } from '../components/ui/PageHeader';
import { Panel } from '../components/ui/Panel';
import { Row } from '../components/ui/Row';
import { formatRaceTime } from '../lib/format';
import { longestText, recordDate, recordName, runName } from '../lib/progressText';
import { toHash } from '../lib/route';
import { useUnit } from '../lib/unit';

const NONE = '–';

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
    <div className="activity">
      <PageHeader
        back={
          <BackLink
            className="icon-button"
            href={toHash({ name: 'activity' }, date)}
            label="Activity"
          >
            <Icon name="back" />
          </BackLink>
        }
        title="Records"
      />
      <p className="activity-note">
        Your fastest time over each distance, found inside any outdoor run, from openRun or another
        app.
      </p>
      {pending ? (
        <Panel>
          <p className="activity-text">Records show once every run has been read.</p>
        </Panel>
      ) : (
        <>
          <Panel>
            <ul className="rows">
              {rows.map(({ name, none, value, run }) => (
                <li key={name}>
                  <Row
                    title={name}
                    sub={run ? `${runName(run)} · ${recordDate(run.date, today)}` : none}
                    value={value}
                    {...(run
                      ? { href: toHash({ name: 'run', id: run.id }, date) }
                      : { end: <span className="records-space" /> })}
                  />
                </li>
              ))}
            </ul>
          </Panel>
          <p className="activity-note">
            Treadmill runs don&apos;t count: their distance comes from your wrist.
          </p>
        </>
      )}
    </div>
  );
};
