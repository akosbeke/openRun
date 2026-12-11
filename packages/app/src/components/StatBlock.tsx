import { splitMeasure } from '../lib/format';
import { Measure } from './Measure';

export function StatBlock({ label, value }: { label: string; value: string }) {
  const { prefix, parts } = splitMeasure(value);
  return (
    <div className="stat">
      <span className="label">{label}</span>
      <span className="stat-value">
        {prefix && <span className="stat-prefix">{prefix} </span>}
        <span className="num-m stat-line">
          <Measure parts={parts} />
        </span>
      </span>
    </div>
  );
}
