import { splitMeasure } from '../lib/format';
import { Measure } from './Measure';

export function StatBlock({
  label,
  value,
  note = [],
}: {
  label: string;
  value: string;
  note?: readonly string[];
}) {
  const { prefix, parts } = splitMeasure(value);
  return (
    <div className="stat">
      <span className="label">{label}</span>
      <span className="stat-value">
        {prefix && <span className="stat-prefix">{prefix} </span>}
        <span className="stat-line">
          <Measure parts={parts} />
        </span>
      </span>
      {note.map((line) => (
        <span key={line} className="stat-note">
          {line}
        </span>
      ))}
    </div>
  );
}
