import type { Split } from '@openrun/engine';
import { formatPace } from '../lib/format';

// Shown as the change in pace, so a faster km is −
function change(deltaS: number | undefined): string {
  if (deltaS === undefined) return '';
  let sign = '±';
  if (deltaS > 0) sign = '−';
  else if (deltaS < 0) sign = '+';
  return `${sign}${formatPace(Math.abs(deltaS))}`;
}

// A split that shows as 1.00 km is labelled with its number, like every full km.
function kmLabel(s: Split): string {
  const km = (s.distanceM / 1000).toFixed(2);
  return km === '1.00' ? String(s.index) : km;
}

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
          <tr key={s.index}>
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
