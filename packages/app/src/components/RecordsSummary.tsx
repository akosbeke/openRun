import type { FC } from 'react';
import type { IsoDate, PersonalRecords, RunSummary } from '@openrun/engine';
import { formatRaceTime } from '../lib/format';
import { longestText, recordDate, recordName } from '../lib/progressText';
import { toHash } from '../lib/route';
import { useUnit } from '../lib/unit';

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
  const rows = [
    ...SHOWN_DISTANCES_M.map((distanceM) => {
      const best = records.distances.find((d) => d.distanceM === distanceM)?.best;
      return {
        name: recordName(distanceM),
        value: best ? formatRaceTime(best.timeS) : NONE,
        run: best?.run,
      };
    }),
    {
      name: 'Longest run',
      value: records.longest ? longestText(records.longest.distanceM, unit) : NONE,
      run: records.longest,
    },
  ];
  return (
    <section className="records-summary">
      <div className="fitness-head">
        <h2 className="fitness-heading">Records</h2>
        <a className="fitness-link" href={toHash({ name: 'records' }, date)}>
          All records
        </a>
      </div>
      {pending ? (
        <p className="fitness-note">Records show once every run has been read.</p>
      ) : (
        <table className="records">
          <tbody>
            {rows.map((r) => (
              <tr key={r.name}>
                <th scope="row">{r.name}</th>
                <td className={r.run ? 'records-time' : 'records-time records-none'}>{r.value}</td>
                <td className="records-date">{r.run ? recordDate(r.run.date, today) : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
};
