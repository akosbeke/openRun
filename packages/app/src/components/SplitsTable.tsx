import type { Split } from '@openrun/engine';
import { formatPace } from '../lib/format';

// deltaS is the previous pace minus this one; shown as the change in pace, so faster is −
function change(deltaS: number | undefined): string {
  if (deltaS === undefined) return '';
  let sign = '±';
  if (deltaS > 0) sign = '−';
  else if (deltaS < 0) sign = '+';
  return `${sign}${formatPace(Math.abs(deltaS))}`;
}

const kmLabel = (s: Split) =>
  s.distanceM === 1000 ? String(s.km) : (s.distanceM / 1000).toFixed(2);

export function SplitsTable({ splits }: { splits: readonly Split[] }) {
  return (
    <table className="run-table">
      <thead>
        <tr>
          <th scope="col">Km</th>
          <th scope="col">Pace</th>
          <th scope="col">±</th>
          <th scope="col">HR</th>
        </tr>
      </thead>
      <tbody>
        {splits.map((s) => (
          <tr key={s.km}>
            <th scope="row">{kmLabel(s)}</th>
            <td>{formatPace(s.paceS)}</td>
            <td className="run-table-faint">{change(s.deltaS)}</td>
            <td>{s.avgHr ?? '–'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
