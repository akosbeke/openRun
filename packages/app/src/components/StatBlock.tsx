import { splitMeasure } from '../lib/format';
import { Measure } from './Measure';

export function StatBlock({
  label,
  value,
  note = [],
  href,
}: {
  label: string;
  value: string;
  note?: readonly string[];
  href?: string;
}) {
  const { prefix, parts } = splitMeasure(value);
  const content = (
    <>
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
    </>
  );
  return href === undefined ? (
    <div className="stat">{content}</div>
  ) : (
    <a className="stat stat-link" href={href}>
      {content}
    </a>
  );
}
