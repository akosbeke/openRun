import { metresPer } from '@openrun/engine';
import type { DistanceUnit, Split } from '@openrun/engine';
import type { Format } from '@openrun/text';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';

// Shown as the change in pace, so a faster split is −
function change(deltaS: number | undefined, unit: DistanceUnit, format: Format): string {
  if (deltaS === undefined) return '';
  let sign = '±';
  if (deltaS > 0) sign = '−';
  else if (deltaS < 0) sign = '+';
  return `${sign}${format.pace(Math.abs(deltaS), unit)}`;
}

// A split that shows as 1.00 is labelled with its number, like every full km or mile.
function splitLabel(s: Split, unit: DistanceUnit, format: Format): string {
  const length = Number((s.distanceM / metresPer(unit)).toFixed(2));
  return length === 1 ? String(s.index) : format.decimal(length, 2);
}

// splits: one per km or mile, as the app unit
export function SplitsTable({ splits }: { splits: readonly Split[] }) {
  const unit = useUnit();
  const { format } = useText();
  return (
    <table className="table table-dense table-tight">
      <thead>
        <tr>
          <th scope="col">{unit === 'mi' ? 'Mile' : 'Km'}</th>
          <th scope="col">Pace</th>
          <th scope="col">±</th>
          <th scope="col">HR</th>
        </tr>
      </thead>
      <tbody>
        {splits.map((s) => (
          <tr key={s.index}>
            <th scope="row">{splitLabel(s, unit, format)}</th>
            <td>{format.pace(s.paceS, unit)}</td>
            <td className="table-faint">{change(s.deltaS, unit, format)}</td>
            <td>{s.avgHr ?? '–'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
