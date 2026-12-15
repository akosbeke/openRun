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

export function bestEfforts(track: readonly TrackPoint[]): BestEffort[] {
  const pts: TrackPoint[] = [{ t: 0, d: 0 }, ...track];
  return RECORD_DISTANCES_M.flatMap((distanceM) => {
    const timeS = fastest(pts, distanceM);
    // A distance covered in no time is a broken track, not a best
    return timeS === undefined || timeS <= 0 ? [] : [{ distanceM, timeS }];
  });
}
