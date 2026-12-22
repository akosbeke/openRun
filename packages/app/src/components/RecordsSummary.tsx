import type { FC } from 'react';
import type { IsoDate, PersonalRecords, RunSummary } from '@openrun/engine';
import { recordDate, recordName } from '../lib/progressText';
import { toHash } from '../lib/route';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import { Panel } from './ui/Panel';

const SHOWN_DISTANCES_M = [5000, 10000];
const NONE = '–';

interface Props {
  records: PersonalRecords<RunSummary>;
  pending: boolean;
  date: IsoDate;
  today: IsoDate;
}

export const RecordsSummary: FC<Props> = ({ records, pending, date, today }) => {
  const unit = useUnit();
  const text = useText();
  const rows = [
    ...SHOWN_DISTANCES_M.map((distanceM) => {
      const best = records.distances.find((d) => d.distanceM === distanceM)?.best;
      return {
        name: recordName(distanceM, text),
        value: best ? text.format.raceTime(best.timeS) : NONE,
        run: best?.run,
      };
    }),
    {
      name: 'Longest run',
      value: records.longest ? text.format.unbroken.volume(records.longest.distanceM, unit) : NONE,
      run: records.longest,
    },
  ];
  return (
    <Panel
      title={text.shared.place.records}
      label={text.shared.place.records}
      href={toHash({ name: 'records' }, date)}
    >
      {pending ? (
        <p className="activity-text">Records show once every run has been read.</p>
      ) : (
        <table className="table">
          <tbody>
            {rows.map((r) => (
              <tr key={r.name}>
                <th scope="row">{r.name}</th>
                <td className={r.run ? undefined : 'table-faint'}>{r.value}</td>
                <td className="table-faint">{r.run ? recordDate(r.run.date, today, text) : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
};
