import { formatRaceTime } from '../lib/format';

type Seconds = readonly [number, number, number, number, number];

export function ZoneBar({ seconds }: { seconds: Seconds }) {
  const total = seconds.reduce((a, b) => a + b, 0);
  if (total <= 0) return null;
  const percent = seconds.map((s) => Math.round((s / total) * 100));
  const label = percent.map((p, i) => `Zone ${i + 1} ${p} percent`).join(', ');
  return (
    <>
      <div className="zone-bar" role="img" aria-label={label}>
        {seconds.map((s, i) =>
          s > 0 ? (
            <span key={i} style={{ flexGrow: s, background: `var(--effort-${i + 1})` }} />
          ) : null,
        )}
      </div>
      <ul className="zone-list">
        {seconds.map((s, i) => (
          <li key={i}>
            <span className="zone-name">Z{i + 1}</span>
            <span>{formatRaceTime(s)}</span>
            <span className="zone-percent">{percent[i]}%</span>
          </li>
        ))}
      </ul>
    </>
  );
}
