import type { TrackPoint } from '@plansays/engine';
import { useText } from '../lib/text';
import { Figures } from './ui/Figures';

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
  const { format, progress } = useText();
  const { heartRate } = progress.run;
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
      <Figures
        columns={2}
        figures={[
          { label: heartRate.average, value: format.heartRateParts(avg) },
          { label: heartRate.max, value: format.heartRateParts(max) },
        ]}
      />
      <svg
        className="hr-chart"
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={heartRate.chart(over, avg, max)}
      >
        <line className="hr-chart-avg" x1={0} x2={W} y1={yOf(avg)} y2={yOf(avg)} />
        <polyline className="hr-chart-line" points={line} />
      </svg>
    </>
  );
}
