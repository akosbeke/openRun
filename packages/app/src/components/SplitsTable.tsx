import type { Split } from '@plansays/engine';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';

// splits: one per km or mile, as the app unit
export function SplitsTable({ splits }: { splits: readonly Split[] }) {
  const unit = useUnit();
  const { format, progress } = useText();
  const words = progress.run.splits;
  return (
    <table className="table table-dense table-tight">
      <thead>
        <tr>
          <th scope="col">{words.unit[unit]}</th>
          <th scope="col">{words.pace}</th>
          <th scope="col">±</th>
          <th scope="col">{words.hr}</th>
        </tr>
      </thead>
      <tbody>
        {splits.map((s) => (
          <tr key={s.index}>
            <th scope="row">{words.name(s, unit)}</th>
            <td>{format.pace(s.paceS, unit)}</td>
            <td className="table-faint">{words.change(s.deltaS, unit)}</td>
            <td>{s.avgHr ?? '–'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
