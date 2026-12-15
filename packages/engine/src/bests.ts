import { RECORD_DISTANCES_M } from './tables.js';
import type { BestEffort, TrackPoint } from './types.js';

// Fastest time over `distanceM` anywhere in the track. Distance is piecewise linear in time,
// so the best window starts or ends on a track point; the other end is interpolated.
function fastest(pts: readonly TrackPoint[], distanceM: number): number | undefined {
  const last = pts[pts.length - 1] as TrackPoint;
  let best = Infinity;

  // Windows ending at point j: the start is the latest time the run was at d_j - D.
  let i = 0;
  for (let j = 0; j < pts.length; j++) {
    const end = pts[j] as TrackPoint;
    const x = end.d - distanceM;
    if (x < 0) continue;
    while (i + 1 < pts.length && (pts[i + 1] as TrackPoint).d <= x) i++;
    const a = pts[i] as TrackPoint;
    const b = pts[i + 1];
    const t = b && b.d > a.d ? a.t + ((b.t - a.t) * (x - a.d)) / (b.d - a.d) : a.t;
    best = Math.min(best, end.t - t);
  }

  // Windows starting at point i: the end is the earliest time the run was at d_i + D.
  let j = 0;
  for (const start of pts) {
    const x = start.d + distanceM;
    if (x > last.d) break;
    while ((pts[j] as TrackPoint).d < x) j++;
    const b = pts[j] as TrackPoint;
    const a = pts[j - 1];
    const t = a && b.d > a.d ? a.t + ((b.t - a.t) * (x - a.d)) / (b.d - a.d) : b.t;
    best = Math.min(best, t - start.t);
  }

  return Number.isFinite(best) ? best : undefined;
}

// A stretch more than GLITCH_RATIO times faster than the run's typical moving speed is a GPS jump
// or distance held over a pause. The floor keeps strides and reps in a run/walk.
const GLITCH_RATIO = 3;
const GLITCH_FLOOR_MPS = 2;

function median(xs: number[]): number {
  const s = xs.sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
}

// Brings each glitch down to the run's typical speed, shortening the rest of the track to match
function withoutGlitches(pts: readonly TrackPoint[]): TrackPoint[] {
  const speeds = pts.slice(1).flatMap((b, k) => {
    const a = pts[k] as TrackPoint;
    return b.t > a.t && b.d > a.d ? [(b.d - a.d) / (b.t - a.t)] : [];
  });
  if (speeds.length === 0) return [...pts];
  const typical = Math.max(median(speeds), GLITCH_FLOOR_MPS);
  let removed = 0;
  return pts.map((b, k) => {
    const a = pts[k - 1];
    if (a && b.d - a.d > GLITCH_RATIO * typical * (b.t - a.t)) {
      removed += b.d - a.d - typical * (b.t - a.t);
    }
    return removed > 0 ? { ...b, d: b.d - removed } : b;
  });
}

export function bestEfforts(track: readonly TrackPoint[]): BestEffort[] {
  const pts = withoutGlitches([{ t: 0, d: 0 }, ...track]);
  return RECORD_DISTANCES_M.flatMap((distanceM) => {
    const timeS = fastest(pts, distanceM);
    // A distance covered in no time is a broken track, not a best
    return timeS === undefined || timeS <= 0 ? [] : [{ distanceM, timeS }];
  });
}
