import type { TrackPoint } from '@openrun/engine';

const W = 350;
const H = 120;
const PAD = 4;

// A thin heart-rate line over distance (outdoors) or time (indoors)
export function HrChart({
  track,
  over,
  avg,
  max,
}: {
  track: readonly TrackPoint[];
  over: 'distance' | 'time';
  avg: number;
  max: number;
}) {
  const points = track.flatMap((p) =>
    p.hr === undefined ? [] : [{ x: over === 'distance' ? p.d : p.t, hr: p.hr }],
  );
  const xMax = Math.max(...points.map((p) => p.x));
  const hrMin = Math.min(...points.map((p) => p.hr));
  const xOf = (x: number) => (xMax > 0 ? (x / xMax) * W : 0);
  const yOf = (hr: number) =>
    max > hrMin ? PAD + ((max - hr) / (max - hrMin)) * (H - 2 * PAD) : H / 2;
  const line = points.map((p) => `${xOf(p.x).toFixed(1)},${yOf(p.hr).toFixed(1)}`).join(' ');
  return (
    <>
      <svg
        className="hr-chart"
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`Heart rate over ${over}, average ${avg} bpm, max ${max} bpm`}
      >
        <line className="hr-chart-avg" x1={0} x2={W} y1={yOf(avg)} y2={yOf(avg)} />
        <polyline className="hr-chart-line" points={line} />
      </svg>
      <dl className="hr-summary">
        <div>
          <dt className="label">Avg</dt>
          <dd>
            <span className="measure-num">{avg}</span> bpm
          </dd>
        </div>
        <div>
          <dt className="label">Max</dt>
          <dd>
            <span className="measure-num">{max}</span> bpm
          </dd>
        </div>
      </dl>
    </>
  );
}
