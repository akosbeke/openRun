import type { FC } from 'react';
import type { IsoDate, PersonalRecords, RunSummary } from '@plansays/engine';
import { BackToActivity } from '../components/BackToActivity';
import { PageHeader } from '../components/ui/PageHeader';
import { Panel } from '../components/ui/Panel';
import { Row } from '../components/ui/Row';
import { runName } from '../lib/progressText';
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
  const { records: words } = text.progress;
  const rows = [
    ...records.distances.map(({ distanceM, best }) => ({
      key: distanceM,
      name: words.distance(distanceM),
      none: words.noDistance,
      value: best ? text.format.raceTime(best.timeS) : NONE,
      run: best?.run,
    })),
    {
      key: 'longest',
      name: words.longest,
      none: text.progress.noRuns,
      value: records.longest ? text.format.volume(records.longest.distanceM, unit) : NONE,
      run: records.longest,
    },
  ];
  return (
    <div className="activity">
      <PageHeader back={<BackToActivity date={date} />} title={text.shared.place.records} />
      <p className="activity-note">{words.note}</p>
      {pending ? (
        <Panel>
          <p className="activity-text">{words.pending}</p>
        </Panel>
      ) : (
        <>
          <Panel>
            <ul className="rows">
              {rows.map(({ key, name, none, value, run }) => (
                <li key={key}>
                  <Row
                    title={name}
                    sub={run ? `${runName(run, text)} · ${words.date(run.date, today)}` : none}
                    value={value}
                    {...(run
                      ? { href: toHash({ name: 'run', id: run.id }, date) }
                      : { end: <span className="records-space" /> })}
                  />
                </li>
              ))}
            </ul>
          </Panel>
          <p className="activity-note">{words.treadmillNote}</p>
        </>
      )}
    </div>
  );
};
