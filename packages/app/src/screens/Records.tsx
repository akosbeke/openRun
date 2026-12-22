import type { FC } from 'react';
import type { IsoDate, PersonalRecords, RunSummary } from '@openrun/engine';
import { BackToActivity } from '../components/BackToActivity';
import { PageHeader } from '../components/ui/PageHeader';
import { Panel } from '../components/ui/Panel';
import { Row } from '../components/ui/Row';
import { recordDate, recordName, runName } from '../lib/progressText';
import { toHash } from '../lib/route';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';

const NONE = '–';

export const Records: FC<{
  records: PersonalRecords<RunSummary>;
  pending: boolean;
  date: IsoDate;
  today: IsoDate;
}> = ({ records, pending, date, today }) => {
  const unit = useUnit();
  const text = useText();
  const rows = [
    ...records.distances.map(({ distanceM, best }) => ({
      name: recordName(distanceM, text),
      none: 'No run this long yet',
      value: best ? text.format.raceTime(best.timeS) : NONE,
      run: best?.run,
    })),
    {
      name: 'Longest run',
      none: 'No runs yet',
      value: records.longest ? text.format.volume(records.longest.distanceM, unit) : NONE,
      run: records.longest,
    },
  ];
  return (
    <div className="activity">
      <PageHeader back={<BackToActivity date={date} />} title={text.shared.place.records} />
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
                    sub={
                      run ? `${runName(run, text)} · ${recordDate(run.date, today, text)}` : none
                    }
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
